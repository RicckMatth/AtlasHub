const fs=require('fs'),path=require('path'),crypto=require('crypto');

const DAILY_ROOT=String.raw`G:\DICOF\Financeiro 2026\04 - EXTRATOS - DIÁRIOS`;
const MONTHS=['JANEIRO','FEVEREIRO','MARÇO','ABRIL','MAIO','JUNHO','JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'];
function monthName(month){return String(month).padStart(2,'0')+' - '+MONTHS[month-1];}
function localDate(date){return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');}
function validDate(date){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date||''))return false;
  const [y,m,d]=date.split('-').map(Number),v=new Date(y,m-1,d);
  return v.getFullYear()===y&&v.getMonth()===m-1&&v.getDate()===d;
}
function dayFolder(date){const [y,m,d]=date.split('-');return `${d}.${m}.${y}`;}
function isLooseName(name){
  const stem=path.basename(name,path.extname(name));
  return /\.pdf$/i.test(name)&&!/(unificad|atlas|\.partial|\.backup)/i.test(stem)&&!/^\d{1,2}[._ -]\d{1,2}(?:[._ -]\d{2,4})?$/.test(stem);
}
function fingerprint(files){
  return crypto.createHash('sha256').update(JSON.stringify(files.map(f=>[path.resolve(f.file).toLowerCase(),f.size,f.mtimeMs]).sort((a,b)=>a[0].localeCompare(b[0])))).digest('hex');
}
function buildBatch(files){
  if(files.length<2||files.length>250)return null;
  const extras=files.filter(f=>f.kind==='outro'&&f.reason);
  const statements=files.filter(f=>!extras.includes(f));
  const dates=new Set(statements.filter(f=>f.kind==='corrente').map(f=>f.date).filter(validDate));
  if(dates.size!==1||statements.some(f=>f.kind==='corrente'&&!validDate(f.date)))return null;
  const date=[...dates][0],groups=new Map();
  for(const f of statements){
    if(!f.accountKey||!['corrente','aplicação'].includes(f.kind))return null;
    const group=groups.get(f.accountKey)||{corrente:[],aplicação:[]};group[f.kind].push(f);groups.set(f.accountKey,group);
  }
  if(!groups.size)return null;
  for(const group of groups.values()){
    if(group.corrente.length!==1||group.aplicação.length!==1)return null;
    const a=group.corrente[0].agencyKey,b=group.aplicação[0].agencyKey;
    if(a&&b&&a!==b)return null;
  }
  const snapshot=({file,size,mtimeMs})=>({file,size,mtimeMs});
  return {date,files:statements.map(f=>f.file),snapshots:statements.map(snapshot),
    extras:extras.map(f=>({...snapshot(f),reason:f.reason})),fingerprint:fingerprint(files),pairs:groups.size};
}
function samePath(a,b){return path.relative(path.resolve(a),path.resolve(b))==='';}
function inside(root,target){
  const rel=path.relative(path.resolve(root),path.resolve(target));
  return rel!==''&&rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel);
}
function isIncomingSource(root,file){
  const parts=path.relative(path.resolve(root),path.resolve(file)).split(path.sep);
  if(!inside(root,file)||!isLooseName(parts.at(-1)))return false;
  if(parts.length===1)return true;
  const month=Number(parts[0].slice(0,2));
  return parts.length===2&&month>=1&&month<=12&&parts[0]===monthName(month);
}
function archiveRootForOutput(root,output){
  const rel=path.relative(path.resolve(root),path.resolve(output)),parts=rel.split(path.sep);
  if(parts.length!==2||!/^\d{2} - [A-ZÇÃÉ]+$/.test(parts[0]))return '';
  const month=Number(parts[0].slice(0,2));
  if(month<1||month>12||parts[0]!==monthName(month)||!(/\.pdf$/i.test(parts[1])))return '';
  return path.join(root,parts[0],'RASCUNHO');
}
async function secureDirectory(root,dir){
  const realRoot=await fs.promises.realpath(root),real=await fs.promises.realpath(dir);
  if(!samePath(real,realRoot)&&!inside(realRoot,real))throw new Error('A pasta está fora do diretório de extratos.');
  if(!(await fs.promises.stat(real)).isDirectory())throw new Error('Selecione uma pasta.');
  return real;
}
async function digest(file){
  const hash=crypto.createHash('sha256');
  for await(const chunk of fs.createReadStream(file))hash.update(chunk);
  return hash.digest('hex');
}
async function archiveSources(root,output,sources,destination,onProgress=()=>{}){
  const archiveRoot=archiveRootForOutput(root,output);
  if(!archiveRoot||!sources.length)throw new Error('O destino precisa estar na pasta mensal de extratos.');
  const realArchive=await secureDirectory(root,archiveRoot),realDest=await secureDirectory(root,destination);
  if(!samePath(path.dirname(realDest),realArchive))throw new Error('Escolha uma pasta de dia dentro de RASCUNHO.');
  const outputReal=await fs.promises.realpath(output).catch(()=>path.resolve(output)),results=[];
  for(const item of sources){
    onProgress(results.length,sources.length);
    const file=typeof item==='string'?item:item.file;
    let target='';
    try{
      const real=await fs.promises.realpath(file);
      if(!isIncomingSource(await fs.promises.realpath(root),real)||samePath(real,outputReal))throw new Error('Origem não permitida.');
      const before=await fs.promises.stat(real);
      if(typeof item!=='string'&&(before.size!==item.size||before.mtimeMs!==item.mtimeMs))throw new Error('O arquivo mudou após a unificação.');
      target=path.join(realDest,path.basename(real));
      await fs.promises.copyFile(real,target,fs.constants.COPYFILE_EXCL);
      try{
        const [a,b,after]=await Promise.all([digest(real),digest(target),fs.promises.stat(real)]);
        if(a!==b||before.size!==after.size||before.mtimeMs!==after.mtimeMs)throw new Error('A cópia não pôde ser verificada.');
        await fs.promises.unlink(real);
      }catch(error){await fs.promises.unlink(target).catch(()=>{});throw error;}
      results.push({file,moved:true});
    }catch(error){results.push({file,moved:false,error:error.code==='EEXIST'?'Já existe um arquivo com esse nome no destino.':error.message});}
  }
  return results;
}
function createDailyWatcher({root=DAILY_ROOT,inspect,onOffer,onStatus=()=>{},processed=()=>[],now=()=>new Date(),quietMs=60000,intervalMs=15000}){
  const cache=new Map(),dismissed=new Set();let timer=null,running=false,enabled=true,lastStatus={state:'starting'},pending=false;
  function status(value){lastStatus={...value,enabled};onStatus(lastStatus);}
  async function scan({manual=false}={}){
    if(running||pending)return lastStatus;
    if(!enabled&&!manual)return lastStatus;
    running=true;
    try{
      const current=now(),folders=[root];
      const candidates=[],seen=new Set();let rootAvailable=false,unstable=false;
      for(const folder of folders){
        let entries;try{entries=await fs.promises.readdir(folder,{withFileTypes:true});if(folder===root)rootAvailable=true;}catch{continue;}
        for(const entry of entries){
          if(!entry.isFile()||!isLooseName(entry.name))continue;
          const file=path.join(folder,entry.name),key=path.resolve(file).toLowerCase();seen.add(key);
          try{
            const stat=await fs.promises.stat(file),signature=stat.size+':'+stat.mtimeMs;
            let saved=cache.get(key);
            if(!saved||saved.signature!==signature){saved={signature,since:current.getTime(),info:undefined};cache.set(key,saved);}
            if(current.getTime()-saved.since<quietMs){unstable=true;continue;}
            if(saved.info===undefined){try{saved.info=await inspect(file);}catch{unstable=true;continue;}}
            if(saved.info)candidates.push({...saved.info,file,size:stat.size,mtimeMs:stat.mtimeMs,folder});
            else unstable=true;
          }catch{}
        }
      }
      for(const key of cache.keys())if(!seen.has(key))cache.delete(key);
      if(!rootAvailable){status({state:'unavailable',root});return lastStatus;}
      const batches=(unstable?[]:folders.map(folder=>buildBatch(candidates.filter(f=>f.folder===folder))).filter(Boolean))
        .sort((a,b)=>b.date.localeCompare(a.date));
      const completed=new Set(processed()),batch=batches.find(b=>!completed.has(b.fingerprint)&&!dismissed.has(b.fingerprint));
      status({state:batch?'ready':(unstable||candidates.length)?'waiting':'watching',root,count:candidates.length});
      if(batch){
        pending=true;
        try{await onOffer(batch);dismissed.add(batch.fingerprint);}
        catch{dismissed.add(batch.fingerprint);}
        finally{pending=false;}
      }
    }finally{running=false;}
    return lastStatus;
  }
  return {scan, getStatus:()=>lastStatus, setEnabled:value=>{enabled=Boolean(value);if(!enabled)status({state:'disabled',root});else void scan();},
    start(){if(timer)return;timer=setInterval(()=>void scan().catch(()=>{}),intervalMs);timer.unref?.();void scan().catch(()=>{});},
    stop(){if(timer)clearInterval(timer);timer=null;},
    retry(){dismissed.clear();return scan({manual:true});}};
}
module.exports={DAILY_ROOT,monthName,localDate,validDate,dayFolder,isLooseName,fingerprint,buildBatch,samePath,inside,isIncomingSource,archiveRootForOutput,archiveSources,createDailyWatcher};
