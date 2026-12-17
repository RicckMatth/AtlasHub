const {parentPort,workerData}=require('worker_threads');
try{
  const XLSX=require(workerData.xlsxPath);
  const book=XLSX.readFile(workerData.file,{sheets:workerData.sheet,sheetRows:24,cellFormula:false,cellHTML:false,cellStyles:false});
  const sheet=book.Sheets[workerData.sheet];
  if(!sheet)throw new Error('A aba não pôde ser lida.');
  const rows=XLSX.utils.sheet_to_json(sheet,{header:1,raw:false,defval:'',blankrows:true})
    .slice(0,24).map(row=>row.slice(0,12).map(value=>String(value).slice(0,160)));
  parentPort.postMessage({rows});
}catch(error){parentPort.postMessage({error:error.message||'Não foi possível ler a planilha.'});}
