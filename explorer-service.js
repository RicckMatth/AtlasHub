const fs=require('fs'),path=require('path'),zlib=require('zlib');

function validName(input){
  const name=String(input||'').trim();
  if(!name||name.length>200||/[<>:"/\\|?*\x00-\x1f]/.test(name)||/[. ]$/.test(name)||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)||name==='.'||name==='..')
    throw new Error('Informe um nome válido para o Windows.');
  return name;
}
function fileKind(name,isDirectory=false){
  if(isDirectory)return 'folder';
  const ext=path.extname(name).toLowerCase();
  if(ext==='.pdf')return 'pdf';
  if(['.xls','.xlsx','.xlsm','.xlsb','.ods','.csv','.tsv'].includes(ext))return 'sheet';
  if(['.png','.jpg','.jpeg','.gif','.webp','.bmp'].includes(ext))return 'image';
  if(ext==='.docx')return 'word';
  if(['.txt','.md','.log','.json','.xml','.js','.css','.html','.ps1','.py'].includes(ext))return 'text';
  return 'other';
}
// Read only the document XML from a DOCX archive, with a strict output limit.
function wordText(buffer){
  let end=-1;
  for(let i=buffer.length-22;i>=Math.max(0,buffer.length-65557);i--){
    if(buffer.readUInt32LE(i)===0x06054b50){end=i;break;}
  }
  if(end<0)throw new Error('Documento Word inválido ou protegido.');
  let cursor=buffer.readUInt32LE(end+16),count=buffer.readUInt16LE(end+10);
  for(let n=0;n<count;n++){
    if(cursor+46>buffer.length||buffer.readUInt32LE(cursor)!==0x02014b50)break;
    const flags=buffer.readUInt16LE(cursor+8),method=buffer.readUInt16LE(cursor+10),size=buffer.readUInt32LE(cursor+20),
      nameSize=buffer.readUInt16LE(cursor+28),extra=buffer.readUInt16LE(cursor+30),comment=buffer.readUInt16LE(cursor+32),offset=buffer.readUInt32LE(cursor+42);
    if(cursor+46+nameSize>buffer.length)break;
    const name=buffer.toString('utf8',cursor+46,cursor+46+nameSize);
    if(name==='word/document.xml'){
      if(flags&1||offset+30>buffer.length||buffer.readUInt32LE(offset)!==0x04034b50)break;
      const start=offset+30+buffer.readUInt16LE(offset+26)+buffer.readUInt16LE(offset+28);
      if(start+size>buffer.length)break;
      const compressed=buffer.subarray(start,start+size);
      const xml=(method===0?compressed:method===8?zlib.inflateRawSync(compressed,{maxOutputLength:2*1024*1024}):null);
      if(!xml||xml.length>2*1024*1024)break;
      const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
      return xml.toString('utf8').replace(/<w:tab\b[^>]*\/?\s*>/g,'\t').replace(/<w:br\b[^>]*\/?\s*>/g,'\n')
        .replace(/<\/w:p>/g,'\n').replace(/<[^>]+>/g,'').replace(/&(amp|lt|gt|quot|apos);/g,(_,k)=>entities[k])
        .replace(/&#(\d+);/g,(_,n)=>Number(n)<=0x10ffff?String.fromCodePoint(Number(n)):'�').slice(0,65536);
    }
    cursor+=46+nameSize+extra+comment;
  }
  throw new Error('Não foi possível ler o texto deste documento Word.');
}
function reminderDate(value,now=Date.now()){
  const date=new Date(value);
  if(!value||!Number.isFinite(date.getTime())||date.getTime()<=now)throw new Error('Escolha uma data e horário futuros.');
  return date.toISOString();
}
function createExplorerService({authorize,readWorkbook}){
  async function statAuthorized(target){
    if(typeof target!=='string'||!target||!authorize(target))throw new Error('Este local não está autorizado ou está indisponível.');
    const file=path.resolve(target),stat=await fs.promises.stat(file);return {file,stat};
  }
  async function directory(target){
    const {file,stat}=await statAuthorized(target);
    if(!stat.isDirectory())throw new Error('Selecione uma pasta.');
    const entries=await fs.promises.readdir(file,{withFileTypes:true});
    if(entries.length>10000)throw new Error('Esta pasta contém mais de 10.000 itens. Abra uma subpasta.');
    const visible=entries.filter(e=>!e.name.startsWith('.')&&!e.name.startsWith('~$')&&e.name.toLowerCase()!=='$recycle.bin');
    const result=[];let cursor=0;
    async function worker(){
      while(cursor<visible.length){
        const entry=visible[cursor++],full=path.join(file,entry.name);
        try{
          // Avoid following links outside the authorized location.
          if(entry.isSymbolicLink()&&!authorize(full))continue;
          const s=await fs.promises.stat(full);
          if(!s.isDirectory()&&!s.isFile())continue;
          result.push({name:entry.name,path:full,isDirectory:s.isDirectory(),kind:fileKind(entry.name,s.isDirectory()),size:s.size,modified:s.mtimeMs});
        }catch{/* An item may disappear while the directory is being read. */}
      }
    }
    await Promise.all(Array.from({length:Math.min(8,visible.length)},worker));
    return result.sort((a,b)=>Number(b.isDirectory)-Number(a.isDirectory)||a.name.localeCompare(b.name,'pt-BR',{numeric:true,sensitivity:'base'}));
  }
  async function createFolder(parent,name){
    const {file,stat}=await statAuthorized(parent);
    if(!stat.isDirectory())throw new Error('Selecione uma pasta de destino.');
    const destination=path.join(file,validName(name));
    await fs.promises.mkdir(destination);return destination;
  }
  async function search(target,query,signal){
    const {file,stat}=await statAuthorized(target);
    if(!stat.isDirectory())throw new Error('Selecione uma pasta.');
    const term=String(query||'').trim().toLocaleLowerCase('pt-BR');
    if(!term)throw new Error('Informe um nome para pesquisar.');
    const queue=[{dir:file,depth:0}],matches=[];let visited=0,truncated=false;
    const deadline=Date.now()+12000;
    while(queue.length){
      if(signal?.aborted)throw new Error('Pesquisa cancelada.');
      if(visited>=20000||Date.now()>deadline||matches.length>=200){truncated=true;break;}
      const {dir,depth}=queue.shift();let entries;
      try{entries=await fs.promises.readdir(dir,{withFileTypes:true});}catch{continue;}
      for(const entry of entries){
        if(entry.name.startsWith('.')||entry.name.startsWith('~$')||entry.isSymbolicLink())continue;
        if(++visited>20000){truncated=true;break;}
        const full=path.join(dir,entry.name),isDirectory=entry.isDirectory();
        if(entry.name.toLocaleLowerCase('pt-BR').includes(term))matches.push({name:entry.name,path:full,isDirectory,kind:fileKind(entry.name,isDirectory)});
        if(isDirectory&&depth<12)queue.push({dir:full,depth:depth+1});
        else if(isDirectory)truncated=true;
        if(matches.length>=200){truncated=true;break;}
      }
    }
    return {matches,truncated,visited};
  }
  async function copySelected(parent,sources){
    const {file,stat}=await statAuthorized(parent);
    if(!stat.isDirectory())throw new Error('Selecione uma pasta de destino.');
    const results=[];
    for(const source of sources){
      const name=path.basename(source),destination=path.join(file,name);
      try{
        validName(name);
        if(!(await fs.promises.stat(source)).isFile())throw new Error('O item não é um arquivo.');
        await fs.promises.copyFile(source,destination,fs.constants.COPYFILE_EXCL);
        results.push({name,ok:true});
      }catch(e){results.push({name,ok:false,error:e.code==='EEXIST'?'Já existe um arquivo com esse nome.':e.message});}
    }
    return results;
  }
  async function preview(target,options={}){
    const {file,stat}=await statAuthorized(target);
    if(!stat.isFile())throw new Error('Selecione um arquivo.');
    const kind=fileKind(file);
    if(kind==='word'){
      if(stat.size>20*1024*1024)throw new Error('Documento grande demais para a prévia. Abra no Word.');
      return {kind,text:wordText(await fs.promises.readFile(file))};
    }
    if(kind==='sheet'&&readWorkbook){
      const sheet=typeof options.sheet==='string'?options.sheet:undefined;
      const bounded=(value,max)=>Number.isInteger(value)&&value>=0&&value<=max?value:0;
      return {kind,...await readWorkbook(file,{profile:'explorer',sheet,offset:bounded(options.offset,1048575),columnOffset:bounded(options.columnOffset,16383)})};
    }
    if(kind==='pdf'||kind==='image'){
      const limit=kind==='pdf'?40*1024*1024:12*1024*1024;
      if(stat.size>limit)throw new Error('Arquivo grande demais para a prévia. Abra-o no aplicativo padrão.');
      const bytes=await fs.promises.readFile(file);
      return {kind,bytes:new Uint8Array(bytes),extension:path.extname(file).toLowerCase()};
    }
    if(kind==='text'){
      const handle=await fs.promises.open(file,'r');
      try{
        const buffer=Buffer.alloc(Math.min(stat.size,65536)),{bytesRead}=await handle.read(buffer,0,buffer.length,0);
        return {kind,text:buffer.subarray(0,bytesRead).toString('utf8'),truncated:stat.size>bytesRead};
      }finally{await handle.close();}
    }
    return {kind:'other'};
  }
  return {directory,search,createFolder,copySelected,preview,statAuthorized};
}
module.exports={validName,fileKind,reminderDate,wordText,createExplorerService};
