const fs = require('fs');
const path = require('path');
const {DEFAULT_ACCOUNT_SHEETS,worksheetAccountKey,orderMergeGroups}=require('./account-order');

const sessions = new Map();
let pdfjsPromise;
let XLSX;
const xlsx = () => XLSX || (XLSX = require('xlsx'));

function normalizeAccount(value) {
  return String(value || '').toUpperCase().replace(/[^0-9X]/g, '').replace(/^0+/, '');
}
function money(value) {
  const match = String(value || '').match(/-?\d{1,3}(?:\.\d{3})*,\d{2}|-?\d+,\d{2}/);
  if (!match) return null;
  const n = Number(match[0].replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
function dateFromText(text) {
  const match = String(text).match(/(?:de\s*)?(\d{2})\s*\/\s*(\d{2})\s*\/\s*(\d{4})/i);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : '';
}
function dateKey(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return `${value.getFullYear()}-${String(value.getMonth()+1).padStart(2,'0')}-${String(value.getDate()).padStart(2,'0')}`;
  if (typeof value === 'number') {
    const d = xlsx().SSF.parse_date_code(value);
    return d ? `${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}` : '';
  }
  const text = String(value || '').trim();
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = text.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return br ? `${br[3]}-${br[2]}-${br[1]}` : '';
}
function normalizedText(value) {
  return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
}
async function pdfModule() {
  if (!pdfjsPromise) pdfjsPromise = import('pdfjs-dist/legacy/build/pdf.mjs');
  return pdfjsPromise;
}
async function pdfText(file, maxPages=Infinity) {
  const pdfjs = await pdfModule();
  const data = new Uint8Array(await fs.promises.readFile(file));
  const doc = await pdfjs.getDocument({data, useWorkerFetch:false, isEvalSupported:false, disableFontFace:true, verbosity:0}).promise;
  const pages = [];
  for (let pageNo=1; pageNo<=Math.min(doc.numPages,maxPages); pageNo++) {
    const page = await doc.getPage(pageNo);
    const content = await page.getTextContent();
    const lines = new Map();
    for (const item of content.items || []) {
      if (!item.str || !item.str.trim()) continue;
      const y = Math.round(item.transform?.[5] || 0);
      if (!lines.has(y)) lines.set(y, []);
      lines.get(y).push({x:item.transform?.[4]||0,text:item.str.trim()});
    }
    pages.push([...lines.entries()].sort((a,b)=>b[0]-a[0]).map(([,items])=>items.sort((a,b)=>a.x-b.x).map(x=>x.text).join(' ')).join('\n'));
    page.cleanup();
  }
  await doc.destroy();
  return pages;
}
function readPdfAccount(text) {
  const first=String(text||'').split(/\r?\n/).slice(0,60).join('\n');
  const lines=first.split('\n');
  // The bank sometimes prints the account holder immediately after the check digit.
  // Stop at the digit instead of consuming whitespace or the next field.
  const number=/^\s*(\d+(?:\.\d{3})*)(?:\s*[-–]\s*([0-9X]))?(?=\s|[A-ZÀ-Ý]|$)/i;
  const field=(label)=>{
    for(let i=0;i<lines.length;i++){
      const match=lines[i].match(label);if(!match)continue;
      const tail=lines[i].slice(match.index+match[0].length);
      const value=tail.match(number)||(!tail.trim()?String(lines[i+1]||'').match(number):null);
      if(value)return normalizeAccount(value[1]+(value[2]||''));
    }
    return '';
  };
  const agency=field(/\bAg[eê]ncia\b/i);
  const current=field(/\bConta\s+corrente\b/i);
  const investment=/Investimentos\s*[-–]?\s*Fundos|Consultas\s*[-–]\s*Investimentos/i.test(first);
  if(current)return {key:current,agency,kind:'corrente'};
  if(investment)return {key:field(/\bConta\b(?!\s+(?:corrente|atual))/i),agency,kind:'aplicação'};
  return {key:'',agency,kind:'desconhecido'};
}
function parseStatement(pages, fileName, requestedDate) {
  const full = pages.join('\n');
  const account = readPdfAccount(pages[0] || '');
  const periodLine=full.split(/\r?\n/).find(line=>/Per[ií]odo\s+do\s+extrato|M[eê]s\/ano\s+refer[eê]ncia/i.test(line))||'';
  const period = dateFromText(periodLine);
  const kind = account.kind;
  let grossYield = null;
  const grossLine = full.match(/Rendimento\s+Bruto\s*\(\+\)[^\n]*/i);
  if (grossLine) grossYield = money(grossLine[0]) ?? money(full.slice(full.indexOf(grossLine[0]), full.indexOf(grossLine[0])+180));
  const openingLine = full.match(/Saldo\s+Anterior[^\n]*/i);
  const openingBalance = openingLine ? money(openingLine[0]) : null;
  const movementDate = requestedDate || period;
  const movements = [];
  if (kind === 'corrente') {
    for (const line of full.split(/\r?\n/)) {
      if (!line.includes('/') || /Saldo\s+(?:Anterior|Atual)|S\s*A\s*L\s*D\s*O/i.test(line)) continue;
      const normalizedDate = dateFromText(line);
      if (!normalizedDate || (movementDate && normalizedDate !== movementDate)) continue;
      const values = [...line.matchAll(/-?\d{1,3}(?:\.\d{3})*,\d{2}|-?\d+,\d{2}/g)];
      if (!values.length) continue;
      const first = values[0];
      const amount = money(first[0]);
      if (amount === null) continue;
      const after = line.slice(first.index + first[0].length);
      const direction = /^\s*D\b/i.test(after) ? 'saída' : /^\s*C\b/i.test(after) ? 'entrada' : '';
      if (!direction) continue;
      const start = line.search(/\d{2}\s*\/\s*\d{2}\s*\/\s*\d{4}/);
      const beforeAmount = line.slice(start + firstDateLength(line), first.index).trim();
      const documentMatch=beforeAmount.match(/(?:^|\s)(\d{3,})\s*$/);
      const document=documentMatch?documentMatch[1]:'';
      const history=(documentMatch?beforeAmount.slice(0,-documentMatch[0].length):beforeAmount).replace(/\s+/g,' ').trim().slice(0,150);
      const laterAmounts = values.slice(1).map(v=>money(v[0])).filter(v=>v!==null);
      movements.push({date:normalizedDate,history,document,amount,direction,balance:laterAmounts.at(-1)??null,sourceFile:fileName,sourcePage:Math.max(1,pages.findIndex(p=>p.includes(line))+1)});
    }
  }
  return {accountKey:account.key,agencyKey:account.agency||'',kind,fileName,period,movementDate,openingBalance,grossYield,movements,pageCount:pages.length,
    readable:!!account.key,warning:!account.key?'Não consegui identificar a conta na primeira página.':kind==='corrente'&&!movements.length?'Não encontrei movimentos que possam ser lidos automaticamente para a data escolhida; confira o extrato.':''};
}
function firstDateLength(line) { const m=String(line).match(/\d{2}\s*\/\s*\d{2}\s*\/\s*\d{4}/); return m ? m[0].length : 0; }
function cellValue(sheet, address) { return sheet?.[address]?.v ?? ''; }
function findLastDataRow(sheet) {
  const lib=xlsx(); let last=8;
  for (const address of Object.keys(sheet || {})) {
    if (address[0] === '!') continue;
    let cell; try { cell=lib.utils.decode_cell(address); } catch { continue; }
    if (cell.c !== 1 || cell.r < 8) continue;
    if (dateKey(sheet[address]?.v)) last=Math.max(last,cell.r+1);
  }
  return last;
}
function existingForDate(sheet, date) {
  const lib=xlsx(), found=[];
  for (const address of Object.keys(sheet || {})) {
    if (address[0] === '!') continue;
    let cell; try { cell=lib.utils.decode_cell(address); } catch { continue; }
    if (cell.c !== 1 || cell.r < 8) continue;
    if (dateKey(sheet[address]?.v) === date) {
      const row=cell.r+1;
      found.push({row,opening:Number(cellValue(sheet,`E${row}`))||0,entry:Number(cellValue(sheet,`G${row}`))||0,exit:Number(cellValue(sheet,`H${row}`))||0,yield:Number(cellValue(sheet,`F${row}`))||0,document:String(cellValue(sheet,`D${row}`)||''),history:String(cellValue(sheet,`C${row}`)||'')});
    }
  }
  return found;
}
async function analyzeDailyBatch({mode='merge',pdfPaths, workbookPath, date, outputPath, exclusiveOutput=false}, validatePath) {
  if(!['merge','basic','advanced'].includes(mode))throw new Error('Escolha uma etapa válida da automação.');
  const needsWorkbook=mode!=='merge';
  const usesWorkbook=needsWorkbook||Boolean(workbookPath);
  const lib=usesWorkbook?xlsx():null;
  if (!Array.isArray(pdfPaths) || !pdfPaths.length) throw new Error('Selecione os PDFs do lote diário.');
  if (pdfPaths.length > 250) throw new Error('O lote excede 250 PDFs. Divida a execução para manter a revisão clara.');
  if (usesWorkbook&&(!validatePath(workbookPath) || !/\.xlsx$/i.test(workbookPath))) throw new Error('Escolha uma planilha .xlsx acessível.');
  for (const file of pdfPaths) if (!validatePath(file) || !/\.pdf$/i.test(file)) throw new Error('Um dos PDFs selecionados não está acessível neste perfil.');
  const selectedOutput=mode==='merge'?path.resolve(String(outputPath||'')):'';
  if(mode==='merge'&&(!outputPath||path.extname(selectedOutput).toLowerCase()!=='.pdf'))throw new Error('Escolha o nome e o local onde o PDF unificado será salvo.');
  if(mode==='merge'&&pdfPaths.some(file=>path.resolve(file).toLocaleLowerCase('en-US')===selectedOutput.toLocaleLowerCase('en-US')))throw new Error('O arquivo de saída não pode substituir um dos PDFs selecionados. Escolha outro nome ou local.');
  const dateKeyRequested=(needsWorkbook||mode==='merge')?dateKey(date):'';
  if (needsWorkbook&&!dateKeyRequested) throw new Error('Informe uma data de referência válida.');
  let book=null,workbookStat=null;
  if(usesWorkbook){try{book=lib.readFile(workbookPath,mode==='merge'?{bookSheets:true}:{cellDates:true,cellFormula:true,cellStyles:true});}catch(error){throw new Error(`Não consegui abrir a pasta de trabalho escolhida: ${error.message}`)}workbookStat=fs.statSync(workbookPath)}
  else if(mode==='merge')book={SheetNames:[...DEFAULT_ACCOUNT_SHEETS]};
  const sheetByKey=new Map();
  for (const name of book?.SheetNames||[]) {
    const key=worksheetAccountKey(name)||normalizeAccount(name);
    if (key && !sheetByKey.has(key)) sheetByKey.set(key,name);
  }
  const parsed=[];
  for (const file of pdfPaths) {
    try{const pages=await pdfText(file,mode==='merge'?2:Infinity);parsed.push({...parseStatement(pages,path.basename(file),dateKeyRequested),sourcePath:file});}
    catch(error){parsed.push({accountKey:'',kind:'desconhecido',fileName:path.basename(file),sourcePath:file,period:'',movementDate:dateKeyRequested,openingBalance:null,grossYield:null,movements:[],pageCount:0,readable:false,warning:`Não consegui ler este PDF: ${error.message}`});}
  }
  const expectedKind=mode==='basic'?'corrente':mode==='advanced'?'aplicação':'';
  const wrongKind=expectedKind?parsed.filter(doc=>doc.kind&&doc.kind!=='desconhecido'&&doc.kind!==expectedKind):[];
  if(wrongKind.length)throw new Error(`Esta automação recebe somente PDFs de ${expectedKind==='corrente'?'conta corrente':'aplicação'}. Remova ${wrongKind.length} PDF(s) da outra etapa e execute cada automação separadamente.`);
  if(expectedKind&&!parsed.some(doc=>doc.kind===expectedKind))throw new Error(`Não identifiquei PDFs de ${expectedKind==='corrente'?'conta corrente':'aplicação'} neste lote. Confira a seleção e tente novamente.`);
  const relevant=parsed.filter(doc=>mode==='merge'||(mode==='basic'?doc.kind==='corrente':doc.kind==='aplicação'));
  const grouped=new Map();
  const agenciesByAccount=new Map();
  if(mode==='merge')for(const doc of relevant){if(!doc.accountKey||!doc.agencyKey)continue;const agencies=agenciesByAccount.get(doc.accountKey)||new Set();agencies.add(doc.agencyKey);agenciesByAccount.set(doc.accountKey,agencies);}
  for (const [index,doc] of relevant.entries()) {
    const agencies=agenciesByAccount.get(doc.accountKey);
    const agency=doc.agencyKey||(agencies?.size===1?[...agencies][0]:'');
    const key=doc.accountKey?(mode==='merge'?`${agency||'?'}:${doc.accountKey}`:doc.accountKey):`unmatched-${index}`;
    if (!grouped.has(key)) grouped.set(key,{accountKey:doc.accountKey||'',agencyKey:agency||'',current:null,investment:null,documents:[],worksheet:''});
    const group=grouped.get(key); group.documents.push(doc);
    const role=doc.kind==='corrente'?'current':doc.kind==='aplicação'?'investment':'';
    if (role) {
      if (group[role]) group.duplicateRole=true;
      else group[role]=doc;
    }
  }
  if(needsWorkbook)for (const [key,worksheet] of sheetByKey) if(!grouped.has(key)) grouped.set(key,{accountKey:key,current:null,investment:null,documents:[],worksheet,workbookOnly:true});
  const sheetOrder=new Map((book?.SheetNames||[]).map((name,index)=>[name,index]));
  const ordering=mode==='merge'?orderMergeGroups([...grouped.values()],book.SheetNames):null;
  const sortedGroups=ordering?ordering.groups:[...grouped.values()].sort((a,b)=>(sheetOrder.get(sheetByKey.get(a.accountKey)||'')??9999)-(sheetOrder.get(sheetByKey.get(b.accountKey)||'')??9999));
  const sheets=sortedGroups.map((group,index)=>{
    const worksheet=mode==='merge'?(group.worksheet||''):(group.accountKey?sheetByKey.get(group.accountKey)||'':'');
    group.worksheet=worksheet;
    const sheet=worksheet?book?.Sheets?.[worksheet]:null;
    const existing=sheet&&needsWorkbook?existingForDate(sheet,dateKeyRequested):[];
    const movements=mode==='basic'?(group.current?.movements||[]):[];
    const grossYield=mode==='advanced'?group.investment?.grossYield??null:null;
    const openingBalance=mode==='basic'?group.current?.openingBalance??null:null;
    const duplicates=mode==='basic'?movements.filter(m=>existing.some(e=>m.direction==='entrada'?Math.abs(e.entry-m.amount)<0.005&&normalizedText(e.history)===normalizedText(m.history):Math.abs(e.exit-m.amount)<0.005&&normalizedText(e.history)===normalizedText(m.history))).length:mode==='advanced'&&grossYield!==null?existing.filter(e=>Math.abs(e.yield-grossYield)<0.005&&normalizedText(e.history)==='rendimento de aplicacao bruto').length:0;
    const warnings=[];
    if (!group.accountKey) warnings.push('Conta não identificada. Este item não pode ser associado a uma aba automaticamente; pule-o e confira o PDF.');
    if (mode==='merge'&&group.current&&!group.investment) warnings.push('Sem extrato de investimento. Somente a conta corrente será incluída.');
    if (mode==='basic'&&!group.current) warnings.push('Não há extrato de conta corrente neste lote.');
    if (mode==='advanced'&&!group.investment) warnings.push('Não há extrato de aplicação neste lote.');
    if (group.duplicateRole) warnings.push('Há mais de um PDF do mesmo tipo para esta conta.');
    if (needsWorkbook&&!worksheet) warnings.push('Nenhuma aba foi associada automaticamente pelo número da conta.');
    if (group.workbookOnly) warnings.push('Esta aba não tem um PDF correspondente no lote; ela não receberá lançamentos.');
    if (needsWorkbook&&group.documents.some(d=>d.period&&d.period!==dateKeyRequested)) warnings.push('A data do extrato difere da data escolhida.');
    if (existing.length) warnings.push(`${existing.length} lançamento(s) já usam esta data na aba; confira antes de incluir.`);
    if (duplicates) warnings.push(`${duplicates} valor(es) parecem repetir lançamentos existentes.`);
    if (mode==='advanced'&&grossYield!==null) warnings.push('Confira o rendimento bruto extraído no PDF de aplicação; valide se ele corresponde ao lançamento desta data.');
    if (mode==='advanced'&&grossYield===null) warnings.push('O rendimento bruto não foi reconhecido automaticamente; confira o PDF ou informe o valor manualmente.');
    for (const doc of group.documents) if (doc.warning) warnings.push(doc.warning);
    const orderedDocuments=group.documents.slice().sort((a,b)=>((a.kind==='corrente'?0:a.kind==='aplicação'?1:2)-(b.kind==='corrente'?0:b.kind==='aplicação'?1:2))||a.fileName.localeCompare(b.fileName,'pt-BR',{numeric:true,sensitivity:'base'}));
    const mergeProblems=[];
    if(mode==='merge'){
      if(!group.accountKey)mergeProblems.push('Número da conta não identificado no PDF.');
      if(!group.current)mergeProblems.push('Extrato de conta corrente ausente.');
      if(group.duplicateRole||group.documents.length>2)mergeProblems.push('Há mais de um extrato do mesmo tipo para esta conta.');
      if(group.documents.some(d=>!['corrente','aplicação'].includes(d.kind)))mergeProblems.push('Tipo de extrato não identificado.');
    }
    return {id:`sheet-${index}`,accountKey:group.accountKey,agencyKey:group.agencyKey||'',mergeProblems,worksheet,files:orderedDocuments.map(d=>d.fileName),sourcePaths:orderedDocuments.map(d=>d.sourcePath),currentFile:group.current?.fileName||'',investmentFile:group.investment?.fileName||'',paired:Boolean(group.current&&group.investment),movementCount:movements.length,movements,grossYield,openingBalance,existingCount:existing.length,existingRows:existing,duplicateCount:duplicates,warnings:[...new Set(warnings)],reviewed:false,kind:'account'};
  });
  const sessionId=`bank-${Date.now()}-${Math.random().toString(16).slice(2,8)}`;
  const orderedPdfPaths=mode==='merge'?sheets.flatMap(item=>item.sourcePaths):[];
  const targetPath=needsWorkbook?workbookPath:selectedOutput;
  const orderingIssues=(ordering?.issues||[]).map(issue=>!usesWorkbook?{...issue,problems:issue.problems.map(p=>p.replace('Conta não encontrada nas abas da planilha mãe.','Conta fora da ordem padrão. Selecione outra ordem por planilha para incluí-la.'))}:issue);
  const sourceStats=mode==='merge'?pdfPaths.map(file=>{const stat=fs.statSync(file);return {file,size:stat.size,mtimeMs:stat.mtimeMs};}):[];
  const session={id:sessionId,sourceStats,exclusiveOutput,mode,workbookPath:needsWorkbook?workbookPath:'',orderingWorkbook:mode==='merge'&&usesWorkbook?path.resolve(workbookPath):'',orderingIssues,outputPath:selectedOutput,pathDir:path.dirname(targetPath),workbookName:usesWorkbook?path.basename(workbookPath):'Ordem padrão',workbookStat:workbookStat?{size:workbookStat.size,mtimeMs:workbookStat.mtimeMs}:null,date:dateKeyRequested,pdfPaths:[...pdfPaths],orderedPdfPaths,sheets,book,approved:new Map(),createdAt:new Date().toISOString()};
  sessions.set(sessionId,session);
  const mergeIssues=mode==='merge'?[...sheets.filter(s=>s.mergeProblems.length).map(s=>({accountKey:s.accountKey,agencyKey:s.agencyKey,files:s.files,problems:s.mergeProblems})),...session.orderingIssues]:[];
  return {sessionId,mode,workbookName:session.workbookName,date:session.date,fileCount:pdfPaths.length,accountCount:sheets.length,matchedCount:sheets.filter(s=>s.worksheet&&s.files.length).length,pairedCount:sheets.filter(s=>s.paired).length,currentOnlyCount:sheets.filter(s=>s.currentFile&&!s.investmentFile).length,mergeIssues,sheets:sheets.map(({id,accountKey,worksheet,files,currentFile,investmentFile,paired,movementCount,movements,grossYield,openingBalance,existingCount,existingRows,duplicateCount,warnings})=>({id,accountKey,worksheet,files,currentFile,investmentFile,paired,movementCount,movements,grossYield,openingBalance,existingCount,existingRows,duplicateCount,warnings})),sheetNames:book?.SheetNames||[]};
}
async function runDailyMergeBatch(sessionId) {
  const session=sessions.get(String(sessionId));
  if(!session||session.mode!=='merge')throw new Error('A sessão de unificação expirou. Selecione os PDFs novamente.');
  if(session.orderingIssues.length)throw new Error('Há contas sem correspondência única na planilha mãe.');
  if(!session.sheets.length||session.sheets.some(s=>!s.accountKey||!s.currentFile||s.mergeProblems.length||s.sourcePaths.length<1||s.sourcePaths.length>2))throw new Error('Há contas sem extrato corrente válido ou com documentos duplicados. Confira as pendências antes de unificar.');
  for(const sheet of session.sheets)session.approved.set(sheet.id,'confirm');
  return finalizeDailyBatch(sessionId);
}
function approveDailySheet(sessionId, sheetId, decision, edits={}) {
  const session=sessions.get(String(sessionId)); if(!session)throw new Error('A sessão de revisão expirou. Analise os arquivos novamente.');
  const sheet=session.sheets.find(x=>x.id===sheetId); if(!sheet)throw new Error('A aba escolhida não pertence a esta revisão.');
  if(!['confirm','skip'].includes(decision))throw new Error('Escolha confirmar ou pular esta aba.');
  if(decision==='confirm'){
    if(Array.isArray(edits.movements)){
      if(edits.movements.length!==sheet.movements.length)throw new Error('A prévia foi alterada inesperadamente. Reabra a aba e revise novamente.');
      sheet.movements=edits.movements.map((item,index)=>{
        const original=sheet.movements[index],amount=Number(item.amount),balance=item.balance===''||item.balance===null?null:Number(item.balance);
        if(String(item.amount??'').trim()===''||!Number.isFinite(amount)||amount<0||!['entrada','saída'].includes(item.direction))throw new Error('Revise os valores e a natureza dos movimentos antes de confirmar.');
        if(balance!==null&&!Number.isFinite(balance))throw new Error('O saldo informado em um movimento não é válido.');
        return {...original,history:String(item.history||'').trim().slice(0,150),document:String(item.document||'').trim().slice(0,80),amount,direction:item.direction,balance};
      });
    }
    if(Object.hasOwn(edits,'grossYield')){
      const gross=edits.grossYield===''||edits.grossYield===null?null:Number(edits.grossYield);
      if(gross!==null&&(!Number.isFinite(gross)||gross<0))throw new Error('O rendimento bruto informado não é válido.');
      sheet.grossYield=gross;
    }
  }
  session.approved.set(sheetId,decision);
  return {reviewed:session.approved.size,total:session.sheets.length,allReviewed:session.approved.size===session.sheets.length};
}
async function finalizeDailyBatch(sessionId) {
  const session=sessions.get(String(sessionId)); if(!session)throw new Error('A sessão de revisão expirou. Analise os arquivos novamente.');
  if(session.mode==='merge'&&session.orderingIssues.length)throw new Error('Há contas sem correspondência única na planilha mãe.');
  if(session.approved.size!==session.sheets.length)throw new Error('Revise e confirme ou pule cada aba antes de gerar a cópia.');
  const isMerge=session.mode==='merge',stamp=session.date.replaceAll('-',''),lib=isMerge?null:xlsx();
  if(isMerge&&session.orderingWorkbook){
    let current;try{current=fs.statSync(session.orderingWorkbook)}catch{throw new Error('A planilha mãe não está mais acessível. Selecione-a novamente.')}
    if(current.size!==session.workbookStat.size||current.mtimeMs!==session.workbookStat.mtimeMs)throw new Error('A planilha mãe mudou durante a análise. Execute a análise novamente para atualizar a ordem.');
  }
  if(!isMerge){
    let currentStat;try{currentStat=fs.statSync(session.workbookPath)}catch{throw new Error('A pasta de trabalho original não está mais acessível. Selecione-a novamente.')}
    if(currentStat.size!==session.workbookStat.size||currentStat.mtimeMs!==session.workbookStat.mtimeMs)throw new Error('A pasta de trabalho mudou durante a revisão. Analise o lote novamente para evitar aplicar dados sobre uma versão desatualizada.');
  }
  const ext=isMerge?'.pdf':'.xlsx';
  const base=isMerge?'Extratos_Unificados':path.basename(session.workbookName,'.xlsx');
  const label=session.mode==='basic'?'Básico':session.mode==='advanced'?'Avançado':'';
  const stem=`${base} - Atlas ${label} ${stamp}`;
  let n=0,output=isMerge?path.resolve(session.outputPath):path.join(session.pathDir,`${stem}${ext}`);
  while(!isMerge&&fs.existsSync(output))output=path.join(session.pathDir,`${stem} (${++n})${ext}`);
  const accepted=[],skipped=[];
  if(isMerge){
    for(const item of session.sheets){if(session.approved.get(item.id)==='confirm')accepted.push({accountKey:item.accountKey,files:item.files});else skipped.push(item.accountKey||item.files[0]);}
    const included=session.sheets.filter(item=>session.approved.get(item.id)==='confirm').flatMap(item=>item.sourcePaths);
    if(!included.length)throw new Error('Nenhum par foi confirmado. Confirme pelo menos um par antes de unificar.');
    for(const snapshot of session.sourceStats){
      let stat;try{stat=fs.statSync(snapshot.file)}catch{throw new Error('Um PDF de origem não está mais disponível. Analise o lote novamente.');}
      if(stat.size!==snapshot.size||stat.mtimeMs!==snapshot.mtimeMs)throw new Error('Um PDF de origem mudou durante a análise. Analise o lote novamente.');
    }
    const temporary=session.exclusiveOutput?`${output}.partial-${require('crypto').randomUUID()}`:`${output}.partial`,backup=fs.existsSync(output)?`${output}.atlas-backup-${Date.now()}`:'';
    const previewPairs=[];
    try{const {PDFDocument}=require('pdf-lib'),merged=await PDFDocument.create();for(const item of session.sheets){if(session.approved.get(item.id)!=='confirm')continue;const pair={accountKey:item.accountKey,agencyKey:item.agencyKey,documents:[]};for(const source of item.sourcePaths){const sourceDoc=await PDFDocument.load(fs.readFileSync(source));const startPage=merged.getPageCount()+1;const copied=await merged.copyPages(sourceDoc,sourceDoc.getPageIndices());copied.forEach(page=>merged.addPage(page));pair.documents.push({name:path.basename(source),startPage,pageCount:copied.length});}previewPairs.push(pair);}fs.writeFileSync(temporary,Buffer.from(await merged.save()));if(session.exclusiveOutput){fs.copyFileSync(temporary,output,fs.constants.COPYFILE_EXCL);try{fs.unlinkSync(temporary)}catch{}}else{if(backup)fs.renameSync(output,backup);try{fs.renameSync(temporary,output);if(backup)fs.rmSync(backup,{force:true})}catch(error){if(backup&&fs.existsSync(backup)&&!fs.existsSync(output))fs.renameSync(backup,output);throw error;}}}
    catch(error){try{if(fs.existsSync(temporary))fs.unlinkSync(temporary)}catch{}throw new Error(`Não foi possível criar o PDF unificado: ${error.message}`);}
    sessions.delete(sessionId);return {mode:session.mode,path:'',mergedPdf:output,orderingWorkbook:session.orderingWorkbook,accepted,skipped,previewPairs,date:session.date,sourcePaths:included};
  }
  const libBook=lib;let book;try{book=libBook.readFile(session.workbookPath,{cellDates:true,cellFormula:true,cellStyles:true})}catch(error){throw new Error(`Não consegui reabrir a pasta de trabalho original: ${error.message}`)}
  for(const item of session.sheets){
    if(session.approved.get(item.id)!=='confirm'){skipped.push(item.worksheet||item.files[0]);continue;}
    if(!item.worksheet)throw new Error(`Nenhuma aba de destino foi associada para a conta da origem ${item.files[0]}.`);
    const sheet=book.Sheets[item.worksheet];if(!sheet)throw new Error(`A aba “${item.worksheet}” não existe mais no arquivo.`);
    const records=[...item.movements];
    if(session.mode==='advanced'&&item.grossYield!==null&&item.grossYield!==undefined)records.unshift({date:session.date,history:'Rendimento de aplicação — bruto',document:'',amount:item.grossYield,direction:'rendimento',balance:null});
    if(session.mode==='basic'&&item.openingBalance!==null&&item.openingBalance!==undefined)records.unshift({date:session.date,history:'Saldo anterior do extrato',document:'',amount:item.openingBalance,direction:'saldo-anterior',balance:null});
    const existing=existingForDate(sheet,session.date);let row=findLastDataRow(sheet)+1,added=0;
    for(const record of records){
      const col=record.direction==='entrada'?'G':record.direction==='saída'?'H':record.direction==='rendimento'?'F':record.direction==='saldo-anterior'?'E':'';if(!col)continue;
      const duplicateIndex=existing.findIndex(e=>col==='G'?Math.abs(e.entry-record.amount)<0.005&&normalizedText(e.history)===normalizedText(record.history):col==='H'?Math.abs(e.exit-record.amount)<0.005&&normalizedText(e.history)===normalizedText(record.history):col==='F'?Math.abs(e.yield-record.amount)<0.005&&normalizedText(e.history)===normalizedText(record.history):col==='E'?Math.abs(e.opening-record.amount)<0.005&&normalizedText(e.history)===normalizedText(record.history):false);
      if(duplicateIndex>=0){existing[duplicateIndex].used=true;continue;}
      const [year,month,day]=session.date.split('-').map(Number),excelDate=new Date(year,month-1,day,12,0,0);
      const values={B:{t:'d',v:excelDate,z:'dd/mm/yyyy'},C:{t:'s',v:record.history||'Movimento importado do extrato'},D:{t:'s',v:record.document||''},[col]:{t:'n',v:Number(record.amount)}};
      if(record.balance!==null&&record.balance!==undefined)values.I={t:'n',v:Number(record.balance)};
      for(const [column,cell] of Object.entries(values)){const address=`${column}${row}`,prior=sheet[`${column}${row-1}`];if(prior?.s!==undefined)cell.s=prior.s;if(prior?.z&&!cell.z)cell.z=prior.z;sheet[address]=cell;}
      row++;added++;
    }
    if(added){const range=libBook.utils.decode_range(sheet['!ref']||'A1');range.e.r=Math.max(range.e.r,row-1);range.e.c=Math.max(range.e.c,8);sheet['!ref']=libBook.utils.encode_range(range);}
    accepted.push({worksheet:item.worksheet,added});
  }
  book.Workbook=book.Workbook||{};book.Workbook.CalcPr={...(book.Workbook.CalcPr||{}),fullCalcOnLoad:true,forceFullCalc:true};
  const temporary=`${output}.partial.xlsx`;
  try{libBook.writeFile(book,temporary,{bookType:'xlsx',cellDates:true});fs.renameSync(temporary,output);}
  catch(error){for(const file of [temporary,output])try{if(fs.existsSync(file))fs.unlinkSync(file)}catch{}throw new Error(`Não foi possível criar a cópia da planilha: ${error.message}`);}
  sessions.delete(sessionId);return {mode:session.mode,path:output,mergedPdf:'',accepted,skipped,date:session.date};
}
function cancelDailyBatch(sessionId){return sessions.delete(String(sessionId));}

// Inspect loose incoming statements without reading the entire document.
async function inspectDailySource(file,{full=false}={}){
  const pages=await pdfText(file,full?Infinity:4);
  if(full){
    const text=pages.join('\n');
    if(/Conta\s+corrente|Extrato de Conta Corrente/i.test(text)&&
       /Investimentos\s*[-–]?\s*Fundos|Consultas\s*[-–]\s*Investimentos/i.test(text))
      return {kind:'ignorar',reason:'PDF com extratos de corrente e investimento'};
  }
  const kinds=pages.map(page=>readPdfAccount(page)).filter(item=>item.key&&item.kind!=='desconhecido');
  const types=new Set(kinds.map(item=>item.kind));
  if(types.size===0){
    let reason=require('./bank-extras').classifyOtherDocument(pages);
    if(reason&&!full)reason=require('./bank-extras').classifyOtherDocument(await pdfText(file));
    return reason?{kind:'outro',reason}:null;
  }
  if(types.size!==1||new Set(kinds.map(item=>item.key)).size!==1)return {kind:'ignorar',reason:'PDF com múltiplos extratos ou contas'};
  const first=kinds[0];
  const lines=pages.join('\n').split('\n');
  const periodIndex=lines.findIndex(line=>/Per[ií]odo\s+do\s+extrato/i.test(line));
  let periodLine=periodIndex<0?'':lines[periodIndex];
  if(periodIndex>=0&&!dateFromText(periodLine))periodLine+=' '+(lines[periodIndex+1]||'');
  else if(/(?:at[eé]|a)\s*$/i.test(periodLine))periodLine+=' '+(lines[periodIndex+1]||'');
  const periodDates=[...periodLine.matchAll(/(\d{2})\s*\/\s*(\d{2})\s*\/\s*(\d{4})/g)].map(m=>`${m[3]}-${m[2]}-${m[1]}`);
  const date=periodDates.length&&new Set(periodDates).size===1?periodDates[0]:'';
  let referenceMonth='';
  if(first.kind==='aplicação'){
    const plain=normalizedText(lines.join(' '));
    const match=plain.match(/mes ano referencia (janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro) (\d{4})/);
    if(match){
      const months=['janeiro','fevereiro','marco','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
      referenceMonth=match[2]+'-'+String(months.indexOf(match[1])+1).padStart(2,'0');
    }
  }
  return {accountKey:first.key,agencyKey:first.agency||'',kind:first.kind,date,referenceMonth};
}
async function inspectPdfCandidate(file){
  const pdfjs=await pdfModule();
  const doc=await pdfjs.getDocument({data:new Uint8Array(await fs.promises.readFile(file)),isEvalSupported:false,disableFontFace:true,verbosity:0}).promise;
  try{
    let text='';
    for(let i=1;i<=Math.min(4,doc.numPages);i++){const page=await doc.getPage(i);const content=await page.getTextContent();text+=' '+content.items.map(x=>x.str||'').join(' ');page.cleanup();}
    return {pages:doc.numPages,hasCurrent:/Conta\s+corrente|Extrato de Conta Corrente/i.test(text),hasInvestment:/Investimentos\s*[-–]?\s*Fundos|Consultas\s*[-–]\s*Investimentos/i.test(text)};
  }finally{await doc.destroy();}
}
// A gross yield is safe to copy only when the statement has one unambiguous value.
function findGrossGuidance(pages,document){
  const hits=[];
  for(let offset=0;offset<document.pageCount;offset++){
    const text=pages[document.startPage-1+offset]||'';
    for(const line of text.split(/\r?\n/)){
      const label=line.match(/Rendimento\s+Bruto\s*(?:\(\s*\+\s*\))?/i);
      if(!label)continue;
      const amount=line.slice(label.index+label[0].length).match(/-?\d{1,3}(?:\.\d{3})*,\d{2}|-?\d+,\d{2}/);
      if(amount)hits.push({pageOffset:offset,raw:amount[0],value:money(amount[0])});
    }
  }
  if(!hits.length||new Set(hits.map(x=>x.raw)).size!==1)return null;
  return hits[0];
}
// Keep each balance label only when its value is unambiguous in this statement.
function findBalanceGuidance(pages,document){
  const found={};
  for(let offset=0;offset<document.pageCount;offset++){
    for(const line of (pages[document.startPage-1+offset]||'').split(/\r?\n/)){
      const label=line.match(/\b(Saldo\s+Atual|Dispon[ií]vel\s+p\s*\/\s*Resg(?:ate)?\b)\s*=?/i);
      if(!label)continue;
      const amount=line.slice(label.index+label[0].length).match(/^\s*(?:R\$\s*)?(-?\d{1,3}(?:\.\d{3})*,\d{2}|-?\d+,\d{2})\b/);
      if(!amount)continue;
      const key=/^saldo/i.test(label[1])?'saldo-atual':'disponivel-resgate';
      (found[key]??=[]).push({kind:key,pageOffset:offset,raw:amount[1],value:money(amount[1])});
    }
  }
  return Object.values(found).filter(hits=>new Set(hits.map(x=>x.value)).size===1).map(hits=>hits[0]);
}
async function indexAccountPdf(file){
  const pages=await pdfText(file),groups=new Map();let previous=null;
  pages.forEach((text,i)=>{
    const account=readPdfAccount(text);
    if(account.key&&['corrente','aplicação'].includes(account.kind)){
      const key=account.key,group=groups.get(key)||{accountKey:key,current:[],investment:[]};
      const list=account.kind==='corrente'?group.current:group.investment;
      if(previous&&previous.key===key&&previous.kind===account.kind&&previous.end===i){previous.doc.pageCount++;previous.end++;}
      else{const doc={name:path.basename(file),startPage:i+1,pageCount:1};list.push(doc);previous={key,kind:account.kind,end:i+1,doc};}
      groups.set(key,group);
    }else if(previous&&!/Extrato de Conta Corrente|Consultas\s*[-–]\s*Investimentos/i.test(text)){
      previous.doc.pageCount++;previous.end++;
    }else previous=null;
  });
  return [...groups.values()].filter(g=>g.current.length===1&&g.investment.length<=1).map(g=>({
    accountKey:g.accountKey,documents:g.investment.length?[g.current[0],g.investment[0]]:[g.current[0]],
    grossGuidance:g.investment.length?findGrossGuidance(pages,g.investment[0]):null,
    balanceGuidance:g.investment.length?findBalanceGuidance(pages,g.investment[0]):[]
  }));
}
// Compare every page's extracted text, including multiplicity, before archiving
// originals against an existing merged PDF. Empty/scanned pages require review.
async function verifyExistingMerge(output,files){
  const {PDFDocument,PDFArray,PDFRawStream,decodePDFRawStream}=require('pdf-lib');
  const crypto=require('crypto');
  async function signatures(file){
    const texts=await pdfText(file),doc=await PDFDocument.load(await fs.promises.readFile(file));
    if(texts.length!==doc.getPageCount())return [];
    return doc.getPages().map((page,i)=>{
      const text=texts[i].normalize('NFC').replace(/\s+/g,' ').trim();
      const contents=page.node.Contents();
      const streams=contents instanceof PDFArray?Array.from({length:contents.size()},(_,j)=>doc.context.lookup(contents.get(j))):[contents];
      if(!streams.length||streams.some(stream=>!(stream instanceof PDFRawStream)))return '';
      // Some bank statements end with a blank page containing only clipping commands.
      // Image-only or otherwise unrecognized pages still require manual review.
      if(!text){
        try{
          const allowed=new Set(['q','Q','BT','ET','Td','w','J','j','M','d','m','l','h','W','W*','n','[]']);
          for(const stream of streams){
            const ops=Buffer.from(decodePDFRawStream(stream).decode()).toString('ascii')
              .replace(/[-+]?(?:\d*\.\d+|\d+)/g,' ').trim().split(/\s+/).filter(Boolean);
            if(ops.some(op=>!allowed.has(op)))return '';
          }
        }catch{return '';}
      }
      const hash=crypto.createHash('sha256').update(text);
      for(const stream of streams)hash.update(stream.getContents());
      return hash.digest('hex');
    });
  }
  const expected=[];
  for(const file of files){
    const pages=await signatures(file);
    if(!pages.length||pages.some(p=>!p))return false;
    expected.push(...pages);
  }
  const actual=await signatures(output);
  if(actual.some(p=>!p)||actual.length!==expected.length)return false;
  // Originals must appear in the same account and document order as the unification.
  if(actual.some((page,index)=>page!==expected[index]))return false;
  return true;
}
module.exports={verifyExistingMerge,analyzeDailyBatch,approveDailySheet,runDailyMergeBatch,finalizeDailyBatch,cancelDailyBatch,indexAccountPdf,inspectPdfCandidate,inspectDailySource,normalizeAccount,findGrossGuidance,findBalanceGuidance};
