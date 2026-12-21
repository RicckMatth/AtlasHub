const fs=require('fs'),path=require('path');
const {inspectOffer,acquireOfferLock}=require('./daily-offer-state');
const {archiveUnifiedSources}=require('./daily-bank-pipeline');
const {DAILY_ROOT,monthName,dayFolder,validDate,inside,isIncomingSource,archiveRootForOutput,archiveSources,createDailyWatcher,fingerprint}=require('./daily-bank-watcher');
module.exports=function registerDailyBank({ipcMain,dialog,BrowserWindow,bank,config,saveConfig,getWindow,getDailyRoot,rememberUnified=()=>{}}){
  const archives=new Map(),emptyFolderReviews=new Map();let offering=false,activeOffer=null;
  function showOffer(batch){
    return new Promise(resolve=>{
      const {screen}=require('electron');
      const area=screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
      const width=Math.min(540,area.width),height=Math.min(500,area.height);
      const popup=new BrowserWindow({width,height,x:area.x+Math.max(0,area.width-width-24),
        y:area.y+Math.max(0,area.height-height-24),show:false,frame:false,resizable:false,
        minimizable:false,maximizable:false,alwaysOnTop:true,skipTaskbar:true,
        backgroundColor:'#edf2ee',webPreferences:{preload:path.join(__dirname,'daily-offer-preload.js'),
          contextIsolation:true,nodeIntegration:false,sandbox:true}});
      let settled=false,checking=false,timer;
      const finish=choice=>{
        if(settled)return;
        settled=true;clearInterval(timer);ipcMain.removeListener('daily-offer-action',onAction);
        if(activeOffer?.popup===popup)activeOffer=null;
        if(!popup.isDestroyed())popup.close();
        resolve(choice);
      };
      const onAction=(event,choice)=>{
        if(event.sender!==popup.webContents||!['start','later'].includes(choice))return;
        finish(choice);
      };
      ipcMain.on('daily-offer-action',onAction);
      activeOffer={popup,cancel:()=>finish('invalidated'),details:{
        selectedDate:batch.date,groups:batch.groups||[],review:batch.review||[]
      }};
      popup.on('closed',()=>finish('later'));
      popup.once('ready-to-show',()=>{
        if(settled)return;
        popup.setAlwaysOnTop(true,'floating');popup.show();popup.moveTop();popup.focus();
      });
      const [year,month,day]=batch.date.split('-');
      const query={date:day+'/'+month+'/'+year,files:String(batch.files.length),pairs:String(batch.pairs),
        currentOnly:String(batch.currentOnly||0),
        output:day+'.'+month+'.pdf',extras:String(batch.extras?.length||0),unreadable:String(batch.unreadableCount||0),
        archiveOnly:batch.archiveOnly?'1':'0',inferred:String(batch.inferred?.length||0),pending:(batch.pendingDates||[]).map(d=>d.split('-').reverse().join('/')).join(', ')};
      popup.loadFile(path.join(__dirname,'renderer','daily-offer.html'),{query}).catch(()=>finish('invalidated'));
      timer=setInterval(async()=>{
        if(checking||settled)return;
        checking=true;
        try{
          const current=await inspectOffer(batch);
          if(current.state!=='ready'&&!settled){
            finish(current.state==='completed'?'completed':'invalidated');
          }
        }finally{checking=false;}
      },3000);
      timer.unref?.();
    });
  }
  ipcMain.handle('daily-offer-details',event=>{
    if(!activeOffer||activeOffer.popup.isDestroyed()||event.sender!==activeOffer.popup.webContents)
      throw new Error('Aviso indisponível.');
    return activeOffer.details;
  });
  function reportOfferState(state,message){
    const win=getWindow();
    if(win&&!win.isDestroyed())win.webContents.send('daily-bank-status',{state,enabled:true,message});
  }
  function updateConfig(fn){const c=config();fn(c);saveConfig(c);}
  function queueEmptyFolderReview(root,folders){
    if(!folders?.length)return '';
    const token=require('crypto').randomUUID();
    emptyFolderReviews.set(token,{root,folders:[...folders]});
    while(emptyFolderReviews.size>30)emptyFolderReviews.delete(emptyFolderReviews.keys().next().value);
    return token;
  }
  function processed(){return config().dailyBankProcessed||[];}
  function markProcessed(files){
    const hash=fingerprint(files);
    updateConfig(c=>{c.dailyBankProcessed=[hash,...(c.dailyBankProcessed||[]).filter(x=>x!==hash)].slice(0,100);});
  }
  const watcher=createDailyWatcher({
    inspect:bank.inspectDailySource,verifyExisting:bank.verifyExistingMerge,processed,getRoot:getDailyRoot,
    onStatus:state=>{const win=getWindow();if(win&&!win.isDestroyed())win.webContents.send('daily-bank-status',state);},
    onOffer:async batch=>{
      const win=getWindow();if(!win||win.isDestroyed()||offering)return false;
      offering=true;
      let release=null;
      try{
        const initial=await inspectOffer(batch);
        if(initial.state!=='ready'){
          if(initial.state==='busy')reportOfferState('waiting','Outro computador está organizando este lote. Se a trava persistir após a conclusão, confira a pasta compartilhada.');
          else if(initial.state==='unavailable')reportOfferState('waiting','Lote detectado, mas a pasta compartilhada não respondeu à conferência.');
          return initial.state==='completed'?'dismissed':'invalidated';
        }
        const answer=await showOffer(batch);
        if(answer==='completed'){
          reportOfferState('watching','O PDF unificado desta data já existe na pasta compartilhada.');
          return 'dismissed';
        }
        if(answer==='invalidated'){
          reportOfferState('watching','Aviso encerrado. Os arquivos mudaram ou estão sendo processados em outro computador.');
          return 'invalidated';
        }
        if(answer!=='start')return 'dismissed';
        release=await acquireOfferLock(batch);
        if(!release){
          reportOfferState('waiting','Outro computador está organizando este lote.');
          return 'invalidated';
        }
        // The lock was acquired after the click. Recheck sources and output without treating our own lock as busy.
        const current=await inspectOffer(batch);
        if(current.state!=='busy'){
          reportOfferState('watching','O lote mudou antes da unificação. A pasta será verificada novamente.');
          return current.state==='completed'?'dismissed':'invalidated';
        }
        const {runDailyPipeline,archiveExistingBatch}=require('./daily-bank-pipeline');
        const emit=state=>{if(!win.isDestroyed())win.webContents.send('daily-bank-pipeline',state);};
        const result=await (batch.archiveOnly?archiveExistingBatch:runDailyPipeline)({root:batch.root||DAILY_ROOT,batch,bank,emit,remember:rememberUnified});
        result.cleanupToken=queueEmptyFolderReview(batch.root||DAILY_ROOT,result.emptyFolders);
        if(result.cleanupToken&&!win.isDestroyed())win.webContents.send('daily-bank-empty-folders',result.cleanupToken);
        if(!result.error)markProcessed([...batch.snapshots,...(batch.extras||[])]);
        return 'dismissed';
      }finally{if(release)await release();offering=false;}
    }
  });
  async function registerResult(result){
    const {sourcePaths=[],...publicResult}=result;
    const output=publicResult.mergedPdf;
    const dailyRoot=getDailyRoot?await getDailyRoot():DAILY_ROOT;
    if(!dailyRoot)return publicResult;
    if(!output||!sourcePaths.length)return publicResult;
    try{
      const files=sourcePaths.map(file=>{const stat=fs.statSync(file);return {file,size:stat.size,mtimeMs:stat.mtimeMs};});
      if(files.every(f=>isIncomingSource(dailyRoot,f.file,true))){
        if(validDate(result.date)){
          const archive=await archiveUnifiedSources({root:dailyRoot,output,date:result.date,sourcePaths});
          if(!archive.failed.length)markProcessed(files);
          archive.cleanupToken=queueEmptyFolderReview(dailyRoot,archive.emptyFolders);
          return {...publicResult,archive};
        }
        markProcessed(files);
      }
      if(!archiveRootForOutput(dailyRoot,output)||!files.every(f=>isIncomingSource(dailyRoot,f.file,true)))return publicResult;
      const token=require('crypto').randomUUID();archives.set(token,{output,files,date:validDate(result.date)?result.date:''});
      while(archives.size>8)archives.delete(archives.keys().next().value);
      return {...publicResult,archiveToken:token};
    }catch{return {...publicResult,archiveWarning:'Não foi possível preparar o arquivamento dos originais.'};}
  }
  ipcMain.handle('daily-bank-status',()=>watcher.getStatus());
  ipcMain.handle('daily-bank-check',()=>watcher.retry());
  ipcMain.handle('daily-bank-enabled',(_,enabled)=>{updateConfig(c=>{c.dailyBankEnabled=Boolean(enabled);});if(!enabled)activeOffer?.cancel();watcher.setEnabled(enabled);return watcher.getStatus();});
  ipcMain.handle('daily-bank-archive',async(event,token)=>{
    const batch=archives.get(String(token));if(!batch)throw new Error('A opção de arquivamento expirou.');
    archives.delete(String(token));
    const win=BrowserWindow.fromWebContents(event.sender);
    const ask=options=>win?dialog.showMessageBox(win,options):dialog.showMessageBox(options);
    const answer=await ask({type:'question',title:'Organizar PDFs de origem',message:'Deseja mover os PDFs para dentro de rascunhos?',
      detail:'O PDF unificado já foi salvo. Somente os arquivos usados nesta unificação serão movidos.',
      buttons:['Sim, organizar','Não, manter originais'],defaultId:1,cancelId:1,noLink:true});
    if(answer.response!==0)return {cancelled:true};
    const dailyRoot=getDailyRoot?await getDailyRoot():DAILY_ROOT;
    if(!dailyRoot)throw new Error('Pasta de extratos indisponível.');
    const root=archiveRootForOutput(dailyRoot,batch.output);
    if(!root)throw new Error('O destino não pertence à pasta mensal atual.');
    const realRoot=await fs.promises.realpath(dailyRoot);
    const realMonth=await fs.promises.realpath(path.dirname(root));
    if(!inside(realRoot,realMonth))throw new Error('A pasta mensal está fora do diretório de extratos.');
    try{await fs.promises.mkdir(root,{recursive:false});}catch(error){if(error.code!=='EEXIST')throw new Error('Não foi possível preparar RASCUNHO: '+error.message);}
    const suggested=batch.date?dayFolder(batch.date):'';
    const choice=await ask({type:'question',title:'Pasta do dia',message:'Escolha a pasta do dia em RASCUNHO',
      detail:suggested?`Pasta sugerida · ${suggested}\nVocê pode criar a pasta sugerida ou escolher uma existente.`:'Escolha ou crie a pasta referente ao dia do documento.',
      buttons:suggested?['Criar pasta do dia','Escolher pasta','Cancelar']:['Escolher pasta','Cancelar'],defaultId:suggested?1:0,cancelId:suggested?2:1,noLink:true});
    let destination='';
    if(suggested&&choice.response===0){
      destination=path.join(root,suggested);
      try{await fs.promises.mkdir(destination);}catch(error){if(error.code!=='EEXIST')throw error;}
    }else if(choice.response===(suggested?1:0)){
      const options={title:'Selecione ou crie a pasta do dia dentro de RASCUNHO',defaultPath:root,properties:['openDirectory','createDirectory']};
      const pick=win?await dialog.showOpenDialog(win,options):await dialog.showOpenDialog(options);
      if(pick.canceled||!pick.filePaths[0])return {cancelled:true};
      destination=pick.filePaths[0];
    }else return {cancelled:true};
    const results=await archiveSources(dailyRoot,batch.output,batch.files,destination);
    return {destination,moved:results.filter(x=>x.moved).length,failed:results.filter(x=>!x.moved).map(x=>({name:path.basename(x.file),error:x.error}))};
  });
  ipcMain.handle('daily-bank-delete-empty-folders',async(event,token)=>{
    const review=emptyFolderReviews.get(String(token));
    if(!review)throw new Error('A confirmação das pastas vazias expirou.');
    emptyFolderReviews.delete(String(token));
    const folders=[];
    for(const dir of review.folders){
      try{
        const stat=await fs.promises.lstat(dir);
        if(stat.isDirectory()&&!stat.isSymbolicLink()&&(await fs.promises.readdir(dir)).length===0)folders.push(dir);
      }catch(error){if(error.code!=='ENOENT')throw error;}
    }
    if(!folders.length)return {deleted:[],failed:[],cancelled:false};
    const win=BrowserWindow.fromWebContents(event.sender);
    const options={type:'question',title:'Pastas de origem vazias',
      message:folders.length===1?'O PDF original foi movido e esta pasta ficou vazia. Deseja apagá-la?':'Os PDFs originais foram movidos e '+folders.length+' pastas ficaram vazias. Deseja apagá-las?',
      detail:folders.join('\n'),buttons:['Apagar pastas vazias','Manter pastas'],defaultId:1,cancelId:1,noLink:true};
    const answer=win?await dialog.showMessageBox(win,options):await dialog.showMessageBox(options);
    if(answer.response!==0)return {deleted:[],failed:[],cancelled:false,kept:folders};
    const deleted=[],failed=[],root=await fs.promises.realpath(review.root);
    for(const dir of folders){
      try{
        const real=await fs.promises.realpath(dir);
        if(!inside(root,real))throw new Error('A pasta está fora do diretório monitorado.');
        if((await fs.promises.readdir(real)).length)throw new Error('A pasta recebeu arquivos novos e não está vazia.');
        await fs.promises.rmdir(real);deleted.push(real);
      }catch(error){if(error.code!=='ENOENT')failed.push({folder:dir,error:error.message});}
    }
    return {deleted,failed,cancelled:false};
  });
  return {registerResult,start(){watcher.setEnabled(config().dailyBankEnabled!==false);watcher.start();},stop(){activeOffer?.cancel();watcher.stop();}};
};
