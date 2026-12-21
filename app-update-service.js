const fs=require('fs');
const path=require('path');
const crypto=require('crypto');

const UPDATE_FOLDER_SEGMENTS=[
  '0Gerencial Receita automatizada',
  'Gerencial Receita - 24-25-26',
  'Sistemas Principais'
];
const DEFAULT_DICOF_ROOTS=[
  String.raw`I:\DICOF`,
  String.raw`G:\DICOF`,
  String.raw`\\cluster.nas.parana\DETRAN\SEDE\DICOF`
];
const INSTALLER_PATTERN=/^AtlasHub-Setup-(\d+(?:\.\d+){1,3})\.exe$/i;

function versionParts(version){
  if(typeof version!=='string'||!/^\d+(?:\.\d+){1,3}$/.test(version))return null;
  return version.split('.').map(part=>Number(part));
}
function compareVersions(left,right){
  const a=versionParts(String(left||'')),b=versionParts(String(right||''));
  if(!a||!b)throw new Error('Formato de versão inválido.');
  for(let i=0;i<Math.max(a.length,b.length);i++){
    const diff=(a[i]||0)-(b[i]||0);
    if(diff)return diff<0?-1:1;
  }
  return 0;
}
function installerVersion(fileName){
  const match=String(fileName||'').match(INSTALLER_PATTERN);
  return match&&versionParts(match[1])?match[1]:'';
}
function candidateUpdateDirectories({financialRoot='',configuredDirectory='',paths=path.win32,roots=DEFAULT_DICOF_ROOTS}={}){
  const candidates=[],add=folder=>{
    if(typeof folder!=='string'||!folder.trim())return;
    const absolute=paths.resolve(folder.trim());
    if(!candidates.some(value=>paths.normalize(value).toLowerCase()===paths.normalize(absolute).toLowerCase()))candidates.push(absolute);
  };
  add(configuredDirectory);
  if(financialRoot)add(paths.join(paths.dirname(financialRoot),...UPDATE_FOLDER_SEGMENTS));
  for(const root of roots)add(paths.join(root,...UPDATE_FOLDER_SEGMENTS));
  return candidates;
}
function createUpdateDirectoryResolver({getFinancialRoot=async()=>'',configuredDirectory=()=>'',isDirectory,paths=path.win32,roots=DEFAULT_DICOF_ROOTS}={}){
  const check=isDirectory||(async folder=>{
    try{
      if(!(await fs.promises.stat(folder)).isDirectory())return false;
      await fs.promises.readdir(folder);
      return true;
    }catch{return false;}
  });
  return async function resolveUpdateDirectory(){
    let financialRoot='';
    try{financialRoot=String(await getFinancialRoot()||'');}catch{}
    let configured='';
    try{configured=String(configuredDirectory()||'');}catch{}
    const candidates=candidateUpdateDirectories({financialRoot,configuredDirectory:configured,paths,roots});
    for(const folder of candidates)if(await check(folder))return folder;
    return '';
  };
}
function wait(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
async function listNewerInstallers(directory,currentVersion,{fileSystem=fs}={}){
  const entries=await fileSystem.promises.readdir(directory,{withFileTypes:true}),found=[];
  for(const entry of entries){
    if(!entry.isFile())continue;
    const version=installerVersion(entry.name);
    if(!version||compareVersions(version,currentVersion)<=0)continue;
    const filePath=path.join(directory,entry.name);
    try{
      const stat=await fileSystem.promises.lstat(filePath);
      if(!stat.isFile()||stat.isSymbolicLink()||stat.size<=0)continue;
      found.push({version,fileName:entry.name,filePath,directory,size:stat.size,mtimeMs:stat.mtimeMs});
    }catch{}
  }
  found.sort((a,b)=>compareVersions(b.version,a.version));
  return found;
}
function createAutoUpdateDetector({
  getDirectory,currentVersion,onAvailable=()=>{},fileSystem=fs,pollIntervalMs=30000,
  stabilityDelayMs=1800,delay=wait
}={}){
  if(typeof getDirectory!=='function')throw new TypeError('getDirectory precisa ser uma função.');
  let timer=null,inFlight=null,stopped=false,offered=new Set();
  const candidates=new Map();
  async function scan(){
    if(inFlight)return inFlight;
    const work=(async()=>{
      let directory='';
      try{directory=String(await getDirectory()||'');}catch{return null;}
      if(!directory)return null;
      let latest;
      try{latest=(await listNewerInstallers(directory,String(currentVersion()),{fileSystem}))[0];}catch{return null;}
      if(!latest||offered.has(latest.version))return null;
      try{
        const before=await fileSystem.promises.lstat(latest.filePath);
        if(!before.isFile()||before.isSymbolicLink()||before.size!==latest.size||before.mtimeMs!==latest.mtimeMs)return null;
        if(stabilityDelayMs>0)await delay(stabilityDelayMs);
        if(stopped)return null;
        const after=await fileSystem.promises.lstat(latest.filePath);
        if(!after.isFile()||after.isSymbolicLink()||after.size!==before.size||after.mtimeMs!==before.mtimeMs)return null;
        if(compareVersions(latest.version,String(currentVersion()))<=0)return null;
        const candidate={...latest,size:after.size,mtimeMs:after.mtimeMs};
        candidates.set(candidate.version,candidate);
        try{onAvailable({version:candidate.version,currentVersion:String(currentVersion()),fileName:candidate.fileName,directory:candidate.directory,size:candidate.size});}
        catch{candidates.delete(candidate.version);return null;}
        offered.add(candidate.version);
        return candidate;
      }catch{return null;}
    })();
    inFlight=work;
    try{return await work;}finally{if(inFlight===work)inFlight=null;}
  }
  function start(){
    if(timer)return;
    stopped=false;
    void scan();
    timer=setInterval(()=>void scan(),Math.max(5000,pollIntervalMs));
    timer.unref?.();
  }
  function stop(){stopped=true;if(timer)clearInterval(timer);timer=null;}
  function getCandidate(version){return candidates.get(String(version))||null;}
  return {scan,start,stop,getCandidate};
}
async function stageInstaller(candidate,tempRoot,{fileSystem=fs,id=crypto.randomUUID(),paths=path}={}){
  if(!candidate||!installerVersion(candidate.fileName)||installerVersion(candidate.fileName)!==String(candidate.version))
    throw new Error('O instalador selecionado não tem um nome de versão válido.');
  const source=path.resolve(candidate.filePath),initial=await fileSystem.promises.lstat(source);
  if(!initial.isFile()||initial.isSymbolicLink())throw new Error('O instalador deixou de estar disponível na pasta compartilhada.');
  if(initial.size!==candidate.size||initial.mtimeMs!==candidate.mtimeMs)throw new Error('O instalador mudou depois da detecção. Faça uma nova verificação.');
  const stageDirectory=path.join(tempRoot,`AtlasHub-Update-${String(id).replace(/[^a-z0-9-]/gi,'')}`);
  const destination=path.join(stageDirectory,path.basename(candidate.fileName));
  await fileSystem.promises.mkdir(stageDirectory,{recursive:true});
  try{
    await fileSystem.promises.copyFile(source,destination,fileSystem.constants.COPYFILE_EXCL);
    const [sourceAfter,staged]=await Promise.all([fileSystem.promises.lstat(source),fileSystem.promises.stat(destination)]);
    if(!sourceAfter.isFile()||sourceAfter.isSymbolicLink()||sourceAfter.size!==initial.size||sourceAfter.mtimeMs!==initial.mtimeMs||staged.size!==initial.size)
      throw new Error('A cópia do instalador não passou pela conferência de integridade.');
    return destination;
  }catch(error){
    await fileSystem.promises.rm(stageDirectory,{recursive:true,force:true}).catch(()=>{});
    throw error;
  }
}

module.exports={UPDATE_FOLDER_SEGMENTS,DEFAULT_DICOF_ROOTS,installerVersion,versionParts,compareVersions,
  candidateUpdateDirectories,createUpdateDirectoryResolver,listNewerInstallers,createAutoUpdateDetector,stageInstaller};
