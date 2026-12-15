const fs=require('fs'),path=require('path');
const {spawn}=require('child_process');
const bank=require('./bank-automation');

module.exports=function registerWorkspaceViewer({ipcMain,dialog,BrowserWindow,shell,config,saveConfig,isAuthorizedFile}){
  const filterDialogs=require('./filter-dialog')({ipcMain,dialog,BrowserWindow});
  const viewers=new Map();
  const samePath=(a,b)=>path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase();
  function accountFromSheet(name){const match=String(name||'').match(/\d[\d.]*\s*[-–]\s*[0-9X]/i);return match?bank.normalizeAccount(match[0]):'';}
  ipcMain.handle('configure-account-viewer',async(_,id)=>{
    const c=config(),workspace=c.workspaces.find(w=>w.id===String(id));if(!workspace)throw new Error('Área de trabalho não encontrada.');
    async function choose(label,extensions){
      const folder=await dialog.showOpenDialog({title:`Selecione a pasta ${label}`,properties:['openDirectory']});if(folder.canceled)return '';
      const file=await dialog.showOpenDialog({title:`Escolha ${label}`,defaultPath:folder.filePaths[0],properties:['openFile'],filters:[{name:label,extensions}]});
      return file.canceled?'':file.filePaths[0];
    }
    const workbook=await choose('a planilha mensal',['xlsx','xlsm','xls']);if(!workbook)return null;
    const pdf=await choose('o PDF unificado',['pdf']);if(!pdf)return null;
    if(!isAuthorizedFile(workbook)||!isAuthorizedFile(pdf))throw new Error('Os arquivos escolhidos não estão acessíveis.');
    workspace.accountViewer={workbook,pdf};
    const items=workspace.items||[];
    for(const folder of [path.dirname(workbook),path.dirname(pdf)])if(!items.some(item=>(typeof item==='string'?item:item.path)===folder))items.push({path:folder,kind:'folder'});
    workspace.items=items;workspace.folders=items.filter(item=>item.kind==='folder').map(item=>item.path);
    saveConfig(c);return workspace.accountViewer;
  });
  async function openViewer(id,settings,openWorkbook=true,displayName='Consulta automática'){
    if(!settings)throw new Error('Configure a consulta de contas.');
    if(!isAuthorizedFile(settings.workbook)||!isAuthorizedFile(settings.pdf))throw new Error('A planilha ou o PDF não está acessível.');
    for(const entry of viewers.values())if(entry.id===id){entry.win.show();return true;}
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
    return openViewer(id,workspace?.accountViewer,true,workspace?.name||'Área de trabalho');
  });
  ipcMain.handle('account-viewer-init',async event=>{const entry=viewers.get(event.sender.id);if(!entry)throw new Error('Consulta encerrada.');return {pairs:entry.pairs,bytes:new Uint8Array(await fs.promises.readFile(entry.settings.pdf)),workbook:path.basename(entry.settings.workbook),state:entry.state};});
  let monitor=null,busy=false,lastExcelState=null;const offered=new Set();
  function updateViewer(entry,state){
    let status=state.status,index=-1;
    if(status==='active'){if(!samePath(state.workbook,entry.settings.workbook))status='other-workbook';else{index=entry.pairs.findIndex(p=>p.accountKey===accountFromSheet(state.sheet));status=index<0?'no-match':'matched';}}
    entry.state={status,index,sheet:state.sheet||''};
    if(!entry.win.isDestroyed())entry.win.webContents.send('account-viewer-state',entry.state);
  }
  async function configureAutomatic(){
    const folder=await dialog.showOpenDialog({title:'Pasta dos PDFs unificados',properties:['openDirectory']});
    if(folder.canceled)return null;
    const c=config();c.accountFilter={folder:folder.filePaths[0],selection:'ask'};saveConfig(c);return c.accountFilter;
  }
  ipcMain.handle('configure-automatic-filter',()=>configureAutomatic());
  async function offer(state){
    if(busy||!state.hasAccounts||!state.workbook||offered.has(state.workbook.toLowerCase()))return;
    const key=state.workbook.toLowerCase();offered.add(key);busy=true;
    try{
      if(!await filterDialogs.show('offer',{workbook:path.basename(state.workbook)}))return;
      const selection=await filterDialogs.show('pick',{folder:config().accountFilter?.folder||''});
      if(!selection)return;
      const c=config();c.accountFilter={folder:selection.folder,selection:'ask'};saveConfig(c);
      const pdf=selection.file;
      await openViewer(`auto:${key}`,{workbook:state.workbook,pdf},false,path.basename(state.workbook));
    }catch(error){await dialog.showMessageBox({type:'warning',title:'Consulta de contas',message:error.message||'Não foi possível iniciar a consulta.'});}
    finally{busy=false;}
  }
  function start(){
    if(process.platform!=='win32'||monitor)return;
    const script=fs.readFileSync(path.join(__dirname,'excel-active-sheet.ps1'),'utf8');
    monitor=spawn('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,stdio:['ignore','pipe','pipe']});
    let pending='';monitor.stdout.setEncoding('utf8');monitor.stdout.on('data',chunk=>{pending+=chunk;const lines=pending.split(/\r?\n/);pending=lines.pop();for(const line of lines){try{const state=JSON.parse(line);lastExcelState=state;for(const entry of viewers.values())updateViewer(entry,state);if(state.status==='no-excel')offered.clear();if(state.status==='active')void offer(state);}catch{}}});
    monitor.stderr.resume();monitor.on('error',()=>{});monitor.on('exit',()=>{monitor=null;});
  }
  function stop(){monitor?.kill();for(const entry of viewers.values())entry.watcher?.kill();}
  return {start,stop};
};
