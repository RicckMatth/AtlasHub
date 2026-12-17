const fs=require('fs'),path=require('path');
const {DAILY_ROOT,monthName,dayFolder,validDate,inside,isIncomingSource,archiveRootForOutput,archiveSources,createDailyWatcher,fingerprint}=require('./daily-bank-watcher');
module.exports=function registerDailyBank({ipcMain,dialog,BrowserWindow,bank,config,saveConfig,getWindow}){
  const archives=new Map();let offering=false;
  function updateConfig(fn){const c=config();fn(c);saveConfig(c);}
  function processed(){return config().dailyBankProcessed||[];}
  function markProcessed(files){
    const hash=fingerprint(files);
    updateConfig(c=>{c.dailyBankProcessed=[hash,...(c.dailyBankProcessed||[]).filter(x=>x!==hash)].slice(0,100);});
  }
  const watcher=createDailyWatcher({
    inspect:bank.inspectDailySource,processed,
    onStatus:state=>{const win=getWindow();if(win&&!win.isDestroyed())win.webContents.send('daily-bank-status',state);},
    onOffer:async batch=>{
      const win=getWindow();if(!win||win.isDestroyed()||offering)return false;
      offering=true;
      try{
        if(win.isMinimized())win.restore();win.show();win.focus();
        const answer=await dialog.showMessageBox(win,{type:'question',title:'Extratos diários · Atlas Hub',
          message:'Novos extratos prontos para unificação',
          detail:`${batch.pairs} par(es) identificados para ${batch.date.split('-').reverse().join('/')}.\nDeseja escolher onde salvar o PDF unificado?`,
          buttons:['Unificar agora','Mais tarde'],defaultId:0,cancelId:1,noLink:true});
        if(answer.response!==0)return false;
        const [year,month,day]=batch.date.split('-');
        const monthFolder=path.join(DAILY_ROOT,monthName(Number(month)));
        let base=DAILY_ROOT;try{if((await fs.promises.stat(monthFolder)).isDirectory())base=monthFolder;}catch{}
        const save=await dialog.showSaveDialog(win,{title:'Salvar PDF unificado na pasta do mês',
          defaultPath:path.join(base,`${day}.${month}.pdf`),filters:[{name:'PDF',extensions:['pdf']}]});
        if(save.canceled||!save.filePath)return false;
        let output=save.filePath;if(!/\.pdf$/i.test(output))output+='.pdf';
        if(!archiveRootForOutput(DAILY_ROOT,output)){
          await dialog.showMessageBox(win,{type:'warning',title:'Destino do PDF',message:'Escolha uma pasta mensal dentro de EXTRATOS - DIÁRIOS.',buttons:['Entendi']});return false;
        }
        win.webContents.send('daily-bank-start',{files:batch.files,output,date:batch.date});
        return true;
      }finally{offering=false;}
    }
  });
  function registerResult(result){
    const {sourcePaths=[],...publicResult}=result;
    const output=publicResult.mergedPdf;
    if(!output||!sourcePaths.length)return publicResult;
    try{
      const files=sourcePaths.map(file=>{const stat=fs.statSync(file);return {file,size:stat.size,mtimeMs:stat.mtimeMs};});
      if(files.every(f=>isIncomingSource(DAILY_ROOT,f.file)))markProcessed(files);
      if(!archiveRootForOutput(DAILY_ROOT,output)||!files.every(f=>isIncomingSource(DAILY_ROOT,f.file)))return publicResult;
      const token=require('crypto').randomUUID();archives.set(token,{output,files,date:validDate(result.date)?result.date:''});
      while(archives.size>8)archives.delete(archives.keys().next().value);
      return {...publicResult,archiveToken:token};
    }catch{return {...publicResult,archiveWarning:'Não foi possível preparar o arquivamento dos originais.'};}
  }
  ipcMain.handle('daily-bank-status',()=>watcher.getStatus());
  ipcMain.handle('daily-bank-check',()=>watcher.retry());
  ipcMain.handle('daily-bank-enabled',(_,enabled)=>{updateConfig(c=>{c.dailyBankEnabled=Boolean(enabled);});watcher.setEnabled(enabled);return watcher.getStatus();});
  ipcMain.handle('daily-bank-archive',async(event,token)=>{
    const batch=archives.get(String(token));if(!batch)throw new Error('A opção de arquivamento expirou.');
    archives.delete(String(token));
    const win=BrowserWindow.fromWebContents(event.sender);
    const ask=options=>win?dialog.showMessageBox(win,options):dialog.showMessageBox(options);
    const answer=await ask({type:'question',title:'Organizar PDFs de origem',message:'Deseja mover os PDFs para dentro de rascunhos?',
      detail:'O PDF unificado já foi salvo. Somente os arquivos usados nesta unificação serão movidos.',
      buttons:['Sim, organizar','Não, manter originais'],defaultId:1,cancelId:1,noLink:true});
    if(answer.response!==0)return {cancelled:true};
    const root=archiveRootForOutput(DAILY_ROOT,batch.output);
    const realRoot=await fs.promises.realpath(DAILY_ROOT);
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
    const results=await archiveSources(DAILY_ROOT,batch.output,batch.files,destination);
    return {destination,moved:results.filter(x=>x.moved).length,failed:results.filter(x=>!x.moved).map(x=>({name:path.basename(x.file),error:x.error}))};
  });
  return {registerResult,start(){watcher.setEnabled(config().dailyBankEnabled!==false);watcher.start();},stop(){watcher.stop();}};
};
