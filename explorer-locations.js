const path=require('path');
const QUICK=[
  ['desktop','Área de Trabalho'],['downloads','Downloads'],['documents','Documentos'],
  ['pictures','Imagens'],['music','Músicas'],['videos','Vídeos']
];
function buildExplorerLocations({quickFolders={},systemDrive='',drives=[],networkLocations=[],financialRoot='',platform=process.platform}={}){
  const p=platform==='win32'?path.win32:path.posix;
  const normalize=value=>p.normalize(value).replace(/[\\/]+$/,'').toLowerCase()||p.sep;
  const mappings=drives.filter(d=>d&&/^[a-z]:[\\/]?$/i.test(d.root||'')&&/^\\\\[^\\]/.test(d.target||''));
  function identity(value){
    let n=normalize(value);
    if(platform==='win32'){
      const mapping=mappings.find(d=>n===normalize(d.root)||n.startsWith(normalize(d.root)+'\\'));
      if(mapping)n=normalize(mapping.target)+n.slice(normalize(mapping.root).length);
    }
    return n;
  }
  const seen=new Map(),result=[];
  function add(value,label,group,detail='',allowNamedAlias=false){
    if(typeof value!=='string'||!value||!p.isAbsolute(value)||!label)return;
    const key=identity(value),previous=seen.get(key)||[];
    if(previous.length&&!(allowNamedAlias&&previous.every(x=>x.group==='network'&&x.label!==label)))return;
    const location={path:p.normalize(value),label,group};
    if(detail)location.detail=detail;
    previous.push(location);seen.set(key,previous);result.push(location);
  }
  for(const [id,label] of QUICK)add(quickFolders[id],label,'quick');
  if(systemDrive)add(systemDrive,platform==='win32'?'Disco local ('+systemDrive.slice(0,2)+')':'Sistema','main');
  if(financialRoot)add(financialRoot,'Financeiro 2026','main');
  // Explorer network shortcuts carry their own display names, even when they share a server.
  for(const entry of networkLocations){
    if(!entry||typeof entry.path!=='string'||typeof entry.label!=='string')continue;
    const target=entry.path,label=entry.label.trim();
    if(!/^\\\\[^\\]/.test(target)&&!mappings.some(d=>normalize(target)===normalize(d.root)||normalize(target).startsWith(normalize(d.root)+'\\')))continue;
    add(target,label,'network',target,true);
  }
  // Shell drive names take precedence over filesystem volume labels.
  for(const d of mappings){
    const raw=String(d.label||'').trim();
    const label=raw||'Rede ('+d.root.slice(0,2)+')';
    add(d.root,label,'network',d.target);
  }
  return result;
}
module.exports={QUICK,buildExplorerLocations};
