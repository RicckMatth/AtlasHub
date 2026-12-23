const path=require('path');
const QUICK=[
  ['desktop','Área de Trabalho'],['downloads','Downloads'],['documents','Documentos'],
  ['pictures','Imagens'],['music','Músicas'],['videos','Vídeos']
];
function buildExplorerLocations({quickFolders={},systemDrive='',drives=[],financialRoot='',platform=process.platform}={}){
  const p=platform==='win32'?path.win32:path.posix;
  const normalize=value=>p.normalize(value).replace(/[\\/]+$/,'').toLowerCase()||p.sep;
  const mappings=drives.filter(d=>d&&/^[a-z]:[\\/]?$/i.test(d.root||'')&&/^\\\\[^\\]/.test(d.target||''))
    .sort((a,b)=>b.root.length-a.root.length);
  function identity(value){
    let n=normalize(value);
    if(platform==='win32'){
      const mapping=mappings.find(d=>n===normalize(d.root)||n.startsWith(normalize(d.root)+'\\'));
      if(mapping)n=normalize(mapping.target)+n.slice(normalize(mapping.root).length);
    }
    return n;
  }
  const seen=new Set(),result=[];
  function add(value,label,group){
    if(typeof value!=='string'||!value||!p.isAbsolute(value))return;
    const key=identity(value);if(seen.has(key))return;
    seen.add(key);result.push({path:p.normalize(value),label,group});
  }
  for(const [id,label] of QUICK)add(quickFolders[id],label,'quick');
  if(systemDrive)add(systemDrive,platform==='win32'?'Disco local ('+systemDrive.slice(0,2)+')':'Sistema','main');
  if(financialRoot)add(financialRoot,'Financeiro 2026','main');
  // Only mapped network drives are shown. Their UNC aliases share the same identity.
  for(const d of mappings){
    const raw=String(d.label||'').trim();
    const label=(/^(?:local(?: disk)?|disco(?: local)?)(?:\s*\(?[a-z]:?\)?)?$/i.test(raw)?'':raw)||p.basename(d.target.replace(/[\\/]+$/,''))||'Rede ('+d.root.slice(0,2)+')';
    add(d.root,label,'network');
  }
  return result;
}
module.exports={QUICK,buildExplorerLocations};
