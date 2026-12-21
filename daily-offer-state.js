const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {monthName,validDate}=require('./daily-bank-watcher');

function offerPaths(batch){
  if(!batch?.root||!validDate(batch.date))throw new Error('Lote inválido.');
  const [,month,day]=batch.date.split('-');
  return {
    output:path.join(batch.root,monthName(Number(month)),day+'.'+month+'.pdf'),
    lock:path.join(batch.root,'.atlas-unificacao-'+batch.date+'.lock')
  };
}
// Check the shared directory again while the offer is visible and before processing.
async function inspectOfferNow(batch){
  let paths;
  try{paths=offerPaths(batch);}catch{return {state:'unavailable'};}
  try{
    const output=await fs.promises.stat(paths.output).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
    if(output?.isFile()){
      if(!batch.archiveOnly)return {state:'completed',output:paths.output};
      if(output.size!==batch.outputSnapshot?.size||output.mtimeMs!==batch.outputSnapshot?.mtimeMs)return {state:'changed'};
    }else if(batch.archiveOnly)return {state:'changed'};
    if(batch.discovery){
      const current=await require('./daily-bank-watcher').listIncomingFiles(batch.root);
      const expected=batch.discovery.map(x=>x.file).sort();
      if(current.length!==expected.length||current.some((f,i)=>f!==expected[i]))return {state:'changed'};
    }
    // Discovery also records names whose stat failed. Keep checking the names,
    // but only validate metadata that was actually read. Selected originals
    // must always have metadata and are checked separately.
    const discovery=(batch.discovery||[]).filter(item=>Number.isFinite(item.size)&&Number.isFinite(item.mtimeMs));
    const unique=new Map();
    for(const item of [...discovery,...(batch.extras||[]),...(batch.snapshots||[])])unique.set(item.file,item);
    const items=[...unique.values()];
    for(let i=0;i<items.length;i+=16){
      const results=await Promise.all(items.slice(i,i+16).map(async item=>{
        try{
          const stat=await fs.promises.stat(item.file);
          return stat.isFile()&&stat.size===item.size&&stat.mtimeMs===item.mtimeMs;
        }catch(error){if(error.code==='ENOENT')return false;throw error;}
      }));
      if(results.some(ok=>!ok))return {state:'changed'};
    }
    if(!(await fs.promises.stat(batch.root)).isDirectory())return {state:'unavailable'};
    const lock=await fs.promises.stat(paths.lock).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
    return {state:lock?'busy':'ready'};
  }catch{return {state:'unavailable'};}
}
async function inspectOffer(batch,{timeoutMs=30000}={}){
  let timer;
  try{
    return await Promise.race([inspectOfferNow(batch),new Promise(resolve=>{
      timer=setTimeout(()=>resolve({state:'unavailable'}),timeoutMs);
    })]);
  }finally{clearTimeout(timer);}
}
async function acquireOfferLock(batch){
  const {lock}=offerPaths(batch),token=crypto.randomUUID();
  let handle;
  try{handle=await fs.promises.open(lock,'wx');}
  catch(error){if(error.code==='EEXIST')return null;throw error;}
  try{await handle.writeFile(JSON.stringify({token,computer:require('os').hostname(),startedAt:new Date().toISOString()}));}
  catch(error){await handle.close().catch(()=>{});await fs.promises.unlink(lock).catch(()=>{});throw error;}
  await handle.close();
  return async()=>{
    try{
      const owner=JSON.parse(await fs.promises.readFile(lock,'utf8'));
      if(owner.token===token)await fs.promises.unlink(lock);
    }catch{/* The share may have disconnected. Never remove another owner's lock. */}
  };
}
module.exports={offerPaths,inspectOffer,acquireOfferLock};
