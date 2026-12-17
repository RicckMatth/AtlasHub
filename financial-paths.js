// Resolve the financial share per Windows profile without mapping drives or storing credentials.
const fs=require('fs'),path=require('path'),{execFile}=require('child_process');
const DEFAULT_FINANCE_ROOT=String.raw`I:\DICOF\Financeiro 2026`;
const KNOWN_UNC_ROOT=String.raw`\\cluster.nas.parana\DETRAN\SEDE\DICOF\Financeiro 2026`;
const DAILY_SUB='04 - EXTRATOS - DIÁRIOS',ARREC_SUB='01 - ARRECADAÇÃO';
function timed(promise,ms){
  let timer;
  return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Tempo de acesso excedido.')),ms);})])
    .finally(()=>clearTimeout(timer));
}
function windowsRoots(){
  return new Promise(resolve=>{
    execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      'Get-PSDrive -PSProvider FileSystem | Select-Object Root,DisplayRoot | ConvertTo-Json -Compress'],
      {windowsHide:true,timeout:6000,maxBuffer:128*1024},(error,stdout)=>{
        if(error)return resolve([]);
        try{const data=JSON.parse(stdout.replace(/^\uFEFF/,''));resolve((Array.isArray(data)?data:[data]).flatMap(x=>[x.DisplayRoot,x.Root]).filter(Boolean));}
        catch{resolve([]);}
      });
  });
}
function rootCandidates(roots,paths=path.win32){
  const result=[];
  for(const root of roots){
    if(typeof root!=='string'||!paths.isAbsolute(root))continue;
    result.push(paths.join(root,'DICOF','Financeiro 2026'),paths.join(root,'Financeiro 2026'));
    if(/Financeiro 2026[\\/]?$/i.test(root))result.push(root);
  }
  return result;
}
async function usableRoot(folder){
  const entries=await timed(fs.promises.readdir(folder,{withFileTypes:true}),3500);
  // A reachable drive alone is insufficient. Check the expected financial directory.
  return entries.some(e=>[DAILY_SUB,ARREC_SUB].some(n=>e.name.toUpperCase()===n.toUpperCase())||
    /^(0[1-9]|1[0-2])\s*[-–]\s*[a-zÀ-ÿ]+\s+2026\.(xlsx|xlsm|xlsb|xls)$/i.test(e.name));
}
function createFinancialPaths({configured=()=>'',probe=usableRoot,driveRoots=windowsRoots,platform=process.platform,paths=path}={}){
  let cached='',expires=0,inFlight=null;
  async function resolve({refresh=false}={}){
    const custom=String(configured()||'').trim();
    if(!refresh&&Date.now()<expires)return cached;
    if(inFlight)return inFlight;
    const work=(async()=>{
      const test=async p=>{try{return await probe(p)?p:'';}catch{return '';}};
      // An explicitly selected path remains authoritative, even when offline.
      if(custom)return test(custom);
      if(platform!=='win32')return '';
      const direct=await test(DEFAULT_FINANCE_ROOT);
      if(direct)return direct;
      const legacy=await test(DEFAULT_FINANCE_ROOT.replace(/^I:/,'G:'));
      if(legacy)return legacy;
      const unc=await test(KNOWN_UNC_ROOT);
      if(unc)return unc;
      const roots=await driveRoots().catch(()=>[]);
      const candidates=[...new Set(rootCandidates(roots,paths))];
      // Limit concurrent network probes.
      for(let i=0;i<candidates.length;i+=4){
        const found=await Promise.all(candidates.slice(i,i+4).map(test));
        if(found.some(Boolean))return found.find(Boolean);
      }
      return '';
    })();
    inFlight=work;
    try{const value=await work;cached=value;expires=Date.now()+(value?30000:5000);return value;}
    finally{if(inFlight===work)inFlight=null;}
  }
  function invalidate(){cached='';expires=0;}
  return {resolve,invalidate};
}
module.exports={DEFAULT_FINANCE_ROOT,KNOWN_UNC_ROOT,DAILY_SUB,ARREC_SUB,rootCandidates,createFinancialPaths};
