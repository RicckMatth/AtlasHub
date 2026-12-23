const {parentPort,workerData}=require('worker_threads');
const XLSX=require(workerData.xlsxPath);
const {previewFormatting}=require('./workbook-preview-style');
const books=new Map(),styledBooks=new Map(),sources=new Map();
function preview(entry,options){
  const names=entry.book.SheetNames,profile=options.profile;
  const active=entry.book.Workbook?.WBView?.[0]?.activeTab;
  const sheetName=options.sheet||(profile==='explorer'?names[Number(active)||0]:profile==='finance'?names.find(n=>/[0-9].*[-–][0-9X]/i.test(n)):
    names.find(n=>n.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase()==='ARRECADACAO'))||names[0];
  if(!names.includes(sheetName))throw new Error('A aba selecionada não existe.');
  const offset=options.offset||0,columnOffset=options.columnOffset||0;
  const limit=profile==='finance'?24:profile==='explorer'?32:100,columns=profile==='finance'?12:profile==='explorer'?16:50;
  const key=JSON.stringify([profile,sheetName,offset,columnOffset]);
  if(entry.previews.has(key))return entry.previews.get(key);
  const sheet=entry.book.Sheets[sheetName],range=sheet['!ref']?XLSX.utils.decode_range(sheet['!ref']):null;
  const totalRows=range?range.e.r+1:0,totalColumns=range?range.e.c+1:0;
  const rows=totalRows>offset&&totalColumns>columnOffset?
    XLSX.utils.sheet_to_json(sheet,{header:1,raw:false,defval:'',blankrows:true,
      range:{s:{r:offset,c:columnOffset},e:{r:Math.min(totalRows-1,offset+limit-1),c:Math.min(totalColumns-1,columnOffset+columns-1)}}})
      .map(row=>row.map(value=>String(value).slice(0,500))):[];
  const result={sheet:sheetName,sheetNames:names,rows,totalRows,totalColumns,offset,columnOffset,limit,columns};
  if(profile==='explorer')result.formatting=previewFormatting(entry.book,sheetName,offset,columnOffset,rows.length,rows[0]?.length||0,XLSX.utils);
  entry.previews.set(key,result);return result;
}
parentPort.on('message',({id,file,options})=>{
  try{
    if(options.dropFile){
      books.delete(options.dropFile);styledBooks.delete(options.dropFile);sources.delete(options.dropFile);
      parentPort.postMessage({id,result:true});return;
    }
    if(options.dropFolder){
      for(const name of new Set([...books.keys(),...styledBooks.keys(),...sources.keys()]))if((process.platform==='win32'?require('path').dirname(name).toLowerCase():require('path').dirname(name))===options.dropFolder){books.delete(name);styledBooks.delete(name);sources.delete(name);}
      parentPort.postMessage({id,result:true});return;
    }
    if(options.snapshot){
      if(!books.has(file)&&!sources.has(file))sources.set(file,require('fs').readFileSync(file));
      parentPort.postMessage({id,result:true});return;
    }
    if(options.metadata){
      const names=books.get(file)?.book.SheetNames||XLSX.readFile(file,{bookSheets:true}).SheetNames||[];
      parentPort.postMessage({id,result:{sheetNames:names}});return;
    }
    const explorer=options.profile==='explorer',store=explorer?styledBooks:books;
    let entry=store.get(file);
    if(explorer&&entry){store.delete(file);store.set(file,entry);}
    if(!entry){
      if(explorer&&require('fs').statSync(file).size>60*1024*1024)throw new Error('Planilha grande demais para a prévia. Abra no Excel.');
      const settings={cellFormula:false,cellHTML:false,cellStyles:explorer,bookFiles:explorer};
      const book=sources.has(file)?XLSX.read(sources.get(file),{...settings,type:'buffer'}):XLSX.readFile(file,settings);
      if(explorer&&book.files){
        for(const name of Object.keys(book.files))if(!/^xl\/(?:worksheets\/[^/]+\.xml|_rels\/workbook\.xml\.rels|styles\.xml)$/.test(name))delete book.files[name];
      }
      if(!explorer)sources.delete(file);
      if(!book.SheetNames?.length)throw new Error('A planilha não possui abas.');
      entry={book,previews:new Map(),prepared:new Set()};store.set(file,entry);
      if(explorer&&store.size>3)store.delete(store.keys().next().value);
    }
    if(options.profile&&!explorer&&!entry.prepared.has(options.profile)){
      // Prepare the first page of each sheet while the workbook is already in memory.
      for(const sheet of entry.book.SheetNames){try{preview(entry,{profile:options.profile,sheet});}catch{}}
      entry.prepared.add(options.profile);
    }
    const result=options.metadata?{sheetNames:entry.book.SheetNames}:preview(entry,options);
    parentPort.postMessage({id,result});
  }catch(error){parentPort.postMessage({id,error:error.message||'Não foi possível ler a planilha.'});}
});
