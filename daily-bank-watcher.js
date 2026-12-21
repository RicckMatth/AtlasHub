const fs=require('fs'),path=require('path'),crypto=require('crypto');

const DAILY_ROOT=String.raw`I:\DICOF\Financeiro 2026\04 - EXTRATOS - DIÁRIOS`;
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
function isDateNamedPdf(name){return /^\d{1,2}[._ -]\d{1,2}(?:[._ -]\d{2,4})?\.pdf$/i.test(name);}
function isWatchName(name){return isLooseName(name)||isDateNamedPdf(name);}
function fingerprint(files){
  return crypto.createHash('sha256').update(JSON.stringify(files.map(f=>[path.resolve(f.file).toLowerCase(),f.size,f.mtimeMs]).sort((a,b)=>a[0].localeCompare(b[0])))).digest('hex');
}
// Select complete current/investment pairs. Everything else is reported as surplus.
function buildBatch(files,{allowCurrentOnly=false}={}){
  if(!Array.isArray(files)||files.length<(allowCurrentOnly?1:2)||files.length>250)return null;
  const candidates=files.filter(f=>f.accountKey&&['corrente','aplicação'].includes(f.kind));
  const agencies=new Map();
  for(const f of candidates){
    if(!f.agencyKey)continue;
    const set=agencies.get(f.accountKey)||new Set();set.add(f.agencyKey);agencies.set(f.accountKey,set);
  }
  const groups=new Map(),reasons=new Map();
  for(const f of candidates){
    const known=agencies.get(f.accountKey);
    if(!f.agencyKey&&known?.size>1){reasons.set(f,'Agência ambígua');continue;}
    const agency=f.agencyKey||(known?.size===1?[...known][0]:'');
    const key=JSON.stringify([f.accountKey,agency]);
    const group=groups.get(key)||{corrente:[],aplicação:[]};
    group[f.kind].push(f);groups.set(key,group);
  }
  const dates=[...new Set(candidates.filter(f=>f.kind==='corrente'&&validDate(f.date)).map(f=>f.date))];
  const rank=(a,b)=>(Number(b.mtimeMs)||0)-(Number(a.mtimeMs)||0)||String(a.file).localeCompare(String(b.file),'pt-BR',{numeric:true});
  const latestByGroup=new Map();
  for(const [key,group] of groups){
    const days=group.corrente.map(f=>f.date).filter(validDate).sort().reverse();
    if(days.length)latestByGroup.set(key,days[0]);
  }
  const plans=dates.map(date=>{
    const selected=[];let pairs=0,currentOnly=0,ambiguous=false;
    for(const [key,group] of groups){
      const current=group.corrente.filter(f=>f.date===date).sort(rank);
      const investment=group.aplicação.filter(f=>f.date?f.date===date:
        latestByGroup.get(key)===date&&(!f.referenceMonth||f.referenceMonth===date.slice(0,7))).sort(rank);
      if(!current.length)continue;
      if(allowCurrentOnly&&(current.length>1||investment.length>1)){ambiguous=true;continue;}
      if(investment.length){selected.push(current[0],investment[0]);pairs++;}
      else if(allowCurrentOnly){selected.push(current[0]);currentOnly++;}
    }
    return {date,selected,pairs,currentOnly,ambiguous};
  }).sort((a,b)=>b.selected.length-a.selected.length||b.date.localeCompare(a.date));
  if(!plans.length||!plans[0].selected.length||plans[0].ambiguous)return null;
  const {date,selected,pairs,currentOnly}=plans[0],chosen=new Set(selected);
  const snapshot=({file,size,mtimeMs,identifiedOriginal})=>({file,size,mtimeMs,...(identifiedOriginal?{identifiedOriginal:true}:{})});
  const extras=files.filter(f=>!chosen.has(f)&&(!allowCurrentOnly||(f.kind==='outro'&&f.reason))).map(f=>({
    ...snapshot(f),reason:reasons.get(f)||f.reason||
      (f.kind==='corrente'&&f.date!==date?'Data diferente ou inválida':
       f.kind==='corrente'||f.kind==='aplicação'?'Extrato sem par ou excedente':'Documento sem par identificado')
  }));
  return {date,files:selected.map(f=>f.file),snapshots:selected.map(snapshot),extras,
    fingerprint:fingerprint([...selected,...extras]),pairs,currentOnly};
}
function samePath(a,b){return path.relative(path.resolve(a),path.resolve(b))==='';}
function inside(root,target){
  const rel=path.relative(path.resolve(root),path.resolve(target));
  return rel!==''&&rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel);
}
function isIncomingSource(root,file,identifiedOriginal=false){
  if(identifiedOriginal){
    const parent=path.dirname(path.resolve(file)),base=path.dirname(parent);
    const daily=path.resolve(root);
    const allowedBase=samePath(base,daily)||(path.basename(daily).toUpperCase()==='04 - EXTRATOS - DIÁRIOS'&&samePath(base,path.dirname(daily)));
    if(allowedBase&&require('./daily-folder-batches').dayDirectoryName(path.basename(parent))&&
      /\.pdf$/i.test(file)&&!/(unificad|atlas|\.partial|\.backup)/i.test(path.basename(file)))return true;
  }
  const parts=path.relative(path.resolve(root),path.resolve(file)).split(path.sep);
  if(!inside(root,file)||!(isLooseName(parts.at(-1))||(identifiedOriginal&&isDateNamedPdf(parts.at(-1)))))return false;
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
async function archiveSources(root,output,sources,destination,onProgress=()=>{},archiveRootOverride=''){
  const archiveRoot=archiveRootOverride?path.resolve(archiveRootOverride):archiveRootForOutput(root,output);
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
      if(!isIncomingSource(await fs.promises.realpath(root),real,typeof item!=='string'&&item.identifiedOriginal===true)||samePath(real,outputReal))throw new Error('Origem não permitida.');
      const before=await fs.promises.stat(real);
      if(typeof item!=='string'&&(before.size!==item.size||before.mtimeMs!==item.mtimeMs))throw new Error('O arquivo mudou após a unificação.');
      const name=typeof item!=='string'&&item.archiveName?item.archiveName:path.basename(real);
      if(path.basename(name)!==name||/[\\/]/.test(name)||! /\.pdf$/i.test(name))throw new Error('Nome de destino inválido.');
      target=path.join(realDest,name);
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
async function mapLimited(items,limit,fn){
  const results=new Array(items.length);let next=0;
  await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{
    while(next<items.length){const index=next++;results[index]=await fn(items[index],index);}
  }));
  return results;
}
async function listIncomingFiles(root){
  const entries=await fs.promises.readdir(root,{withFileTypes:true});
  const files=entries.filter(e=>e.isFile()&&!e.isSymbolicLink()&&isWatchName(e.name)).map(e=>path.join(root,e.name));
  const {incomingDayDirectories}=require('./daily-folder-batches');
  for(const dir of await incomingDayDirectories(root)){
    const items=await fs.promises.readdir(dir,{withFileTypes:true});
    for(const e of items)if(e.isFile()&&!e.isSymbolicLink()&&isWatchName(e.name))files.push(path.join(dir,e.name));
  }
  return files.sort();
}
function createDailyWatcher({root=DAILY_ROOT,getRoot,inspect,verifyExisting,onOffer,onStatus=()=>{},processed=()=>[],now=()=>new Date(),
  quietMs=12000,intervalMs=5000,pairGraceMs=25000,manualDelayMs=1200,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
  const cache=new Map(),dismissed=new Set();let timer=null,inFlight=null,enabled=true,lastStatus={state:'starting'},pending=false,retryAfter=0;
  function status(value){lastStatus={...value,enabled,checkedAt:now().toISOString()};onStatus(lastStatus);return lastStatus;}
  const signature=stat=>stat.size+':'+stat.mtimeMs;
  async function readEntries(){return listIncomingFiles(root);}
  async function runScan(manual){
    if(!enabled&&!manual)return lastStatus;
    if(getRoot){
      const resolved=await Promise.resolve().then(getRoot).catch(()=> '');
      if(!resolved){cache.clear();dismissed.clear();return status({state:'unavailable',root:'',count:0,message:'Pasta financeira indisponível. Verifique a conexão ou selecione a pasta em Financeiro.'});}
      if(!root||!samePath(root,resolved)){root=resolved;cache.clear();dismissed.clear();}
    }
    if(manual||['starting','unavailable'].includes(lastStatus.state))status({state:'checking',root,message:'Verificando PDFs na pasta…'});
    let files;
    try{files=await readEntries();}
    catch(error){return status({state:'unavailable',root,message:'Pasta indisponível. Verifique a unidade de rede e a conexão.'});}
    if(!files.length){cache.clear();dismissed.clear();return status({state:'watching',root,count:0,recognized:0,pairs:0,waiting:0,errors:0,ignored:0,message:'Aguardando novos extratos na pasta.'});}
    if(files.length>250)return status({state:'waiting',root,count:files.length,message:'Mais de 250 PDFs. Separe os lotes para conferência.'});
    const stats=await mapLimited(files,8,async file=>{
      try{const stat=await fs.promises.stat(file);return stat.isFile()?stat:null;}catch{return null;}
    });
    if(manual&&files.length){
      await wait(manualDelayMs);
      let after;try{after=await readEntries();}catch{return status({state:'unavailable',root,message:'Não foi possível reler a pasta.'});}
      if(files.length!==after.length||files.some((f,i)=>f!==after[i])){
        return status({state:'waiting',root,count:after.length,message:'A pasta mudou durante a verificação. Uma nova leitura será feita automaticamente.'});
      }
    }
    const time=now().getTime(),seen=new Set(),ready=[];let waiting=0,errors=0,ignored=0;
    for(let i=0;i<files.length;i++){
      const file=files[i],key=path.resolve(file).toLowerCase(),stat=stats[i];seen.add(key);
      if(!stat){errors++;continue;}
      if(manual){
        let after;try{after=await fs.promises.stat(file);}catch{errors++;continue;}
        if(signature(stat)!==signature(after)){waiting++;cache.delete(key);continue;}
      }
      let saved=cache.get(key);
      if(!saved||saved.signature!==signature(stat)){saved={signature:signature(stat),since:time,info:undefined};cache.set(key,saved);}
      if(manual)saved.info=undefined;
      if(!manual&&time-saved.since<quietMs){waiting++;continue;}
      ready.push({file,key,stat,saved});
    }
    for(const key of cache.keys())if(!seen.has(key))cache.delete(key);
    const inspected=await mapLimited(ready,3,async entry=>{
      const {file,stat,saved}=entry;
      try{
        if(saved.info===undefined){
          saved.info=await inspect(file,{full:!samePath(path.dirname(file),root)||isDateNamedPdf(path.basename(file))});
        }
        const after=await fs.promises.stat(file);
        if(signature(stat)!==signature(after)){cache.delete(entry.key);return {waiting:true};}
        const info=saved.info||{kind:'desconhecido'};
        // A date-shaped name is often a previously unified PDF. Admit only a positively identified original.
        if(info.kind==='ignorar'||(isDateNamedPdf(path.basename(file))&&
          !(info.accountKey&&['corrente','aplicação'].includes(info.kind))))return {ignored:true};
        return {record:{...info,file,size:stat.size,mtimeMs:stat.mtimeMs,
          ...((!samePath(path.dirname(file),root)||isDateNamedPdf(path.basename(file)))?{identifiedOriginal:true}:{})}};
      }catch(error){
        if(['InvalidPDFException','PasswordException'].includes(error.name))return {ignored:true};
        return {error:true};
      }
    });
    const candidates=[];
    for(const item of inspected){
      if(item.record)candidates.push(item.record);
      else if(item.waiting)waiting++;
      else if(item.ignored)ignored++;
      else if(item.error)errors++;
    }
     {
      let latest;try{latest=await readEntries();}catch{return status({state:'unavailable',root,message:'Não foi possível reler a pasta.'});}
      if(files.length!==latest.length||files.some((f,i)=>f!==latest[i]))
        return status({state:'waiting',root,count:latest.length,message:'Novos arquivos chegaram. Aguardando a próxima verificação.'});
    }
    const folderMode=candidates.some(f=>!samePath(path.dirname(f.file),root))||
      new Set(candidates.filter(f=>f.kind==='corrente'&&validDate(f.date)).map(f=>f.date)).size>1;
    let folderResult=null,batch=null,blockedExisting=[];
    if(folderMode){
      folderResult=require('./daily-folder-batches').buildFolderBatches(candidates);
      const done=new Set(processed());
      for(const candidate of folderResult.plans){
        if(done.has(candidate.fingerprint)||dismissed.has(candidate.fingerprint))continue;
        const [,month,day]=candidate.date.split('-');
        const output=path.join(root,monthName(+month),day+'.'+month+'.pdf');
        let stat;try{stat=await fs.promises.stat(output);}catch(error){if(error.code!=='ENOENT'){blockedExisting.push(candidate.date);continue;}}
        if(stat){
          if(!stat.isFile()||!verifyExisting||!await verifyExisting(output,candidate.files).catch(()=>false)){
            blockedExisting.push(candidate.date);continue;
          }
          candidate.archiveOnly=true;candidate.outputSnapshot={size:stat.size,mtimeMs:stat.mtimeMs};
        }
        batch=candidate;break;
      }
    }else batch=buildBatch(candidates,{allowCurrentOnly:true});
    const counts={count:files.length,recognized:candidates.filter(f=>f.accountKey&&['corrente','aplicação'].includes(f.kind)).length,
      waiting,errors,ignored,pairs:batch?.pairs||0,currentOnly:batch?.currentOnly||0};
    const diagnostics={
      folders:[...new Set([root,...files.map(file=>path.dirname(file))])],
      groups:(folderResult?.groups||[]).map(g=>({date:g.date,state:g.state,issues:g.issues.slice(0,20),files:g.documents.length})),
      unreadable:errors,ignored,waiting
    };
    const lastChange=Math.max(0,...[...cache.values()].map(item=>item.since));
    if(waiting||(errors&&(!batch||(!manual&&time-lastChange<pairGraceMs)))){
      return status({state:'waiting',root,...counts,diagnostics,message:`${files.length} PDF(s) encontrado(s) · ${waiting} em estabilização · ${errors} com falha de leitura. Nova tentativa automática.`});
    }
    if(batch)batch.unreadableCount=errors;
    if(!manual&&batch&&(batch.currentOnly||batch.extras.some(item=>item.reason==='Extrato sem par ou excedente'))&&time-lastChange<pairGraceMs)
      return status({state:'waiting',root,...counts,diagnostics,message:'Pares incompletos. Aguardando possíveis extratos complementares antes de oferecer a unificação.'});
    const completed=new Set(processed());
    let offer=batch&&!completed.has(batch.fingerprint)&&!dismissed.has(batch.fingerprint);
    if(offer){
      const current=await mapLimited([...batch.snapshots,...(batch.extras||[])],8,async item=>{
        try{const stat=await fs.promises.stat(item.file);return stat.isFile()&&signature(stat)===item.size+':'+item.mtimeMs;}catch{return false;}
      });
      if(current.some(ok=>!ok)){cache.clear();return status({state:'waiting',root,count:files.length,message:'Os PDFs mudaram durante a verificação. Uma nova leitura será feita.'});}
      batch.root=root;
      if(folderMode)batch.discovery=files.map((file,i)=>({file,size:stats[i]?.size,mtimeMs:stats[i]?.mtimeMs}));
    }
    const message=folderMode&&!batch?'Lotes pendentes: '+(folderResult.pending.map(p=>p.date+' · '+p.issues.length+' pendência(s)').concat(blockedExisting.map(d=>d+' · unificado precisa de conferência')).join('; ')||'Nenhum novo par disponível.') : files.length>250?'Mais de 250 PDFs na pasta. Confira o lote antes de unificar.':offer?`${batch.pairs} par(es) identificado(s)`+(errors?` · ${errors} arquivo(s) inacessível(is) mantido(s) na pasta.`:''):
      files.length?`${files.length} PDF(s) encontrado(s) · ${counts.recognized} extrato(s) reconhecido(s) · ${ignored} ignorado(s) · ${batch?.pairs||0} par(es) disponível(is).`:'Aguardando novos extratos na pasta.';
    status({state:offer?'ready':files.length&&!batch?'waiting':'watching',root,...counts,diagnostics,message});
    if(offer&&(enabled||manual)){
      if(!manual&&time<retryAfter)return lastStatus;
      pending=true;
      try{
        const outcome=await onOffer(batch);
        if(outcome==='invalidated'||outcome===false){
          retryAfter=now().getTime()+15000;
          status({state:'waiting',root,...counts,diagnostics,message:'Lote detectado, mas o aviso não pôde ser aberto ou validado. Nova tentativa automática em instantes.'});
        }else{dismissed.add(batch.fingerprint);retryAfter=0;}
      }catch(error){
        retryAfter=now().getTime()+15000;
        status({state:'waiting',root,...counts,diagnostics,message:'Falha ao abrir o aviso do lote: '+(error?.message||'erro desconhecido')+'. Nova tentativa automática em instantes.'});
      }finally{pending=false;}
    }
    return lastStatus;
  }
  function scan({manual=false}={}){
    if(inFlight){
      if(!manual||pending)return Promise.resolve(lastStatus);
      return inFlight.then(()=>scan({manual:true}));
    }
    const work=runScan(manual).catch(error=>status({state:'unavailable',root,
      message:'Falha no monitor de extratos: '+(error?.message||'erro desconhecido')+'. Nova tentativa automática em instantes.'}));
    inFlight=work;
    return work.finally(()=>{if(inFlight===work)inFlight=null;});
  }
  return {scan,getStatus:()=>lastStatus,setEnabled:value=>{enabled=Boolean(value);if(!enabled)status({state:'disabled',root});else void scan().catch(()=>{});},
    start(){if(timer)return;timer=setInterval(()=>void scan().catch(()=>{}),intervalMs);timer.unref?.();void scan().catch(()=>{});},
    stop(){if(timer)clearInterval(timer);timer=null;},
    retry(){dismissed.clear();return scan({manual:true});}};
}
module.exports={DAILY_ROOT,monthName,localDate,validDate,dayFolder,isLooseName,isDateNamedPdf,isWatchName,fingerprint,buildBatch,samePath,inside,isIncomingSource,archiveRootForOutput,archiveSources,listIncomingFiles,createDailyWatcher};
