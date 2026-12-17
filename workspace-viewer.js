const fs=require('fs'),path=require('path');
const {spawn}=require('child_process');
const bank=require('./bank-automation');
const {DEFAULT_PDF_FOLDER,listPdfLibrary,resolveLibraryPdf}=require('./pdf-library');
const {containsAccountName,hasAccountSheets,workbookAccountKeys}=require('./workbook-detection');

module.exports=function registerWorkspaceViewer({ipcMain,dialog,BrowserWindow,shell,clipboard,config,saveConfig,isAuthorizedFile,getPdfFolder}){
  async function pdfFolder(){
    if(!getPdfFolder)return DEFAULT_PDF_FOLDER;
    const folder=await getPdfFolder();
    if(!folder)throw new Error('Pasta de extratos indisponível. Selecione a pasta financeira em Financeiro.');
    return folder;
  }
  const filterDialogs=require('./filter-dialog')({ipcMain,dialog,BrowserWindow});
  const viewers=new Map();
  const previousByWorkbook=new Map();
  const guidance=require('./excel-guidance').createGuidance({writeClipboard:text=>{if(!clipboard)throw new Error('Clipboard indisponível');clipboard.writeText(text);}});
  let lastInteraction=null;
  const samePath=(a,b)=>Boolean(a&&b)&&path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase();
  function rememberViewer(settings){
    if(!settings.workbook)return;
    previousByWorkbook.set(normalized(settings.workbook),settings.pdf);
    try{const c=config();c.lastCrossAnalysis={workbook:settings.workbook,pdf:settings.pdf};saveConfig(c);}catch{}
  }
  async function replaceViewerPdf(entry,pdf,preferredAccount){
    if(!pdf||samePath(pdf,entry.settings.pdf))return null;
    if(entry.switching)throw new Error('Aguarde a troca do PDF em andamento.');
    entry.switching=true;
    try{
      const pairs=await bank.indexAccountPdf(pdf);
      if(!pairs.length&&(!entry.standaloneAllowed||entry.settings.workbook))throw new Error('Não encontrei pares completos de conta corrente e aplicação nesse PDF. O PDF anterior foi mantido.');
      const bytes=new Uint8Array(await fs.promises.readFile(pdf));
      if(entry.win.isDestroyed())return null;
      const preferred=typeof preferredAccount==='string'&&entry.pairs.some(p=>p.accountKey===preferredAccount)?preferredAccount:'';
      const preferredIndex=preferred?pairs.findIndex(p=>p.accountKey===preferred):-1;
      const selectedIndex=preferredIndex>=0?preferredIndex:0;
      guidance.reset(entry);entry.settings={...entry.settings,pdf};entry.pairs=pairs;entry.browsing=null;
      entry.state=entry.settings.workbook?{status:'waiting',index:-1}:{status:pairs.length?'standalone':'generic',index:0};
      if(lastExcelState)updateViewer(entry,lastExcelState);
      if(preferredIndex>=0&&entry.settings.workbook&&entry.state.index!==preferredIndex){
        entry.browsing={workbook:lastExcelState?.workbook,sheet:lastExcelState?.sheet,interaction:interactionKey(lastInteraction)};
        entry.state={status:'browsing',index:preferredIndex,workbook:path.basename(entry.settings.workbook)};
      }
      if(!entry.settings.workbook&&pairs.length)void refreshStandaloneBindings();
      if(lastInteraction)guidance.update(entry,lastInteraction);
      rememberViewer(entry.settings);
      return {pairs,bytes,generic:!pairs.length,workbook:entry.settings.workbook?path.basename(entry.settings.workbook):'',pdf,state:entry.state,guide:entry.currentGuide||null,selectedIndex,selectedAccountKey:pairs[selectedIndex]?.accountKey||'',accountPreserved:preferred?preferredIndex>=0:null};
    }finally{entry.switching=false;}
  }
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
    if((settings.workbook&&!accessible(settings.workbook))||!accessible(settings.pdf))throw new Error('A planilha ou o PDF não está acessível.');
    for(const entry of viewers.values())if(entry.id===id){
      if(samePath(entry.settings.pdf,settings.pdf)){entry.win.show();return true;}
    }
    const pairs=await bank.indexAccountPdf(settings.pdf);if(!pairs.length&&(settings.workbook||!String(id).startsWith('library:')))throw new Error('Não encontrei pares completos de conta corrente e aplicação no PDF.');
    for(const entry of viewers.values())if(entry.id===id&&!entry.win.isDestroyed())entry.win.close();
    const win=new BrowserWindow({width:1250,height:820,minWidth:760,minHeight:500,show:false,title:`Consulta de contas · ${displayName}`,autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,nodeIntegration:false}});
    const entry={id,win,pairs,settings,watcher:null,autoCopy:true,standaloneAllowed:!settings.workbook||String(id).startsWith('library:'),seenOpen:settings.workbook?Boolean(openBooks?.has(normalized(settings.workbook))):false,state:{status:settings.workbook?'waiting':pairs.length?'standalone':'generic',index:settings.workbook?-1:0}};viewers.set(win.webContents.id,entry);
    const senderId=win.webContents.id;
    rememberViewer(settings);
    if(lastExcelState&&settings.workbook)updateViewer(entry,lastExcelState);
    if(!settings.workbook&&pairs.length)void refreshStandaloneBindings();
    win.once('ready-to-show',()=>win.show());win.on('closed',()=>{guidance.reset(entry);viewers.delete(senderId);entry.watcher?.kill();});
    const openError=openWorkbook&&settings.workbook?await shell.openPath(settings.workbook):'';
    if(openError)win.webContents.once('did-finish-load',()=>win.webContents.send('account-viewer-state',{status:'open-error',index:-1}));
    win.loadFile(path.join(__dirname,'renderer','account-viewer.html'));return true;
  }
  ipcMain.handle('open-account-viewer',async(_,id)=>{
    const workspace=config().workspaces.find(w=>w.id===String(id));
    if(!workspace?.accountViewer?.workbook)throw new Error('Selecione a planilha da área de trabalho primeiro.');
    const pdf=await choosePdf();if(!pdf)return false;
    return openViewer(id,{workbook:workspace.accountViewer.workbook,pdf},true,workspace.name,true);
  });
  async function viewerPayload(entry){
    return {
      pairs:entry.pairs,bytes:new Uint8Array(await fs.promises.readFile(entry.settings.pdf)),
      workbook:entry.settings.workbook?path.basename(entry.settings.workbook):'',generic:!entry.pairs.length,pdf:entry.settings.pdf,state:entry.state,guide:entry.currentGuide||null
    };
  }
  ipcMain.handle('account-viewer-init',async event=>{
    const entry=viewers.get(event.sender.id);if(!entry)throw new Error('Consulta encerrada.');
    return viewerPayload(entry);
  });
  ipcMain.handle('account-viewer-change-pdf',async(event,account)=>{
    const entry=viewers.get(event.sender.id);if(!entry)throw new Error('Consulta encerrada.');
    const pdf=await choosePdf(entry.win);if(!pdf)return null;
    return replaceViewerPdf(entry,pdf,account);
  });
  ipcMain.handle('account-viewer-library',async event=>{
    if(!viewers.has(event.sender.id))throw new Error('Consulta encerrada.');
    return listPdfLibrary(await pdfFolder());
  });
  ipcMain.handle('account-viewer-select-library-pdf',async(event,name,account)=>{
    const entry=viewers.get(event.sender.id);if(!entry)throw new Error('Consulta encerrada.');
    return replaceViewerPdf(entry,await resolveLibraryPdf(name,await pdfFolder()),account);
  });
  ipcMain.handle('pdf-library-list',async()=>listPdfLibrary(await pdfFolder()));
  ipcMain.handle('pdf-library-read',async(_,name)=>{
    const file=await resolveLibraryPdf(name,await pdfFolder());
    return new Uint8Array(await fs.promises.readFile(file));
  });
  function libraryWorkbooks(){
    return [...bookNames.values()].map(file=>({path:file,name:path.basename(file)}))
      .sort((a,b)=>Number(Boolean(lastExcelState?.workbook&&samePath(b.path,lastExcelState.workbook)))-Number(Boolean(lastExcelState?.workbook&&samePath(a.path,lastExcelState.workbook)))||a.name.localeCompare(b.name,'pt-BR'));
  }
  ipcMain.handle('pdf-library-workbooks',()=>eligibleBooks());
  ipcMain.handle('pdf-library-open',async(_,name,workbook)=>{
    const pdf=await resolveLibraryPdf(name,await pdfFolder());
    if(!workbook)return openViewer('library:'+normalized(pdf),{workbook:'',pdf},false,path.basename(pdf),true);
    const book=libraryWorkbooks().find(item=>item.path===workbook);
    if(!book)throw new Error('A planilha selecionada não está aberta no Excel. Atualize a seleção.');
    const existing=[...viewers.values()].find(entry=>samePath(entry.settings.workbook,book.path)&&!entry.win.isDestroyed());
    if(existing)existing.standaloneAllowed=true;
    return openViewer(existing?.id||('library:'+normalized(pdf)),{workbook:book.path,pdf},false,book.name,true);
  });
  ipcMain.handle('account-viewer-auto-copy',async(event,enabled)=>{
    const entry=viewers.get(event.sender.id);if(!entry)return false;
    entry.autoCopy=enabled===true;guidance.cancel(entry);
    // Enabling waits for the next selection change.
    entry.lastCopiedKey=entry.selectionGuideKey||null;
    return entry.autoCopy;
  });
  let monitor=null,busy=false,lastExcelState=null,openBooks=null,bookNames=new Map(),stopping=false,monitorMode='iniciando';
  const offered=new Set();
  let diagnostics={mode:'iniciando',signalAt:null,stateAt:null,recognizedAt:null,promptAt:null,source:'',recognitionMs:null,signalLatencyMs:null};
  const normalized=file=>path.resolve(file).toLowerCase();
  let bindingRevision=0;
  const accountChecks=new Map();
  async function eligibleBooks(pairs=null){
    const books=libraryWorkbooks();
    const results=await Promise.all(books.map(async book=>{
      const key=normalized(book.path);
      if(!accountChecks.has(key))accountChecks.set(key,workbookAccountKeys(book.path).catch(()=>[]));
      const keys=await accountChecks.get(key);
      if(!keys.length||pairs&&!pairs.some(pair=>keys.includes(pair.accountKey)))return null;
      return book;
    }));
    return results.filter(Boolean);
  }
  function sendViewerState(entry){
    if(!entry.win.isDestroyed())entry.win.webContents.send('account-viewer-state',entry.state);
  }
  function bindViewer(entry,book){
    entry.settings={...entry.settings,workbook:book.path};
    entry.seenOpen=true;entry.state={status:'waiting',index:-1};
    offered.add(book.path.toLowerCase());rememberViewer(entry.settings);
    if(lastExcelState)updateViewer(entry,lastExcelState);
    else sendViewerState(entry);
  }
  async function refreshStandaloneBindings(){
    const revision=++bindingRevision;
    const pending=[...viewers.values()].filter(entry=>entry.standaloneAllowed&&!entry.settings.workbook&&entry.pairs.length);
    if(!pending.length)return;
    const choices=await Promise.all(pending.map(entry=>eligibleBooks(entry.pairs)));
    if(revision!==bindingRevision)return;
    for(const [index,entry] of pending.entries()){
      const books=choices[index];
      if(entry.win.isDestroyed()||entry.settings.workbook)continue;
      if(books.length===1){bindViewer(entry,books[0]);continue;}
      entry.state={status:books.length>1?'choose-workbook':'standalone',index:0,workbooks:books};
      sendViewerState(entry);
    }
  }
  ipcMain.handle('account-viewer-bind',async(event,workbook)=>{
    const entry=viewers.get(event.sender.id);
    if(!entry?.standaloneAllowed)throw new Error('Consulta indisponível.');
    const book=(await eligibleBooks(entry.pairs)).find(item=>item.path===workbook);
    if(!book)throw new Error('A planilha não está mais aberta ou não contém contas.');
    bindViewer(entry,book);return true;
  });
  function receiveBooks(files){
    if(!Array.isArray(files))return;
    bookNames=new Map(files.filter(Boolean).map(file=>[normalized(file),file]));
    openBooks=new Set(bookNames.keys());
    for(const key of accountChecks.keys())if(!openBooks.has(key))accountChecks.delete(key);
    for(const entry of viewers.values()){
      if(!entry.settings.workbook)continue;
      const key=normalized(entry.settings.workbook);
      if(openBooks.has(key))entry.seenOpen=true;
      else if(entry.seenOpen&&!entry.win.isDestroyed()){
        if(entry.standaloneAllowed){
          guidance.reset(entry);entry.settings={...entry.settings,workbook:''};entry.seenOpen=false;
          entry.state={status:'standalone',index:0};sendViewerState(entry);
        }else entry.win.close();
      }
    }
    for(const key of checks.keys())if(!openBooks.has(key))checks.delete(key);
    for(const key of offered)if(!openBooks.has(key))offered.delete(key);
    void refreshStandaloneBindings();
  }
  function interactionKey(event){
    return event?JSON.stringify([event.workbook,event.sheet,event.row,event.column,event.scrollRow]):'';
  }
  function updateViewer(entry,state){
    if(entry.browsing){
      if(state.status==='active'&&samePath(state.workbook,entry.browsing.workbook)&&state.sheet===entry.browsing.sheet)return;
      entry.browsing=null;
    }
    if(!entry.settings.workbook)return;
    let status=state.status,index=-1;
    if(status==='active'){if(!samePath(state.workbook,entry.settings.workbook))status='other-workbook';else{index=entry.pairs.findIndex(p=>p.accountKey===accountFromSheet(state.sheet));status=index<0?'no-match':'matched';}}
    entry.state={status,index,sheet:state.sheet||'',workbook:path.basename(entry.settings.workbook)};
    if(status!=='matched')guidance.reset(entry);
    if(!entry.win.isDestroyed())entry.win.webContents.send('account-viewer-state',entry.state);
  }
  async function choosePdf(parent=null){
    const options={
      title:'Selecione o PDF unificado para esta consulta',defaultPath:await pdfFolder().catch(()=>config().financialRoot||DEFAULT_PDF_FOLDER),
      properties:['openFile'],filters:[{name:'PDF',extensions:['pdf']}]
    };
    const selection=parent?await dialog.showOpenDialog(parent,options):await dialog.showOpenDialog(options);
    return selection.canceled?'':selection.filePaths[0]||'';
  }
  async function recentPdf(){
    const library=await pdfFolder().then(folder=>listPdfLibrary(folder)).catch(()=>({available:false,files:[]}));
    if(library.available&&library.files.length)return path.join(library.folder,library.files[0].name);
    const file=config().lastUnifiedPdf?.path;
    if(!file||path.extname(file).toLowerCase()!=='.pdf')return '';
    try{return (await fs.promises.stat(file)).isFile()?file:'';}catch{return '';}
  }
  async function offer(state,manual=false){
    if(busy||!state?.workbook||(!manual&&(!state.hasAccounts||offered.has(state.workbook.toLowerCase()))))return false;
    const key=state.workbook.toLowerCase();offered.add(key);busy=true;
    diagnostics.promptAt=Date.now();
    try{
      let pdf=await recentPdf(),isRecent=Boolean(pdf);
      while(!stopping){
        if(openBooks&&!openBooks.has(normalized(state.workbook)))return false;
        const action=await filterDialogs.show('offer',{
          workbook:path.basename(state.workbook),pdfName:pdf?path.basename(pdf):'',
          pdfPath:pdf,source:isRecent?'recent':'selected'
        });
        if(!action)return false;
        if(action==='change'||!pdf){
          const chosen=await choosePdf();
          if(chosen){pdf=chosen;isRecent=false;}
          continue;
        }
        try{
          await openViewer(`auto:${key}`,{workbook:state.workbook,pdf},false,path.basename(state.workbook),true);
          return true;
        }catch(error){
          await dialog.showMessageBox({type:'warning',title:'Consulta de contas',message:error.message||'Não foi possível abrir o PDF.'});
          pdf='';isRecent=false;
        }
      }
      return false;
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
  ipcMain.handle('reopen-cross-analysis',async()=>{
    const state=lastExcelState;
    if(state?.status!=='active'||!state.workbook)throw new Error('Abra ou ative a planilha no Excel para reabrir a análise cruzada.');
    if(!containsAccountName(state.sheet)&&!await hasAccountSheets(state.workbook))
      throw new Error('Não encontrei abas de contas na planilha ativa.');
    for(const entry of viewers.values())if(samePath(entry.settings.workbook,state.workbook)&&!entry.win.isDestroyed()){
      entry.win.show();entry.win.focus();return true;
    }
    const remembered=previousByWorkbook.get(normalized(state.workbook));
    const saved=config().lastCrossAnalysis;
    const candidate=remembered||(saved&&samePath(saved.workbook,state.workbook)?saved.pdf:'');
    if(candidate){try{if((await fs.promises.stat(candidate)).isFile())
      return await openViewer(`auto:${normalized(state.workbook)}`,{workbook:state.workbook,pdf:candidate},false,path.basename(state.workbook),true);
    }catch{/* Offer another PDF when the saved one is unavailable or invalid. */}}
    return offer(state,true);
  });
  const checks=new Map();
  function recognized(state){
    if([...viewers.values()].some(entry=>entry.standaloneAllowed&&!entry.settings.workbook&&entry.pairs.length))return;
    if([...viewers.values()].some(entry=>samePath(entry.settings.workbook,state.workbook)&&!entry.win.isDestroyed()))return;
    diagnostics.recognizedAt=Date.now();
    void offer({...state,hasAccounts:true});
  }
  function recognize(state){
    if(containsAccountName(state.sheet)){recognized(state);return;}
    const key=normalized(state.workbook),now=Date.now();
    let cached=checks.get(key);
    if(!cached||cached.expires<now){
      const started=Date.now();
      const promise=hasAccountSheets(state.workbook).then(found=>({found,failed:false}),()=>({found:false,failed:true}));
      cached={promise,expires:now+60000};checks.set(key,cached);
      promise.then(result=>{
        if(checks.get(key)!==cached)return;
        cached.expires=Date.now()+(result.failed?2000:60000);
        diagnostics.recognitionMs=Date.now()-started;
      });
    }
    cached.promise.then(result=>{
      if(result.found&&lastExcelState?.status==='active'&&samePath(lastExcelState.workbook,state.workbook))recognized(lastExcelState);
    });
  }
  function receive(message){
    if(message.kind==='monitor'){
      monitorMode=message.mode==='events'?'Eventos do Excel + reserva':'Monitor de reserva';
      diagnostics.mode=monitorMode;return;
    }
    if(message.kind==='signal'){
      diagnostics.signalAt=message.at;diagnostics.source=message.eventName;return;
    }
    if(message.kind==='books'){receiveBooks(message.workbooks);return;}
    if(message.kind==='interaction'){
      lastInteraction=message;
      for(const entry of viewers.values()){
        if(entry.browsing&&interactionKey(message)!==entry.browsing.interaction&&
          samePath(message.workbook,entry.settings.workbook)&&message.sheet===lastExcelState?.sheet){
          entry.browsing=null;if(lastExcelState)updateViewer(entry,lastExcelState);
        }
        guidance.update(entry,message);
      }
      return;
    }
    const state=message;
    if(!state.status)return;
    lastExcelState=state;
    diagnostics.stateAt=state.at||Date.now();
    if(state.source){
      diagnostics.source=state.source;
      diagnostics.signalLatencyMs=state.source!=='reserve'&&diagnostics.signalAt&&diagnostics.stateAt>=diagnostics.signalAt
        ?diagnostics.stateAt-diagnostics.signalAt:null;
    }
    for(const entry of viewers.values())updateViewer(entry,state);
    if(state.status==='no-excel'&&openBooks===null){offered.clear();checks.clear();}
    if(state.status==='active')recognize(state);
  }
  function launch(executable,args,mode){
    monitorMode=mode;diagnostics.mode=mode;
    const child=spawn(executable,args,{windowsHide:true,stdio:['pipe','pipe','pipe']});
    monitor=child;
    let pending='',stderr='';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data',chunk=>{
      pending+=chunk;const lines=pending.split(/\r?\n/);pending=lines.pop();
      for(const line of lines){try{receive(JSON.parse(line));}catch{}}
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-1000);});
    child.on('error',()=>{});
    child.on('close',()=>{
      if(monitor!==child)return;
      monitor=null;
      if(stopping)return;
      if(mode==='Monitor PowerShell'){
        diagnostics.mode='Monitor indisponível';
        return;
      }
      launchFallback();
    });
  }
  function launchFallback(){
    const script=fs.readFileSync(path.join(__dirname,'excel-active-sheet.ps1'),'utf8');
    launch('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],'Monitor PowerShell');
  }
  function start(){
    if(process.platform!=='win32'||monitor)return;
    stopping=false;
    const native=process.resourcesPath?path.join(process.resourcesPath,'ExcelMonitor.exe'):path.join(__dirname,'native','ExcelMonitor.exe');
    if(fs.existsSync(native))launch(native,[],'Monitor nativo conectando');
    else {
      const development=path.join(__dirname,'native','ExcelMonitor.exe');
      if(fs.existsSync(development))launch(development,[],'Monitor nativo conectando');
      else launchFallback();
    }
  }
  ipcMain.handle('excel-monitor-diagnostics',async()=>{
    const d=diagnostics;
    const lines=[
      `Monitor: ${d.mode}`,
      `Estado do Excel: ${lastExcelState?.status||'aguardando'}`,
      `Último sinal: ${d.source||'consulta de reserva'}`,
      `Sinal até leitura do Excel: ${d.signalLatencyMs==null?'Ainda não medido':d.signalLatencyMs+' ms'}`,
      `Leitura de metadados da planilha: ${d.recognitionMs==null?'Ainda não medido':d.recognitionMs+' ms'}`,
      `Última sugestão: ${d.promptAt?new Date(d.promptAt).toLocaleTimeString('pt-BR'):'Ainda não exibida'}`,
      'Os tempos começam quando o Excel disponibiliza o evento ou os dados ao Atlas.'
    ];
    await dialog.showMessageBox({type:'info',title:'Diagnóstico do Excel',message:'Acompanhamento do Excel',detail:lines.join('\n'),buttons:['Fechar']});
  });
  function stop(){stopping=true;monitor?.kill();for(const entry of viewers.values())entry.watcher?.kill();}
  return {start,stop};
};
