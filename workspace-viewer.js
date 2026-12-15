const fs=require('fs'),path=require('path');
const {spawn}=require('child_process');
const bank=require('./bank-automation');
const {containsAccountName,hasAccountSheets}=require('./workbook-detection');

module.exports=function registerWorkspaceViewer({ipcMain,dialog,BrowserWindow,shell,config,saveConfig,isAuthorizedFile}){
  const filterDialogs=require('./filter-dialog')({ipcMain,dialog,BrowserWindow});
  const viewers=new Map();
  const samePath=(a,b)=>path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase();
  function accountFromSheet(name){const match=String(name||'').match(/\d[\d.]*\s*[-–]\s*[0-9X]/i);return match?bank.normalizeAccount(match[0]):'';}
  ipcMain.handle('configure-account-viewer',async(_,id)=>{
    const c=config(),workspace=c.workspaces.find(w=>w.id===String(id));if(!workspace)throw new Error('Área de trabalho não encontrada.');
    const selection=await dialog.showOpenDialog({title:'Escolha a planilha mensal',properties:['openFile'],filters:[{name:'Planilhas Excel',extensions:['xlsx','xlsm','xls']}]});
    if(selection.canceled)return null;
    const workbook=selection.filePaths[0];
    if(!workbook)return null;
    workspace.accountViewer={workbook};
    saveConfig(c);return workspace.accountViewer;
  });
  async function openViewer(id,settings,openWorkbook=true,displayName='Consulta automática',selected=false){
    if(!settings)throw new Error('Configure a consulta de contas.');
    const accessible=file=>{try{return selected?fs.statSync(file).isFile():isAuthorizedFile(file);}catch{return false;}};
    if(!accessible(settings.workbook)||!accessible(settings.pdf))throw new Error('A planilha ou o PDF não está acessível.');
    for(const entry of viewers.values())if(entry.id===id){
      if(samePath(entry.settings.pdf,settings.pdf)){entry.win.show();return true;}
      entry.win.close();
    }
    const pairs=await bank.indexAccountPdf(settings.pdf);if(!pairs.length)throw new Error('Não encontrei pares completos de conta corrente e aplicação no PDF.');
    const win=new BrowserWindow({width:1250,height:820,minWidth:760,minHeight:500,show:false,title:`Consulta de contas · ${displayName}`,autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,nodeIntegration:false}});
    const entry={id,win,pairs,settings,watcher:null,state:{status:'waiting',index:-1}};viewers.set(win.webContents.id,entry);
    const senderId=win.webContents.id;
    if(lastExcelState)updateViewer(entry,lastExcelState);
    win.once('ready-to-show',()=>win.show());win.on('closed',()=>{viewers.delete(senderId);entry.watcher?.kill();});
    const openError=openWorkbook?await shell.openPath(settings.workbook):'';
    if(openError)win.webContents.once('did-finish-load',()=>win.webContents.send('account-viewer-state',{status:'open-error',index:-1}));
    win.loadFile(path.join(__dirname,'renderer','account-viewer.html'));return true;
  }
  ipcMain.handle('open-account-viewer',async(_,id)=>{
    const workspace=config().workspaces.find(w=>w.id===String(id));
    if(!workspace?.accountViewer?.workbook)throw new Error('Selecione a planilha da área de trabalho primeiro.');
    const pdf=await choosePdf();if(!pdf)return false;
    return openViewer(id,{workbook:workspace.accountViewer.workbook,pdf},true,workspace.name,true);
  });
  ipcMain.handle('account-viewer-init',async event=>{const entry=viewers.get(event.sender.id);if(!entry)throw new Error('Consulta encerrada.');return {pairs:entry.pairs,bytes:new Uint8Array(await fs.promises.readFile(entry.settings.pdf)),workbook:path.basename(entry.settings.workbook),state:entry.state};});
  let monitor=null,busy=false,lastExcelState=null;const offered=new Set();
  function updateViewer(entry,state){
    let status=state.status,index=-1;
    if(status==='active'){if(!samePath(state.workbook,entry.settings.workbook))status='other-workbook';else{index=entry.pairs.findIndex(p=>p.accountKey===accountFromSheet(state.sheet));status=index<0?'no-match':'matched';}}
    entry.state={status,index,sheet:state.sheet||''};
    if(!entry.win.isDestroyed())entry.win.webContents.send('account-viewer-state',entry.state);
  }
  async function choosePdf(){
    const selection=await dialog.showOpenDialog({
      title:'Selecione o PDF unificado para esta consulta',
      properties:['openFile'],filters:[{name:'PDF',extensions:['pdf']}]
    });
    return selection.canceled?'':selection.filePaths[0]||'';
  }
  async function offer(state,manual=false){
    if(busy||!state?.workbook||(!manual&&(!state.hasAccounts||offered.has(state.workbook.toLowerCase()))))return false;
    const key=state.workbook.toLowerCase();offered.add(key);busy=true;
    try{
      if(!manual&&!await filterDialogs.show('offer',{workbook:path.basename(state.workbook)}))return false;
      const pdf=await choosePdf();if(!pdf)return false;
      await openViewer(`auto:${key}`,{workbook:state.workbook,pdf},false,path.basename(state.workbook),true);
      return true;
    }catch(error){
      if(manual)throw error;
      await dialog.showMessageBox({type:'warning',title:'Consulta de contas',message:error.message||'Não foi possível iniciar a consulta.'});
      return false;
    }finally{
      busy=false;
      if(lastExcelState?.status==='active'&&!samePath(lastExcelState.workbook,state.workbook))recognize(lastExcelState);
    }
  }
  ipcMain.handle('configure-automatic-filter',async()=>{
    if(lastExcelState?.status!=='active')throw new Error('Abra a planilha no Excel primeiro.');
    return offer(lastExcelState,true);
  });
  const checks=new Map();
  function recognize(state){
    if(containsAccountName(state.sheet)){void offer({...state,hasAccounts:true});return;}
    const key=state.workbook.toLowerCase();
    if(!checks.has(key)){
      const check=hasAccountSheets(state.workbook).catch(()=>false);
      checks.set(key,check);
      // Recheck after a transient failure or when the workbook is reopened.
      check.then(found=>{if(!found)checks.delete(key);});
    }
    checks.get(key).then(found=>{
      if(found&&lastExcelState?.status==='active'&&samePath(lastExcelState.workbook,state.workbook))
        void offer({...lastExcelState,hasAccounts:true});
    });
  }
  function start(){
    if(process.platform!=='win32'||monitor)return;
    const script=fs.readFileSync(path.join(__dirname,'excel-active-sheet.ps1'),'utf8');
    monitor=spawn('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,stdio:['ignore','pipe','pipe']});
    let pending='';monitor.stdout.setEncoding('utf8');monitor.stdout.on('data',chunk=>{pending+=chunk;const lines=pending.split(/\r?\n/);pending=lines.pop();for(const line of lines){try{const state=JSON.parse(line);lastExcelState=state;for(const entry of viewers.values())updateViewer(entry,state);if(state.status==='no-excel'){offered.clear();checks.clear();}if(state.status==='active')recognize(state);}catch{}}});
    monitor.stderr.resume();monitor.on('error',()=>{});monitor.on('exit',()=>{monitor=null;});
  }
  function stop(){monitor?.kill();for(const entry of viewers.values())entry.watcher?.kill();}
  return {start,stop};
};
