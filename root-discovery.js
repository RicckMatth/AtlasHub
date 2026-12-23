const path=require('path'),fs=require('fs');

function rootCandidates({home='',platform=process.platform,systemDrive='',mappedRoots=[],quickFolders={},financialRoot='',detectedFinancialRoot='',configuredFolders=[],networkShares=[],backups=''}={}){
  const p=platform==='win32'?path.win32:path.posix,seen=new Set(),roots=[];
  const add=value=>{
    if(typeof value!=='string'||!value.trim())return;
    const root=p.resolve(value),key=root.replace(/[\\/]+$/,'').toLocaleLowerCase('pt-BR')||p.sep;
    if(seen.has(key))return;seen.add(key);roots.push(root);
  };
  add(home);if(platform==='win32')add(systemDrive);else add('/');
  for(const root of mappedRoots)add(root);
  for(const folder of Object.values(quickFolders))add(folder);
  add(financialRoot);add(detectedFinancialRoot);
  for(const folder of configuredFolders)add(folder);
  for(const folder of networkShares)add(folder);
  add(backups);
  return roots;
}

async function discoverAccessibleRoots(candidates,{timeoutMs=1200,concurrency=6,isReadableDirectory=async folder=>{
  const stat=await fs.promises.stat(folder);if(!stat.isDirectory())return false;
  await fs.promises.access(folder,fs.constants.R_OK);return true;
}}={}){
  const roots=Array.from(new Set(candidates||[])),available=[];let cursor=0;
  async function check(folder){
    let timer;
    try{
      const result=await Promise.race([
        Promise.resolve().then(()=>isReadableDirectory(folder)),
        new Promise(resolve=>{timer=setTimeout(()=>resolve(false),timeoutMs);})
      ]);
      if(result)available.push(folder);
    }catch{/* A disconnected location should not block other roots. */}
    finally{clearTimeout(timer);}
  }
  async function worker(){while(cursor<roots.length){const folder=roots[cursor++];await check(folder);}}
  await Promise.all(Array.from({length:Math.min(Math.max(1,concurrency),roots.length)},worker));
  return available.sort((a,b)=>a.localeCompare(b,'pt-BR',{numeric:true,sensitivity:'base'}));
}

module.exports={rootCandidates,discoverAccessibleRoots};
