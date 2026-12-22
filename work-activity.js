const fs=require('fs'),path=require('path'),crypto=require('crypto');
const MONTHS=['JANEIRO','FEVEREIRO','MARÇO','ABRIL','MAIO','JUNHO','JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'];
const monthFolder=n=>String(n).padStart(2,'0')+' - '+MONTHS[n-1];
const supported=name=>/\.(pdf|xls|xlsx|xlsm|xlsb)$/i.test(name)&&!name.startsWith('~$')&&!name.startsWith('.');
function localDay(date=new Date()){
  const d=new Date(date);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
function scopesFor(root){
  if(!root)return [];
  const arrec=path.join(root,'01 - ARRECADAÇÃO'),daily=path.join(root,'04 - EXTRATOS - DIÁRIOS');
  return [{folder:root,area:'Financeiro',kind:'book'},{folder:arrec,area:'Arrecadação',kind:'book'},
    {folder:daily,area:'Extratos diários',kind:'pdf'},
    ...MONTHS.flatMap((_,i)=>[
      {folder:path.join(arrec,'Resumo diário de arrecadação',monthFolder(i+1)),area:'Arrecadação',kind:'pdf',month:i+1},
      {folder:path.join(daily,monthFolder(i+1)),area:'Extratos diários',kind:'pdf',month:i+1}
    ])];
}
function accepts(scope,name){
  return supported(name)&&(scope.kind==='pdf'?/\.pdf$/i.test(name):/\.(xls|xlsx|xlsm|xlsb)$/i.test(name));
}
const eventId=(file,type,stamp)=>crypto.createHash('sha256').update(JSON.stringify([file,type,stamp])).digest('hex').slice(0,24);
function mergeScope(previous,files,now){
  const events=[];
  if(previous){
    for(const [file,entry] of Object.entries(files)){
      const old=previous[file];
      const type=!old?'new':old.modified!==entry.modified||old.size!==entry.size?'modified':'';
      if(type)events.push({id:eventId(file,type,entry.modified+':'+entry.size),type,file:entry,at:now});
    }
  }
  return events;
}
async function withTimeout(promise,ms=7000){
  let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Tempo de acesso excedido.')),ms);})]);}
  finally{clearTimeout(timer);}
}
async function readScope(scope){
  let entries;
  try{entries=await withTimeout(fs.promises.readdir(scope.folder,{withFileTypes:true}));}
  catch(e){if(e.code==='ENOENT')return {};throw e;}
  const names=entries.filter(e=>e.isFile()&&accepts(scope,e.name)).map(e=>e.name);
  if(names.length>3000)throw new Error('Pasta excede o limite de monitoramento.');
  const result={};let cursor=0;
  async function worker(){
    while(cursor<names.length){
      const name=names[cursor++],file=path.join(scope.folder,name);
      const stat=await withTimeout(fs.promises.stat(file));
      if(stat.isFile())result[file]={path:file,name,area:scope.area,kind:scope.kind,month:scope.month||null,modified:stat.mtimeMs,size:stat.size};
    }
  }
  await Promise.all(Array.from({length:Math.min(8,names.length)},worker));return result;
}
function createWorkActivity({storeFile,getRoot,read=readScope,clock=()=>new Date()}){
  let state={version:1,scopes:{},events:[],usage:{},reconciliation:{},lastScan:null,available:false},inFlight=null;
  try{const saved=JSON.parse(fs.readFileSync(storeFile,'utf8'));if(saved.version===1)state={...state,...saved};}catch{}
  function persist(){
    fs.mkdirSync(path.dirname(storeFile),{recursive:true});
    const temp=storeFile+'.tmp';fs.writeFileSync(temp,JSON.stringify(state),'utf8');fs.renameSync(temp,storeFile);
  }
  function allFiles(){return Object.values(state.scopes).flatMap(s=>Object.values(s));}
  function snapshot(){
    const today=localDay(clock()),files=allFiles(),usage=Object.values(state.usage).sort((a,b)=>b.count-a.count||b.lastOpened.localeCompare(a.lastOpened));
    return {available:state.available,lastScan:state.lastScan,partial:!!state.partial,
      arrecFingerprint:fingerprint('Arrecadação','pdf'),arrecBooksFingerprint:fingerprint('Arrecadação','book'),
      todayModified:files.filter(f=>localDay(f.modified)===today).sort((a,b)=>b.modified-a.modified).slice(0,40),
      events:state.events.slice(0,100),usage:usage.slice(0,20),reconciliation:state.reconciliation};
  }
  async function scan(){
    if(inFlight)return inFlight;
    inFlight=(async()=>{
      const root=await getRoot();const now=clock().toISOString();
      if(!root){state.available=false;state.partial=true;state.lastScan=now;return snapshot();}
      const resolvedRoot=path.resolve(root);
      if(state.root&&state.root!==resolvedRoot){state.scopes={};state.reconciliation={};state.events=[];}
      state.root=resolvedRoot;
      const scopes=scopesFor(root),found=[],failures=[];
      // Network reads are bounded so opening the hub remains responsive.
      for(let i=0;i<scopes.length;i+=4){
        await Promise.all(scopes.slice(i,i+4).map(async scope=>{
          try{found.push([scope.folder,await read(scope)]);}catch{failures.push(scope.folder);}
        }));
      }
      const nextScopes={};
      for(const [folder,files] of found){
        const previous=state.scopes[folder];
        state.events.unshift(...mergeScope(previous,files,now));
        nextScopes[folder]=files;
      }
      // An inaccessible folder retains its last known snapshot until it can be read.
      for(const folder of failures)if(state.scopes[folder])nextScopes[folder]=state.scopes[folder];
      state.scopes=nextScopes;state.available=found.length>0;state.partial=failures.length>0;
      state.lastScan=now;
      const unique=new Map();for(const e of state.events)if(!unique.has(e.id))unique.set(e.id,e);
      state.events=[...unique.values()].sort((a,b)=>b.at.localeCompare(a.at)).slice(0,300);
      persist();return snapshot();
    })();
    try{return await inFlight;}finally{inFlight=null;}
  }
  function recordOpen(file,meta={}){
    const key=path.resolve(file),old=state.usage[key],now=clock().toISOString();
    const known=allFiles().find(f=>path.resolve(f.path)===key);
    state.usage[key]={...(known||{path:key,name:path.basename(key),area:meta.area||'Atlas',kind:/\.pdf$/i.test(key)?'pdf':'book'}),count:(old?.count||0)+1,lastOpened:now};
    const entries=Object.entries(state.usage).sort((a,b)=>b[1].lastOpened.localeCompare(a[1].lastOpened)).slice(0,200);
    state.usage=Object.fromEntries(entries);persist();return snapshot();
  }
  function resolveIndexed(file){
    if(typeof file!=='string')throw new Error('Arquivo inválido.');
    const key=path.resolve(file),known=allFiles().find(f=>path.resolve(f.path)===key)||state.usage[key];
    if(!known||!/\.(pdf|xls|xlsx|xlsm|xlsb|doc|docx|csv|txt|ppt|pptx)$/i.test(known.name))throw new Error('Arquivo fora do histórico do Atlas.');
    return known.path;
  }
  function acknowledge(id){
    for(const event of state.events)if(!id||event.id===id)event.read=true;
    persist();return snapshot();
  }
  function fingerprint(area,kind){
    return crypto.createHash('sha256').update(JSON.stringify(allFiles().filter(f=>f.area===area&&(!kind||f.kind===kind))
      .map(f=>[f.path,f.modified,f.size]).sort((a,b)=>a[0].localeCompare(b[0])))).digest('hex');
  }
  function setReconciliation(month,pdfs){
    if(!Number.isInteger(month)||month<1||month>12)return;
    state.reconciliation[String(month)]={checkedAt:clock().toISOString(),pdfs:pdfs.map(p=>({name:p.name,date:p.date,state:p.cardState||'no-book'}))};
    persist();
  }
  function clearReconciliation(month){
    if(!state.reconciliation[String(month)])return;
    delete state.reconciliation[String(month)];persist();
  }
  return {scan,snapshot,recordOpen,resolveIndexed,acknowledge,setReconciliation,clearReconciliation,fingerprint};
}
module.exports={localDay,scopesFor,accepts,mergeScope,readScope,createWorkActivity};
