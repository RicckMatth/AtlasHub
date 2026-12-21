const fs=require('fs'),path=require('path');
const {validDate,fingerprint}=require('./daily-bank-watcher');
const {DEFAULT_ACCOUNT_SHEETS,worksheetAccountKey}=require('./account-order');
const accountOrder=new Map(DEFAULT_ACCOUNT_SHEETS.map((name,index)=>[worksheetAccountKey(name),index]));

// Folder labels are discovery hints only. The statement period determines the day.
function dayDirectoryName(name){
  const m=String(name).match(/^(\d{2})\.(\d{2})(?:\.(\d{4}))?$/);
  if(!m)return false;
  return validDate((m[3]||'2026')+'-'+m[2]+'-'+m[1]);
}
async function incomingDayDirectories(root){
  const bases=[root];
  // Some teams put the dated folders directly under Financeiro 2026.
  if(path.basename(root).toUpperCase()==='04 - EXTRATOS - DIÁRIOS')bases.push(path.dirname(root));
  const dirs=[];
  for(const base of bases){
    const entries=await fs.promises.readdir(base,{withFileTypes:true}).catch(()=>[]);
    for(const e of entries)if(e.isDirectory()&&!e.isSymbolicLink()&&dayDirectoryName(e.name))dirs.push(path.join(base,e.name));
  }
  return dirs;
}
function buildFolderBatches(files){
  const current=files.filter(f=>f.kind==='corrente'&&f.accountKey&&validDate(f.date));
  const investments=files.filter(f=>f.kind==='aplicação'&&f.accountKey);
  const dates=[...new Set(current.map(f=>f.date))].sort().reverse();
  const account=f=>JSON.stringify([f.accountKey,f.agencyKey||'']);
  const currentByDate=new Map();
  for(const f of current){
    const map=currentByDate.get(f.date)||new Map(),key=account(f);
    const list=map.get(key)||[];list.push(f);map.set(key,list);currentByDate.set(f.date,map);
  }
  const investByAccount=new Map();
  for(const f of investments){const key=account(f),list=investByAccount.get(key)||[];list.push(f);investByAccount.set(key,list);}
  const latestByAccount=new Map();
  for(const date of dates)for(const key of currentByDate.get(date).keys())if(!latestByAccount.has(key))latestByAccount.set(key,date);
  const plans=[],pending=[],groups=[],assigned=new Set();
  const describe=(f,inferred=false)=>({account:f.accountKey||'',kind:f.kind,
    folder:path.dirname(f.file),name:path.basename(f.file),inferred});
  for(const date of dates){
    const selected=[],inferred=[],issues=[],review=[];
    const documents=[...currentByDate.get(date).values()].flat().map(f=>{assigned.add(f);return describe(f);});
    for(const [key,cs] of currentByDate.get(date)){
      const accountKey=cs[0].accountKey;
      if(!accountOrder.has(accountKey)){issues.push(accountKey+': conta fora da ordem padrão');continue;}
      if(cs.length!==1){issues.push(accountKey+': correntes duplicadas');continue;}
      const all=investByAccount.get(key)||[];
      const dated=all.filter(f=>f.date===date);
      const undated=all.filter(f=>!f.date);
      let inv=dated.length===1?dated[0]:null;
      if(dated.length>1){issues.push(accountKey+': investimentos duplicados');continue;}
      if(!inv&&date===dates[0]&&latestByAccount.get(key)===date&&undated.length===1&&(!undated[0].referenceMonth||undated[0].referenceMonth===date.slice(0,7))){
        inv=undated[0];inferred.push(accountKey);
      }
      if(!inv&&undated.length>1&&date===dates[0]&&latestByAccount.get(key)===date){
        issues.push(accountKey+': investimentos ambíguos');continue;
      }
      selected.push({current:cs[0],investment:inv});
      if(inv){assigned.add(inv);documents.push(describe(inv,!inv.date));}
      const sourceFolder=f=>path.basename(path.dirname(f.file));
      review.push({account:accountKey,currentFolder:sourceFolder(cs[0]),investmentFolder:inv?sourceFolder(inv):'',inferred:Boolean(inv&&!inv.date)});
    }
    groups.push({date,state:issues.length?'pending':'ready',issues,documents});
    if(issues.length){pending.push({date,issues});continue;}
    if(!selected.length)continue;
    // The merger uses the same default account order, with current before investment.
    selected.sort((a,b)=>accountOrder.get(a.current.accountKey)-accountOrder.get(b.current.accountKey));
    const pairs=selected.filter(x=>x.investment).length,currentOnly=selected.length-pairs;
    const ordered=selected.flatMap(x=>x.investment?[x.current,x.investment]:[x.current]);
    review.sort((a,b)=>accountOrder.get(a.account)-accountOrder.get(b.account));
    const duplicates=new Set([...currentByDate.get(date).values()].map(v=>v[0].accountKey).filter((k,i,a)=>a.indexOf(k)!==i));
    const display=k=>k.length>1?k.slice(0,-1)+'-'+k.slice(-1):k;
    const snapshot=f=>({file:f.file,size:f.size,mtimeMs:f.mtimeMs,identifiedOriginal:true,
      archiveName:display(f.accountKey)+(duplicates.has(f.accountKey)?' - agência '+f.agencyKey:'')+' - '+(f.kind==='corrente'?'conta corrente':'conta investimento')+'.pdf'});
    plans.push({date,files:ordered.map(f=>f.file),snapshots:ordered.map(snapshot),extras:[],
      inferred,review,pairs,currentOnly,fingerprint:fingerprint(ordered),folderMode:true,
      pendingDates:dates.filter(d=>d!==date)});
  }
  const unassigned=files.filter(f=>['corrente','aplicação'].includes(f.kind)&&!assigned.has(f)).map(f=>describe(f));
  if(unassigned.length)groups.push({date:'',state:'unassigned',issues:[],documents:unassigned});
  for(const plan of plans)plan.groups=groups;
  return {plans,pending,groups};
}
module.exports={dayDirectoryName,incomingDayDirectories,buildFolderBatches};
