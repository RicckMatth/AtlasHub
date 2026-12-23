const path=require('path'),{Worker}=require('worker_threads');
const workers=[],queues=[],memo=new Map(),generations=new Map();let sequence=0;
const canonical=file=>process.platform==='win32'?path.resolve(file).toLowerCase():path.resolve(file);
function sessionMemo(file,tag,create){
  const key=canonical(file)+'\0'+tag;
  if(!memo.has(key)){
    const pending=Promise.resolve().then(create);
    memo.set(key,pending);
    pending.catch(()=>{if(memo.get(key)===pending)memo.delete(key);});
  }
  return memo.get(key);
}
function workerAt(index){
  if(workers[index])return workers[index];
  const file=path.join(__dirname.replace(/app\.asar$/, 'app.asar.unpacked'),'workbook-session-worker.js');
  const worker=new Worker(file,{workerData:{xlsxPath:require.resolve('xlsx')}});
  const state={worker,pending:new Map()};workers[index]=state;worker.unref();
  worker.on('message',({id,result,error})=>{
    const request=state.pending.get(id);if(!request)return;
    state.pending.delete(id);clearTimeout(request.timer);
    if(!state.pending.size)worker.unref();
    if(error)request.reject(new Error(error));else request.resolve(result);
  });
  const fail=error=>{
    if(workers[index]===state)workers[index]=null;
    for(const request of state.pending.values()){clearTimeout(request.timer);request.reject(error);}
    state.pending.clear();
  };
  worker.on('error',fail);
  worker.on('exit',code=>fail(new Error('O leitor de planilhas foi encerrado ('+code+').')));
  return state;
}
function sendRequest(index,file,options){
  const state=workerAt(index),id=++sequence;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{
      // Restart the reader so a timed-out operation cannot leave stale cached work.
      void state.worker.terminate();
      reject(new Error('A leitura da planilha excedeu o tempo limite.'));
    },180000);
    state.pending.set(id,{resolve,reject,timer});state.worker.ref();
    try{state.worker.postMessage({id,file,options});}
    catch(error){clearTimeout(timer);state.pending.delete(id);if(!state.pending.size)state.worker.unref();reject(error);}
  });
}
// Start timeouts when work actually begins, including on slow network shares.
function request(index,file,options){
  const next=(queues[index]||Promise.resolve()).catch(()=>{}).then(()=>sendRequest(index,file,options));
  queues[index]=next;return next;
}
function forgetSessionMemo(file,tag){memo.delete(canonical(file)+'\0'+tag);}
async function snapshotWorkbooks(files){
  return Promise.all(files.map(async file=>{
    try{await request(slot(file),path.resolve(file),{snapshot:true});return true;}catch{return false;}
  }));
}
function warmWorkbooks(folder,files,profile){
  const root=canonical(folder),generation=generations.get(root)||0;
  const timer=setTimeout(()=>{
    void (async()=>{
      for(const file of files){
        if((generations.get(root)||0)!==generation)break;
        try{await readSessionWorkbook(file,{profile});}catch{/* A failed preview can be retried on demand. */}
      }
    })();
  },500);timer.unref?.();
}
function slot(file){
  let hash=0;for(const c of canonical(file))hash=(hash*31+c.charCodeAt(0))>>>0;
  return hash%2;
}
function readSessionWorkbook(file,options){
  const absolute=path.resolve(file),tag=JSON.stringify(options);
  return sessionMemo(absolute,tag,()=>request(slot(absolute),absolute,options));
}
async function clearWorkbookFile(file){
  const absolute=path.resolve(file),key=canonical(absolute);
  for(const memoKey of memo.keys())if(memoKey.split('\0')[0]===key)memo.delete(memoKey);
  await request(slot(absolute),absolute,{dropFile:absolute});
}
async function clearWorkbookCache(folder){
  const root=canonical(folder);
  generations.set(root,(generations.get(root)||0)+1);
  for(const key of memo.keys()){
    const file=key.split('\0')[0];
    if(file===root||canonical(path.dirname(file))===root)memo.delete(key);
  }
  await Promise.all(workers.map((state,index)=>state?request(index,'',{dropFolder:root}):null));
}
function closeWorkbookCache(){
  for(const state of workers)if(state)void state.worker.terminate();
  memo.clear();
}
module.exports={sessionMemo,forgetSessionMemo,readSessionWorkbook,clearWorkbookFile,clearWorkbookCache,closeWorkbookCache,warmWorkbooks,snapshotWorkbooks};
