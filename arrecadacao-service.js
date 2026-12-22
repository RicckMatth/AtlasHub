const fs=require('fs'),path=require('path'),os=require('os'),crypto=require('crypto'),{spawn}=require('child_process');
const {monthOf}=require('./arrecadacao-library');
const {pdfSummary,analyzeWorkbook,validatePlannedTotals,readWorkbook,digest,comparisonLayout,compareValues}=require('./arrecadacao-reconcile');
const {execFile}=require('child_process'),{promisify}=require('util');
const execFileAsync=promisify(execFile);
const MONTHS=['JANEIRO','FEVEREIRO','MARÇO','ABRIL','MAIO','JUNHO','JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'];
const DEFAULT_TEST=String.raw`U:\Testes\Arrecadação`;
const monthFolder=m=>String(m).padStart(2,'0')+' - '+MONTHS[m-1];
const basenameOnly=(name,ext)=>typeof name==='string'&&name.length>0&&path.basename(name)===name&&!/[\\/]/.test(name)&&ext.test(name);
const inspectPdf=file=>pdfSummary(file,{allowInconsistent:true});
async function readBook(file){const bytes=await fs.promises.readFile(file);return {book:readWorkbook(bytes),hash:digest(bytes)};}
async function readLiveWorkbook(file,layout){
  if(process.platform!=='win32')return null;
  const dir=await fs.promises.mkdtemp(path.join(os.tmpdir(),'atlas-arrec-read-'));
  try{
    const input=path.join(dir,'request.json');
    await fs.promises.writeFile(input,JSON.stringify({file,files:layout.files,probe:!!layout.probe,activate:!!layout.activate,sheet:layout.sheet,dateCell:layout.dateCell,entries:layout.entries}),'utf8');
    const script=path.join(__dirname.replace(/app\.asar$/,'app.asar.unpacked'),'arrecadacao-read-live.ps1');
    const {stdout}=await execFileAsync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,'-InputPath',input],
      {windowsHide:true,timeout:20000,maxBuffer:1024*1024,encoding:'utf8'});
    const result=JSON.parse(stdout.trim().replace(/^\uFEFF/,''));
    if(result.error)throw new Error(result.error);
    return result.found?result:null;
  }finally{await fs.promises.rm(dir,{recursive:true,force:true});}
}
async function executeExcel(plan,progress){
  if(process.platform!=='win32')throw new Error('A gravação requer Windows com Microsoft Excel instalado.');
  const temp=await fs.promises.mkdtemp(path.join(os.tmpdir(),'atlas-arrec-'));
  const input=path.join(temp,'plan.json');
  try{
    await fs.promises.writeFile(input,JSON.stringify(plan),'utf8');
    return await new Promise((resolve,reject)=>{
      const script=path.join(__dirname.replace(/app\.asar$/,'app.asar.unpacked'),plan.action==='undo'?'arrecadacao-undo.ps1':'arrecadacao-excel.ps1');
      const proc=spawn('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,'-InputPath',input],{windowsHide:true});
      let buffer='',stderr='',result=null;
      const line=text=>{
        try{
          const event=JSON.parse(text.replace(/^\uFEFF/,''));
          if(event.type==='result')result=event;
          else if(event.type==='progress')progress(event);
        }catch{/* Ignore non-JSON PowerShell diagnostics. */}
      };
      proc.stdout.setEncoding('utf8');proc.stdout.on('data',chunk=>{
        buffer+=chunk;const parts=buffer.split(/\r?\n/);buffer=parts.pop();parts.forEach(line);
      });
      proc.stderr.setEncoding('utf8');proc.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-4000);});
      proc.on('error',reject);
      proc.on('close',code=>{
        if(buffer)line(buffer);
        if(code!==0||!result?.ok)reject(new Error(result?.error||stderr||'O Excel não concluiu a gravação.'));
        else resolve(result);
      });
    });
  }finally{await fs.promises.rm(temp,{recursive:true,force:true});}
}
async function latestUndoJournal(file){
  const dir=path.join(path.dirname(file),'Atlas_Backups'),prefix=path.basename(file)+'.atlas-undo.';
  let names;
  try{names=await fs.promises.readdir(dir);}catch(e){if(e.code==='ENOENT')return null;throw e;}
  const candidates=names.filter(n=>n.startsWith(prefix)&&/^\d{21}-[a-f0-9]{32}\.json$/.test(n.slice(prefix.length)))
    .filter(n=>!names.includes(n+'.aborted')&&!names.includes(n+'.undone')).sort().reverse();
  if(!candidates.length)return null;
  const name=candidates[0];
  if(!names.includes(name+'.ready'))throw new Error('O último preenchimento ficou sem confirmação. Confira a planilha e o backup antes de desfazer.');
  const record=JSON.parse(await fs.promises.readFile(path.join(dir,name),'utf8'));
  if(record.version!==1||record.workbook!==path.basename(file)||!Array.isArray(record.cells)||!record.cells.length)
    throw new Error('Registro de desfazer inválido. Confira a pasta Atlas_Backups.');
  return {name,createdUtc:record.createdUtc,sheet:record.sheet,count:record.cells.length};
}
// Card labels describe the saved workbook. Excel recalculates totals again on execution.
function arrecCardState(plan){
  if(!plan)return 'no-book';
  if(plan.status==='divergente'||plan.status==='divergente-pdf')return 'different';
  const credit=plan.totals.find(t=>t.id==='credito');
  const detailsMatch=plan.rows.every(r=>r.current===r.expected)&&credit?.current===credit?.expected;
  if(detailsMatch)return plan.totals.every(t=>t.current===t.expected)?'filled':'review';
  return 'pending';
}
function createArrecadacaoService({getFinancialRoot,config=()=>({}),writer=executeExcel,liveReader=readLiveWorkbook,testDefault=DEFAULT_TEST}){
  const plans=new Map(),running=new Set(),reviewCache=new Map();
  async function reviewRead(file,reader){
    const stat=await fs.promises.stat(file),key=file+'|'+reader.name,stamp=stat.size+':'+stat.mtimeMs+':'+stat.ctimeMs;
    const cached=reviewCache.get(key);
    if(cached?.stamp===stamp)return cached.promise;
    const promise=reader(file);
    reviewCache.set(key,{stamp,promise});
    if(reviewCache.size>64)reviewCache.delete(reviewCache.keys().next().value);
    try{return await promise;}catch(error){if(reviewCache.get(key)?.promise===promise)reviewCache.delete(key);throw error;}
  }
  async function roots(mode,month){
    if(!Number.isInteger(month)||month<1||month>12)throw new Error('Mês inválido.');
    if(!['test','production'].includes(mode))throw new Error('Ambiente inválido.');
    const base=mode==='test'?(config().arrecTestRoot||testDefault):path.join(await getFinancialRoot()||'', '01 - ARRECADAÇÃO');
    if(!path.isAbsolute(base))throw new Error('Pasta financeira indisponível.');
    return mode==='test'?{books:path.join(base,'01 - ARRECADAÇÃO'),pdfs:path.join(base,monthFolder(month)),base}:
      {books:base,pdfs:path.join(base,'Resumo diário de arrecadação',monthFolder(month)),base};
  }
  async function context(mode,month){
    const folders=await roots(mode,month);
    const [books,pdfs]=await Promise.all([
      fs.promises.readdir(folders.books,{withFileTypes:true}).catch(()=>[]),
      fs.promises.readdir(folders.pdfs,{withFileTypes:true}).catch(()=>[])
    ]);
    return {...folders,
      booksAvailable:await fs.promises.stat(folders.books).then(s=>s.isDirectory()).catch(()=>false),
      pdfsAvailable:await fs.promises.stat(folders.pdfs).then(s=>s.isDirectory()).catch(()=>false),
      booksList:books.filter(e=>e.isFile()&&monthOf(e.name)===month&&!e.name.startsWith('~$')).map(e=>e.name).sort(),
      pdfList:pdfs.filter(e=>e.isFile()&&/\.pdf$/i.test(e.name)).map(e=>e.name).sort()
    };
  }
  async function selected(mode,month,bookName,pdfName){
    const ctx=await context(mode,month);
    if(!basenameOnly(bookName,/\.(xls|xlsx|xlsm|xlsb)$/i)||!ctx.booksList.includes(bookName))throw new Error('Selecione a planilha mensal válida.');
    if(!basenameOnly(pdfName,/\.pdf$/i)||!ctx.pdfList.includes(pdfName))throw new Error('Selecione um PDF válido da pasta do mês.');
    return {book:path.join(ctx.books,bookName),pdf:path.join(ctx.pdfs,pdfName)};
  }
  async function list(mode,month,bookName=''){
    const ctx=await context(mode,month);
    const chosen=ctx.booksList.includes(bookName)?bookName:ctx.booksList.length===1?ctx.booksList[0]:'';
    let book=null,bookError='';
    if(chosen){try{book=await reviewRead(path.join(ctx.books,chosen),readBook);}catch(e){bookError=e.message;}}
    const pdfs=[];let cursor=0;
    async function worker(){
      while(cursor<ctx.pdfList.length){
        const name=ctx.pdfList[cursor++];
        try{
          const summary=await reviewRead(path.join(ctx.pdfs,name),inspectPdf);
          if(Number(summary.date.slice(5,7))!==month)throw new Error('Data do crédito fora do mês selecionado.');
          const year=chosen?.match(/\b(20\d{2})\b/);
          if(year&&year[1]!==summary.date.slice(0,4))throw new Error('Ano do crédito diferente da planilha.');
          const plan=book?analyzeWorkbook(book.book,summary):null;
          pdfs.push({name,date:summary.date,status:plan?.status||'sem-planilha',cardState:arrecCardState(plan),total:summary.values.credito});
        }catch(e){pdfs.push({name,status:'revisar',cardState:'review',error:e.message});}
      }
    }
    await Promise.all(Array.from({length:Math.min(3,ctx.pdfList.length)},worker));
    pdfs.sort((a,b)=>(a.date||'').localeCompare(b.date||'')||a.name.localeCompare(b.name,'pt-BR',{numeric:true}));
    // Two PDFs for one date must never be applied independently without resolving the ambiguity.
    const counts=new Map();for(const p of pdfs)if(p.date)counts.set(p.date,(counts.get(p.date)||0)+1);
    for(const p of pdfs)if(p.date&&counts.get(p.date)>1){p.status='revisar';p.cardState='review';p.error='Mais de um PDF para a mesma data de crédito.';}
    return {mode,month,folders:{books:ctx.books,pdfs:ctx.pdfs},booksAvailable:ctx.booksAvailable,pdfsAvailable:ctx.pdfsAvailable,
      books:ctx.booksList,selectedBook:chosen,bookError,pdfs};
  }
  async function prepare(mode,month,bookName,pdfName){
    const paths=await selected(mode,month,bookName,pdfName);
    const [summary,loaded]=await Promise.all([inspectPdf(paths.pdf),readBook(paths.book)]);
    if(Number(summary.date.slice(5,7))!==month)throw new Error('Data fora do mês selecionado.');
    const year=bookName.match(/\b(20\d{2})\b/);
    if(year&&year[1]!==summary.date.slice(0,4))throw new Error('Ano da planilha diferente do PDF.');
    const ctx=await context(mode,month);
    // Require a unique credit date among all readable summaries.
    for(const other of ctx.pdfList.filter(n=>n!==pdfName)){
      let s;try{s=await inspectPdf(path.join(ctx.pdfs,other));}catch{continue;}
      if(s.date===summary.date)throw new Error('Há outro PDF para a mesma data. Resolva a duplicidade na pasta.');
    }
    const analysis=analyzeWorkbook(loaded.book,summary);
    const token=crypto.randomUUID();
    for(const [key,p] of plans)if(Date.now()-p.created>15*60*1000)plans.delete(key);
    plans.set(token,{...paths,mode,month,bookName,pdfName,bookHash:loaded.hash,pdfHash:summary.hash,analysis,created:Date.now()});
    while(plans.size>30)plans.delete(plans.keys().next().value);
    return {token,...analysis};
  }
  async function run(token,emit=()=>{},options={}){
    const p=plans.get(token);if(!p||Date.now()-p.created>15*60*1000)throw new Error('Prévia expirada. Selecione o PDF novamente.');
    const testTotals=options.testTotals===true&&p.mode==='test'&&p.analysis.canTestTotals;
    if(!(testTotals||['pendente','parcial'].includes(p.analysis.status)&&p.analysis.writes.length||p.analysis.status==='conferir'))throw new Error('Este lote não está disponível para preenchimento.');
    const key=path.resolve(p.book).toLowerCase();
    if(running.has(key))throw new Error('Esta planilha já está sendo preenchida.');
    running.add(key);plans.delete(token);
    try{
      emit({stage:'check',message:'Verificando os arquivos de origem…'});
      const current=await selected(p.mode,p.month,p.bookName,p.pdfName);
      if(current.book!==p.book||current.pdf!==p.pdf)throw new Error('A pasta mudou. Refaça a prévia.');
      validatePlannedTotals(p.analysis.totals,{testTotals});
      const [bookBytes,pdfBytes]=await Promise.all([fs.promises.readFile(p.book),fs.promises.readFile(p.pdf)]);
      if(digest(bookBytes)!==p.bookHash||digest(pdfBytes)!==p.pdfHash)throw new Error('Os arquivos mudaram. Atualize a prévia antes de preencher.');
      const result=await writer({file:p.book,hash:p.bookHash,sheet:p.analysis.sheet,column:p.analysis.column,
        writes:p.analysis.writes,rows:p.analysis.rows,totals:p.analysis.totals,testTotals},event=>emit({stage:'write',...event}));
      emit({stage:'done',message:testTotals?'Teste concluído com divergências nos totais impressos.':'Demonstrativos e crédito conferidos com o PDF. Os demais totais e o GR foram preservados.',backup:result.backup});
      return {...result,testTotals,sourceIssues:p.analysis.sourceIssues};
    }finally{running.delete(key);}
  }
  async function readPdf(token){
    const p=plans.get(token);if(!p)throw new Error('Prévia expirada.');
    const bytes=await fs.promises.readFile(p.pdf);
    if(digest(bytes)!==p.pdfHash)throw new Error('O PDF foi alterado. Atualize a prévia.');
    return new Uint8Array(bytes);
  }
  async function viewPdf(mode,month,name){
    const ctx=await context(mode,month);
    if(!basenameOnly(name,/\.pdf$/i)||!ctx.pdfList.includes(name))throw new Error('PDF inválido.');
    const file=path.join(ctx.pdfs,name),stat=await fs.promises.stat(file);
    if(stat.size>30*1024*1024)throw new Error('PDF excede o limite de 30 MB.');
    return new Uint8Array(await fs.promises.readFile(file));
  }
  async function catalog(mode,month){
    const ctx=await context(mode,month);
    return {folders:{books:ctx.books,pdfs:ctx.pdfs},booksAvailable:ctx.booksAvailable,pdfsAvailable:ctx.pdfsAvailable,
      books:ctx.booksList,pdfs:ctx.pdfList};
  }
  async function openBook(mode,month,name){
    const ctx=await context(mode,month);
    if(!basenameOnly(name,/\.(xls|xlsx|xlsm|xlsb)$/i)||!ctx.booksList.includes(name))throw new Error('Planilha inválida.');
    return path.join(ctx.books,name);
  }
  async function compare(mode,month,bookName,pdfName){
    const paths=await selected(mode,month,bookName,pdfName);
    const [summary,loaded]=await Promise.all([reviewRead(paths.pdf,inspectPdf),reviewRead(paths.book,readBook)]);
    if(Number(summary.date.slice(5,7))!==month)throw new Error('Data do crédito fora do mês selecionado.');
    const year=bookName.match(/\b(20\d{2})\b/);
    if(year&&year[1]!==summary.date.slice(0,4))throw new Error('Ano da planilha diferente do PDF.');
    const layout=comparisonLayout(loaded.book,summary.date);
    // A failed live read must be visible to the user, never presented as live.
    let live=null,warning='';
    try{live=await liveReader(paths.book,layout);}
    catch(e){warning='Não foi possível consultar o Excel aberto. Exibindo o arquivo salvo. '+e.message;}
    return {...compareValues(layout,summary,live),source:live?'excel':'saved',warning};
  }
  async function isBookOpen(mode,month,name){
    const file=await openBook(mode,month,name);
    return !!(await liveReader(file,{probe:true,activate:true}));
  }
  async function openBooks(mode,month){
    const ctx=await context(mode,month);
    if(!ctx.booksList.length)return [];
    const files=ctx.booksList.map(name=>path.join(ctx.books,name));
    const result=await liveReader('',{files});
    return (result?.openFiles||[]).map(file=>path.basename(file)).filter(name=>ctx.booksList.includes(name));
  }
  async function undoStatus(mode,month,name){
    if(!name)return null;
    return latestUndoJournal(await openBook(mode,month,name));
  }
  async function undo(mode,month,name,journalName,emit=()=>{}){
    const file=await openBook(mode,month,name),key=path.resolve(file).toLowerCase();
    if(running.has(key))throw new Error('Esta planilha já está sendo processada.');
    running.add(key);
    try{
      const journal=await latestUndoJournal(file);
      if(!journal||journal.name!==journalName)throw new Error('O último preenchimento mudou. Atualize a tela.');
      return await writer({action:'undo',file,journalName:journal.name},emit);
    }finally{running.delete(key);}
  }
  return {list,prepare,run,readPdf,viewPdf,catalog,openBook,isBookOpen,openBooks,compare,undoStatus,undo};
}
module.exports={arrecCardState,latestUndoJournal,createArrecadacaoService,executeExcel,readLiveWorkbook,monthFolder,DEFAULT_TEST};
