const fs=require('fs'),path=require('path'),crypto=require('crypto'),XLSX=require('xlsx');

const normalize=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const fields=[
  ['cnt',['CNT - FUNRESTRAN'],['CNT - FUNRESTRAN']],
  ['lombada',['MULTAS DE LOMBADA FUNRESTRAN'],['MULTAS DE LOMBADA FUNRESTRAN']],
  ['sul70',['CTB CONVENIO SUL 70%'],['CTB CONVENIO SUL 70%']],
  ['funrestran',['CTB - FUNRESTRAN'],['CTB - FUNRESTRAN']],
  ['municipios',['CTB - MUNICIPIOS'],['CTB - MUNICIPIOS']],
  ['servicos',['RECEITAS DE SERVICOS'],['RECETAS TAXAS SERVIÇOS','RECEITAS TAXAS SERVIÇOS','RECEITAS DE SERVIÇOS']],
  ['convenio',['RECEITA CONVENIO DER - CNT'],['RECEITA CONVEIO DER - CNT','RECEITA CONVENIO DER - CNT']],
  ['oe',['CTB - DETRAN OE'],['CTB - DETRAN OE']],
  ['sul30',['CTB - CONVENIO SUL 30%'],['CTB - CONVEIO SUL 30%','CTB - CONVENIO SUL 30%']],
  ['tratamento',['CTB - DETRAN TRATAMENTO A.I.T.'],['CTB - DETRAN (CUSTOS) TRATAMENTO A.I.T.','CTB - DETRAN TRATAMENTO A.I.T.']],
  ['arrecait',['CTB - DETRAN ARREC A.I.T.'],['CTB - DETRAN ARREC. A.I.T.']],
  ['ressarcimento',['RESSARCIMENTO REPASSE/CONVENIO'],['RESSARCIMENTO REPASSE/CONVENIO']],
  ['banco',['RESSARCIMENTO DEV. BANCO'],['RESSARCIMENTO DEV. BANCO']],
  ['taxas',['POCO DE TAXAS'],['POÇO DE TAXAS']],
  ['multas',['POCO DE MULTAS'],['POÇO DE MULTAS']],
  ['divida',['ENCARGOS DA DIVIDA ATIVA'],['ENCARGOS DA DIVIDA ATIVA']],
  ['cadin',['MULTA CONTRATUAL - CADIN'],['MULTA CONTRATUAL - CADIN']]
];
const controls=[
  ['credito',['VALOR TOTAL DO CREDITO'],['VALOR TOTAL DO CREDITO']],
  ['repasses',['VALOR TOTAL DOS REPASSES'],['VALOR TOTAL DOS REPASSES']],
  ['receitas',['VALOR TOTAL DOS RECEITAS','VALOR TOTAL DAS RECEITAS'],['VALOR TOTAL DAS RECEITAS','VALOR TOTAL DOS RECEITAS']],
  ['total',['TOTAL (REPASSES + RECEITAS)'],['TOTAL (REPASSES + RECEITAS)']]
];
const all=[...fields,...controls];
function parseMoney(value){
  const s=String(value??'').trim();
  if(!/^-?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}$/.test(s))throw new Error('Valor monetário inválido: '+s);
  const negative=s.startsWith('-'),digits=s.replace(/[-.,]/g,'');
  const cents=Number(digits)*(negative?-1:1);
  if(!Number.isSafeInteger(cents))throw new Error('Valor fora do limite.');
  return cents;
}
function validDateBR(s){
  const m=String(s).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if(!m)return '';
  const [,d,mo,y]=m,dt=new Date(Date.UTC(+y,+mo-1,+d));
  return dt.getUTCFullYear()===+y&&dt.getUTCMonth()===+mo-1&&dt.getUTCDate()===+d ? y+'-'+mo+'-'+d:'';
}
function parseSummary(text,{allowInconsistent=false}={}){
  if(!normalize(text).includes('RESUMODIARIODEARRECADACAO'))throw new Error('O PDF não é um resumo diário de arrecadação.');
  const dates=[...String(text).matchAll(/DATA\s+DO\s+CR[EÉ]DITO[.\s]*:\s*(\d{2}\/\d{2}\/\d{4})/gi)].map(m=>validDateBR(m[1]));
  if(dates.length!==1||!dates[0])throw new Error('Data do crédito ausente ou ambígua.');
  const lookup=new Map(all.flatMap(([id,labels])=>labels.map(label=>[normalize(label),id])));
  const values={};
  for(const line of String(text).split(/\r?\n/)){
    const m=line.match(/^(.*?)\s*:\s*(-?[\d.]+,\d{2})\s*$/);
    if(!m)continue;
    const id=lookup.get(normalize(m[1]));if(!id)continue;
    if(Object.hasOwn(values,id))throw new Error('Indicador duplicado no PDF: '+id);
    values[id]=parseMoney(m[2]);
  }
  const missing=all.filter(([id])=>!Object.hasOwn(values,id)).map(([id])=>id);
  if(missing.length)throw new Error('Indicadores ausentes no PDF: '+missing.join(', '));
  const rep=fields.slice(0,5).reduce((a,[id])=>a+values[id],0);
  const rec=fields.slice(5).reduce((a,[id])=>a+values[id],0);
  const calculated={repasses:rep,receitas:rec,total:rep+rec,credito:rep+rec};
  const issues=controls.filter(([id])=>values[id]!==calculated[id]).map(([id])=>({
    id,printed:values[id],calculated:calculated[id],difference:values[id]-calculated[id]
  }));
  if(issues.length&&!allowInconsistent)
    throw new Error('Os totais do PDF não fecham. Confira o documento antes de preencher.');
  return {date:dates[0],values,issues};
}
function cellCents(cell){
  if(!cell||cell.v===undefined||cell.v===null||cell.v==='')return null;
  if((!cell.t||cell.t==='n')&&typeof cell.v==='number'&&Number.isFinite(cell.v)&&Number.isSafeInteger(Math.round(cell.v*100)))return Math.round(cell.v*100);
  return undefined;
}
function excelDate(cell){
  if(!cell)return '';
  if(typeof cell.v==='number'){
    const d=XLSX.SSF.parse_date_code(cell.v);return d?String(d.y).padStart(4,'0')+'-'+String(d.m).padStart(2,'0')+'-'+String(d.d).padStart(2,'0'):'';
  }
  return validDateBR(cell.v);
}
function locateSummary(book,date){
  const sheets=book.SheetNames.filter(n=>normalize(n)==='ARRECADACAO');
  if(sheets.length!==1)throw new Error('Não foi encontrada uma única aba ARRECADAÇÃO.');
  const sheet=sheets[0],ws=book.Sheets[sheet],range=XLSX.utils.decode_range(ws['!ref']||'A1');
  if(range.e.r>2000||range.e.c>500)throw new Error('A estrutura da planilha excede o limite de análise.');
  const dates=[];
  for(let r=0;r<=Math.min(range.e.r,30);r++){
    const label=ws[XLSX.utils.encode_cell({r,c:1})];
    if(normalize(label?.v)!=='DATA')continue;
    for(let c=2;c<=range.e.c;c++)if(excelDate(ws[XLSX.utils.encode_cell({r,c})])===date)dates.push({c,r});
  }
  if(dates.length!==1)throw new Error(dates.length?'Data duplicada na planilha.':'Data do crédito não encontrada na planilha.');
  const col=dates[0].c,column=XLSX.utils.encode_col(col),dateCell=XLSX.utils.encode_cell(dates[0]),rowsByLabel=new Map();
  for(let r=0;r<=range.e.r;r++){
    const label=ws[XLSX.utils.encode_cell({r,c:1})]?.v;
    if(typeof label!=='string')continue;
    const key=normalize(label),rows=rowsByLabel.get(key)||[];rows.push({row:r+1,label});rowsByLabel.set(key,rows);
  }
  function findRow(aliases,id){
    const found=aliases.flatMap(a=>rowsByLabel.get(normalize(a))||[]);
    const unique=[...new Map(found.map(x=>[x.row,x])).values()];
    if(unique.length!==1)throw new Error('Linha ausente ou ambígua na planilha: '+id);
    return unique[0];
  }
  return {sheet,ws,column,dateCell,findRow};
}
function analyzeWorkbook(book,summary){
  const {sheet,ws,column,findRow}=locateSummary(book,summary.date);
  const rows=fields.map(([id,,aliases])=>{
    const {row,label}=findRow(aliases,id),address=column+row,cell=ws[address],current=cellCents(cell),expected=summary.values[id];
    if(current===undefined)throw new Error('Célula não numérica em '+address);
    if(cell?.f&&current!==expected)throw new Error('A célula '+address+' contém fórmula e foi preservada.');
    const conflict=current!==null&&current!==0&&current!==expected;
    return {id,row,label,address,current,expected,formula:Boolean(cell?.f),conflict};
  });
  const planned={};
  planned.repasses=rows.slice(0,5).reduce((sum,r)=>sum+r.expected,0);
  planned.receitas=rows.slice(5).reduce((sum,r)=>sum+r.expected,0);
  planned.total=planned.credito=planned.repasses+planned.receitas;
  const totals=controls.map(([id,,aliases])=>{
    const {row,label}=findRow(aliases,id),address=column+row;
    return {id,row,label,address,current:cellCents(ws[address]),expected:summary.values[id],planned:planned[id],formula:Boolean(ws[address]?.f)};
  });
  const credit=totals.find(t=>t.id==='credito');
  if(credit.current===undefined)throw new Error('Célula de crédito não numérica em '+credit.address);
  const matching=rows.filter(r=>r.current===r.expected).length;
  const formulaTotalsNeedCheck=totals.some(t=>t.formula);
  const allMatched=matching===rows.length&&credit.current===credit.expected&&!formulaTotalsNeedCheck;
  // Credit is copied from the PDF. Other total cells and GR remain untouched.
  const totalsClose=totals.every(t=>t.planned===t.expected);
  const sourceIssues=summary.issues||[];
  const existingConflict=rows.some(r=>r.conflict)||
    totals.some(t=>typeof t.current==='number'&&t.current!==0&&t.current!==(sourceIssues.length?t.planned:t.expected)&&!t.formula);
  const conflict=existingConflict||!totalsClose;
  // The test workflow may exercise only wrong printed revenue/grand totals.
  const canTestTotals=sourceIssues.length>0&&sourceIssues.every(i=>['receitas','total'].includes(i.id))&&
    !existingConflict&&totals.filter(t=>['credito','repasses'].includes(t.id)).every(t=>t.planned===t.expected);
  const status=sourceIssues.length?'divergente-pdf':conflict?'divergente':allMatched?'preenchido':
    matching===rows.length&&(credit.formula||formulaTotalsNeedCheck)?'conferir':
    rows.some(r=>r.current!==null&&r.current!==0)?'parcial':'pendente';
  const writes=rows.filter(r=>r.current!==r.expected&&!r.formula).map(({row,label,address,expected})=>({row,label,address,cents:expected}));
  if(credit.current!==credit.expected&&!credit.formula){
    const {row,label,address,expected}=credit;
    writes.push({kind:'credito',row,label,address,cents:expected});
  }
  return {sheet,column,date:summary.date,status,rows,totals,writes,sourceIssues,canTestTotals};
}
// Read-only comparison keeps missing cells distinct from a genuine zero.
function comparisonLayout(book,date){
  const {sheet,ws,column,dateCell,findRow}=locateSummary(book,date);
  const entries=all.map(([id,labels,aliases])=>{
    const {row,label}=findRow(aliases,id);
    return {id,label,row,address:column+row,pdfLabels:labels};
  });
  return {sheet,column,dateCell,entries,ws};
}
function compareValues(layout,summary,live){
  if(live){
    if(excelDate({v:live.dateValue})!==summary.date)throw new Error('A data mudou no Excel. Salve e atualize a comparação.');
    if(!Array.isArray(live.cells)||live.cells.length!==layout.entries.length)throw new Error('Leitura incompleta do Excel.');
  }
  const items=layout.entries.map((entry,i)=>{
    const cell=live?live.cells[i]:null;
    if(live&&(cell.address!==entry.address||normalize(cell.label)!==normalize(entry.label)))
      throw new Error('A estrutura mudou no Excel. Salve e atualize a comparação.');
    const raw=live?{v:cell.value,t:typeof cell.value==='number'?'n':'s'}:layout.ws[entry.address];
    let current=cellCents(raw);
    if(typeof raw?.v==='number'&&Math.abs(raw.v*100-Math.round(raw.v*100))>0.0001)current=undefined;
    const expected=summary.values[entry.id];
    const status=current===null?'missing':current===undefined?'invalid':current===expected?'match':'different';
    return {...entry,current:current??null,expected,status};
  });
  return {sheet:layout.sheet,column:layout.column,date:summary.date,items,sourceIssues:summary.issues||[],
    status:summary.issues?.length||items.some(i=>i.status==='different'||i.status==='invalid')?'different':items.some(i=>i.status==='missing')?'missing':'match'};
}
function validatePlannedTotals(totals,{testTotals=false}={}){
  if(!Array.isArray(totals)||totals.length!==controls.length)throw new Error('A conferência esperada dos quatro totais está incompleta.');
  for(const t of totals){
    if(!Number.isSafeInteger(t.expected)||!Number.isSafeInteger(t.planned)||
      (t.planned!==t.expected&&!(testTotals&&['receitas','total'].includes(t.id))))
      throw new Error('A soma prevista de '+String(t.label||t.id||'um total')+' não confere com o PDF. Nenhuma alteração foi feita.');
  }
  return totals.map(t=>({address:String(t.address),cents:testTotals?t.planned:t.expected}));
}
function digest(buffer){return crypto.createHash('sha256').update(buffer).digest('hex');}
async function pdfSummary(file,options={}){
  const data=await fs.promises.readFile(file);
  if(data.length>30*1024*1024)throw new Error('PDF excede o limite de 30 MB.');
  const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc=await pdfjs.getDocument({data:new Uint8Array(data),disableFontFace:true,useWorkerFetch:false,isEvalSupported:false,verbosity:0}).promise;
  try{
    if(doc.numPages>5)throw new Error('O resumo diário deve ter até cinco páginas.');
    const pages=[];
    for(let p=1;p<=doc.numPages;p++){
      const page=await doc.getPage(p),content=await page.getTextContent(),lines=new Map();
      for(const item of content.items){
        if(!item.str?.trim())continue;
        const y=Math.round(item.transform[5]),items=lines.get(y)||[];
        items.push({x:item.transform[4],s:item.str.trim()});lines.set(y,items);
      }
      pages.push([...lines].sort((a,b)=>b[0]-a[0]).map(([,v])=>v.sort((a,b)=>a.x-b.x).map(x=>x.s).join(' ')).join('\n'));
      page.cleanup();
    }
    return {...parseSummary(pages.join('\n'),options),hash:digest(data)};
  }finally{await doc.destroy();}
}
function readWorkbook(buffer){return XLSX.read(buffer,{type:'buffer',cellFormula:true,cellDates:false});}
module.exports={normalize,fields,controls,parseMoney,parseSummary,analyzeWorkbook,validatePlannedTotals,digest,pdfSummary,readWorkbook,comparisonLayout,compareValues};
