const {parentPort,workerData}=require('worker_threads');
try{
  const XLSX=require(workerData.xlsxPath);
  if(workerData.metadata){
    const book=XLSX.readFile(workerData.file,{bookSheets:true});
    parentPort.postMessage({sheetNames:book.SheetNames||[]});
  }else if(workerData.limit){
    const book=XLSX.readFile(workerData.file,{sheets:workerData.sheet,cellFormula:false,cellHTML:false,cellStyles:false});
    const names=book.SheetNames||[];
    const selected=workerData.sheet||names.find(n=>n.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase()==='ARRECADACAO')||names[0];
    if(!names.includes(selected))throw new Error('A aba selecionada não existe.');
    const sheet=book.Sheets[selected],range=sheet['!ref']?XLSX.utils.decode_range(sheet['!ref']):null;
    const totalRows=range?range.e.r+1:0,totalColumns=range?range.e.c+1:0;
    const start=workerData.offset||0,limit=workerData.limit,columns=workerData.columns||50,columnOffset=workerData.columnOffset||0;
    const rows=totalRows>start&&totalColumns>columnOffset?XLSX.utils.sheet_to_json(sheet,{header:1,raw:false,defval:'',blankrows:true,
      range:{s:{r:start,c:columnOffset},e:{r:Math.min(totalRows-1,start+limit-1),c:Math.min(totalColumns-1,columnOffset+columns-1)}}})
      .map(row=>row.map(value=>String(value).slice(0,500))):[];
    parentPort.postMessage({sheet:selected,sheetNames:names,rows,totalRows,totalColumns,offset:start,columnOffset,limit,columns});
  }else{
    const book=XLSX.readFile(workerData.file,{sheets:workerData.sheet,sheetRows:24,cellFormula:false,cellHTML:false,cellStyles:false});
    const sheet=book.Sheets[workerData.sheet];
    if(!sheet)throw new Error('A aba não pôde ser lida.');
    const rows=XLSX.utils.sheet_to_json(sheet,{header:1,raw:false,defval:'',blankrows:true})
      .slice(0,24).map(row=>row.slice(0,12).map(value=>String(value).slice(0,160)));
    parentPort.postMessage({rows});
  }
}catch(error){parentPort.postMessage({error:error.message||'Não foi possível ler a planilha.'});}
