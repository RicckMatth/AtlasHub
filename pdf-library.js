const fs=require('fs');
const path=require('path');

// Default Windows location for the daily statements. Access remains subject to Windows permissions.
const DEFAULT_PDF_FOLDER=String.raw`I:\DICOF\Financeiro 2026\04 - EXTRATOS - DIÁRIOS\12 - DEZEMBRO`;

function dateFromPdfName(name) {
  const match=String(name).match(/(?:^|[^\d])(\d{1,2})[._ -](\d{1,2})(?:[._ -](\d{4}|\d{2}))?(?=[^\d]|$)/);
  if(!match)return null;
  const day=Number(match[1]),month=Number(match[2]);
  const year=match[3]?Number(match[3])+(match[3].length===2?2000:0):0;
  if(day<1||day>31||month<1||month>12)return null;
  return {year,month,day};
}
async function listPdfLibrary(folder=DEFAULT_PDF_FOLDER) {
  try {
    const entries=await fs.promises.readdir(folder,{withFileTypes:true});
    const files=entries.filter(e=>e.isFile()&&/\.pdf$/i.test(e.name)).map(e=>({
      name:e.name,date:dateFromPdfName(e.name)
    }));
    files.sort((a,b)=>{
      if(a.date&&b.date){
        const delta=(b.date.year-a.date.year)||(b.date.month-a.date.month)||(b.date.day-a.date.day);
        if(delta)return delta;
      }else if(a.date||b.date)return a.date?-1:1;
      return b.name.localeCompare(a.name,'pt-BR',{numeric:true,sensitivity:'base'});
    });
    return {folder,files:files.map(({name,date})=>({name,date:date?`${String(date.day).padStart(2,'0')}/${String(date.month).padStart(2,'0')}`:''})),available:true};
  }catch(error){
    return {folder,files:[],available:false,code:error.code||'UNAVAILABLE'};
  }
}
async function resolveLibraryPdf(name,folder=DEFAULT_PDF_FOLDER) {
  if(typeof name!=='string'||!name||name.includes('/')||name.includes('\\')||! /\.pdf$/i.test(name))
    throw new Error('Selecione um PDF válido da pasta de extratos.');
  const listing=await listPdfLibrary(folder);
  if(!listing.available)throw new Error('A pasta de extratos está indisponível. Verifique a conexão com a pasta financeira.');
  const item=listing.files.find(file=>file.name===name);
  if(!item)throw new Error('O PDF não está mais na pasta de extratos. Atualize a lista.');
  const target=path.join(folder,item.name);
  if(!(await fs.promises.stat(target)).isFile())throw new Error('O item selecionado não é um arquivo.');
  return target;
}
module.exports={DEFAULT_PDF_FOLDER,dateFromPdfName,listPdfLibrary,resolveLibraryPdf};
