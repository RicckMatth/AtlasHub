// Read the workbook's sheet names without loading its cell data.
const fs=require('fs');
const zlib=require('zlib');
const accountSheet=/\d[\d.]*\s*[-–]\s*[0-9X]/i;
function containsAccountName(name){return accountSheet.test(String(name||''));}
function decodeXml(value){
  return value.replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt);/gi,(_,entity)=>{
    if(entity[0]==='#')return String.fromCodePoint(entity[1].toLowerCase()==='x'?parseInt(entity.slice(2),16):Number(entity.slice(1)));
    return {amp:'&',quot:'"',apos:"'",lt:'<',gt:'>'}[entity.toLowerCase()]||'';
  });
}
async function readAt(handle,length,position){
  const buffer=Buffer.alloc(length);let offset=0;
  while(offset<length){const {bytesRead}=await handle.read(buffer,offset,length-offset,position+offset);if(!bytesRead)throw new Error('Arquivo incompleto.');offset+=bytesRead;}
  return buffer;
}
async function workbookXml(file){
  const handle=await fs.promises.open(file,'r');
  try{
    const {size}=await handle.stat();
    const length=Math.min(size,65557);
    if(length<22)throw new Error('Arquivo inválido.');
    const tail=await readAt(handle,length,size-length);
    let end=-1;
    for(let i=length-22;i>=0;i--)if(tail.readUInt32LE(i)===0x06054b50&&i+22+tail.readUInt16LE(i+20)===length){end=i;break;}
    if(end<0)throw new Error('Arquivo ZIP inválido.');
    const centralSize=tail.readUInt32LE(end+12),centralOffset=tail.readUInt32LE(end+16);
    if(centralSize>16*1024*1024||centralOffset+centralSize>size)throw new Error('Diretório inválido.');
    const central=await readAt(handle,centralSize,centralOffset);
    for(let i=0;i+46<=central.length;){
      if(central.readUInt32LE(i)!==0x02014b50)throw new Error('Diretório inválido.');
      const nameLength=central.readUInt16LE(i+28),extra=central.readUInt16LE(i+30),comment=central.readUInt16LE(i+32);
      const name=central.toString('utf8',i+46,i+46+nameLength);
      if(name==='xl/workbook.xml'){
        const method=central.readUInt16LE(i+10),compressed=central.readUInt32LE(i+20),uncompressed=central.readUInt32LE(i+24),offset=central.readUInt32LE(i+42);
        if(compressed>8*1024*1024||uncompressed>8*1024*1024)throw new Error('Metadados muito grandes.');
        const header=await readAt(handle,30,offset);
        if(header.readUInt32LE(0)!==0x04034b50)throw new Error('Entrada inválida.');
        const data=await readAt(handle,compressed,offset+30+header.readUInt16LE(26)+header.readUInt16LE(28));
        if(method===0)return data.toString('utf8');
        if(method===8)return zlib.inflateRawSync(data,{maxOutputLength:8*1024*1024}).toString('utf8');
        throw new Error('Compressão desconhecida.');
      }
      i+=46+nameLength+extra+comment;
    }
    throw new Error('Metadados ausentes.');
  }finally{await handle.close();}
}
async function hasAccountSheets(file){
  if(/\.xlsx$|\.xlsm$/i.test(file)){
    try{
      const xml=await workbookXml(file);
      return [...xml.matchAll(/<sheet\b[^>]*\bname="([^"]*)"/gi)].some(match=>containsAccountName(decodeXml(match[1])));
    }catch{/* Fall back to SheetJS for unusual ZIP files. */}
  }
  const data=await fs.promises.readFile(file);
  const book=require('xlsx').read(data,{bookSheets:true});
  return (book.SheetNames||[]).some(containsAccountName);
}
async function workbookAccountKeys(file){
  const {worksheetAccountKey}=require('./account-order');
  let names;
  try{
    const xml=await workbookXml(file);
    names=[...xml.matchAll(/<sheet\b[^>]*\bname="([^"]*)"/gi)].map(m=>decodeXml(m[1]));
  }catch{
    const data=await fs.promises.readFile(file);
    names=require('xlsx').read(data,{bookSheets:true}).SheetNames||[];
  }
  return [...new Set(names.map(worksheetAccountKey).filter(Boolean))];
}
async function workbookSheetNames(file){
  if(/\.(xlsx|xlsm)$/i.test(file)){
    try{
      const xml=await workbookXml(file);
      const names=[...xml.matchAll(/<sheet\b[^>]*\bname="([^"]*)"/gi)].map(m=>decodeXml(m[1]));
      if(names.length)return names;
    }catch{/* Some workbooks require the general reader. */}
  }
  return (await require('./workbook-session-cache').readSessionWorkbook(file,{metadata:true})).sheetNames;
}
module.exports={containsAccountName,hasAccountSheets,workbookXml,decodeXml,workbookAccountKeys,workbookSheetNames};
