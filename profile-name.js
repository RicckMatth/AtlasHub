const path=require('path');

const KNOWN_PROFILE_NAMES=new Map([['ericksilva','Erick Silva']]);

function normalizeAccountName(value){
  return String(value||'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/^\d+[\s._-]*/, '').replace(/[^a-z\d]/gi,'').toLocaleLowerCase('pt-BR');
}

function profileDirectoryName(home){
  const value=String(home||'').trim();
  if(!value)return '';
  return /[\\/]/.test(value)?path.win32.basename(value):path.basename(value);
}

function humanizeAccountName(value){
  const cleaned=String(value||'').trim().replace(/^\d+[\s._-]*/, '').replace(/[._-]+/g,' ').replace(/\s+/g,' ');
  if(!cleaned)return 'Usuário';
  const particles=new Set(['da','das','de','do','dos','e']);
  return cleaned.toLocaleLowerCase('pt-BR').split(' ').map((part,index)=>{
    if(index>0&&particles.has(part))return part;
    return part?part[0].toLocaleUpperCase('pt-BR')+part.slice(1):part;
  }).join(' ');
}

function resolveProfileName({home='',username='',fullName=''}={}){
  const candidates=[fullName,username,profileDirectoryName(home)].map(value=>String(value||'').trim()).filter(Boolean);
  const alias=candidates.map(normalizeAccountName).map(key=>KNOWN_PROFILE_NAMES.get(key)).find(Boolean);
  const displayName=alias||humanizeAccountName(candidates[0]||'Usuário');
  const words=displayName.trim().split(/\s+/).filter(Boolean);
  const firstName=words[0]||'Usuário',surname=words.slice(1).join(' ');
  const initials=(words.length>1?words[0][0]+words[words.length-1][0]:displayName.slice(0,2)).toLocaleUpperCase('pt-BR');
  return {name:displayName,displayName,firstName,surname,initials};
}

module.exports={resolveProfileName,normalizeAccountName,humanizeAccountName};
