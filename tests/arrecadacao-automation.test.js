const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
const XLSX=require('xlsx'),{PDFDocument,StandardFonts}=require('pdf-lib');
const {fields,controls,parseMoney,parseSummary,analyzeWorkbook,validatePlannedTotals,pdfSummary,readWorkbook,comparisonLayout,compareValues}=require('../arrecadacao-reconcile');
const {createArrecadacaoService}=require('../arrecadacao-service');
const fmt=n=>(n/100).toFixed(2).replace('.',',');
test('localiza selos pelo rótulo e pelo valor, inclusive em fragmentos separados',async()=>{
  const {locateAmounts}=await import('../renderer/arrec-pdf-locator.mjs');
  const part=(str,x,y,width)=>({str,transform:[1,0,0,1,x,y],width,height:10});
  const entries=[{id:'credito',pdfLabels:['VALOR TOTAL DO CREDITO']},{id:'receitas',pdfLabels:['VALOR TOTAL DAS RECEITAS']}];
  const positions=locateAmounts([
    part('VALOR TOTAL DO CRÉDITO.....',10,100,150),part(':',165,100,3),part('4.907.265,75',180,100,72),
    part('VALOR TOTAL DAS RECEITAS : 4.549.614,39',10,70,240),
    part('TOTAL INDEFINIDO : 0,00',10,40,100)
  ],entries);
  assert.deepEqual(positions.map(p=>[p.id,p.cents,p.x]),[['credito',490726575,252],['receitas',454961439,250]]);
  assert.equal(locateAmounts([part('VALOR TOTAL DO CREDITO : 0,00',0,10,100)],entries)[0].cents,0);
});
function fixture(){
  const values=Object.fromEntries(fields.map(([id],i)=>[id,(i+1)*100]));
  values.repasses=fields.slice(0,5).reduce((s,[id])=>s+values[id],0);
  values.receitas=fields.slice(5).reduce((s,[id])=>s+values[id],0);
  values.total=values.credito=values.repasses+values.receitas;
  const lines=['RESUMO DIARIO DE ARRECADACAO','DATA DO CREDITO........ : 16/12/2026',
    ...[...fields,...controls].map(([id,labels])=>labels[0]+'...... : '+fmt(values[id]))];
  const rows=Array.from({length:45},()=>[]);
  rows[5][1]='DATA';rows[5][2]=new Date(Date.UTC(2026,11,16))/86400000+25569;
  const positions=[11,12,13,14,15,21,22,23,24,25,26,27,28,29,30,31,32];
  fields.forEach(([id,labels,aliases],i)=>{rows[positions[i]-1][1]=aliases[0];});
  const positionsTotal=[7,17,34,36];
  controls.forEach(([id,labels,aliases],i)=>{rows[positionsTotal[i]-1][1]=aliases[0];});
  rows[40][1]='GR';rows[40][2]='GR123';
  const ws=XLSX.utils.aoa_to_sheet(rows),book=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book,ws,'ARRECADAÇÃO');
  return {values,lines,book,ws};
}
test('mostra o Excel durante o preenchimento sem chamar Activate na aplicação COM',()=>{
  const script=fs.readFileSync(path.join(__dirname,'..','arrecadacao-excel.ps1'),'utf8');
  assert.match(script, /\$excel\.Visible\s*=\s*\$true/);
  assert.match(script, /\$book\.Activate\(\)/);
  assert.match(script, /\$sheet\.Activate\(\)/);
  assert.doesNotMatch(script, /\$excel\.Activate\s*\(/);
  assert.match(script, /\$keepOpen\s*=\s*\$true/);
  assert.match(script, /if\s*\(!\$keepOpen\s*-and\s*!\$attachedWorkbook\)/);
  assert.match(script, /Find-OpenWorkbook\s+\$file/);
  const discovery=fs.readFileSync(path.join(__dirname,'..','excel-running.ps1'),'utf8');
  assert.match(discovery, /Get-WorkbookPathVariants/);
  assert.match(discovery, /EnumNetworkDrives/);
  assert.match(script, /\$attachedWorkbook\s*=\s*\$true/);
  assert.match(discovery, /Get-AtlasRunningExcelObjects/);
});
test('compila e consulta a descoberta de instâncias do Excel no Windows', {skip:process.platform!=='win32'},()=>{
  const {spawnSync}=require('node:child_process');
  const helper=path.join(__dirname,'..','excel-running.ps1');
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-Command',
    '$ErrorActionPreference="Stop"; . $env:ATLAS_EXCEL_DISCOVERY_TEST; Initialize-AtlasExcelDiscovery; $null = [AtlasExcelDiscovery]::RunningObjects()'],
    {encoding:'utf8',timeout:60000,env:{...process.env,ATLAS_EXCEL_DISCOVERY_TEST:helper}});
  assert.equal(result.status,0,result.stderr||result.stdout||result.error?.message);
  const build=require('../package.json').build;
  assert.ok(build.files.includes('excel-running.ps1')&&build.asarUnpack.includes('excel-running.ps1'));
});
async function writePdf(file,lines){
  const doc=await PDFDocument.create(),page=doc.addPage([800,900]),font=await doc.embedFont(StandardFonts.Helvetica);
  lines.forEach((line,i)=>page.drawText(line,{x:30,y:865-i*20,size:10,font}));
  fs.writeFileSync(file,await doc.save());
}
test('localiza todos os demonstrativos e totais no texto real de um PDF',async()=>{
  const {book,lines,values}=fixture(),summary=parseSummary(lines.join('\n'));
  const layout=comparisonLayout(book,summary.date);
  const {locateAmounts}=await import('../renderer/arrec-pdf-locator.mjs');
  const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-stamps-')),file=path.join(temp,'resumo.pdf');
  try{
    await writePdf(file,lines);
    const doc=await pdfjs.getDocument({data:new Uint8Array(fs.readFileSync(file)),verbosity:0}).promise;
    try{
      const content=await (await doc.getPage(1)).getTextContent();
      const marks=locateAmounts(content.items,layout.entries);
      assert.equal(marks.length,layout.entries.length);
      for(const mark of marks)assert.equal(mark.cents,values[mark.id]);
    }finally{await doc.destroy();}
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
});
test('lê valores e data do crédito, rejeita totais incorretos e datas inválidas',()=>{
  const {lines,values}=fixture();const s=parseSummary(lines.join('\n'));
  assert.equal(s.date,'2026-12-16');assert.equal(s.values.total,values.total);
  assert.equal(parseMoney('1.234.567,89'),123456789);
  assert.throws(()=>parseMoney('1,2'));
  assert.throws(()=>parseSummary(lines.join('\n').replace('16/12/2026','31/02/2026')));
  assert.throws(()=>parseSummary(lines.join('\n').replace('TOTAL (REPASSES + RECEITAS)...... : '+fmt(values.total),'TOTAL (REPASSES + RECEITAS)...... : 0,00')));
});
test('planeja demonstrativos e crédito sem alterar GR, demais totais ou fórmulas',()=>{
  const {book,ws,lines,values}=fixture(),summary=parseSummary(lines.join('\n'));
  ws.C17={t:'n',f:'SUM(C11:C15)',v:0};
  let plan=analyzeWorkbook(book,summary);
  assert.equal(plan.status,'pendente');assert.equal(plan.writes.length,18);
  assert.deepEqual(plan.writes.find(w=>w.kind==='credito'),{kind:'credito',row:7,label:'VALOR TOTAL DO CREDITO',address:'C7',cents:values.credito});
  assert.ok(plan.writes.every(w=>!['C17','C34','C36','C41'].includes(w.address)));
  assert.equal(ws.C17.f,'SUM(C11:C15)');assert.equal(ws.C41.v,'GR123');
  ws.C11={t:'n',v:999};assert.equal(analyzeWorkbook(book,summary).status,'divergente');
  ws.C11={t:'n',v:values.cnt/100};assert.equal(analyzeWorkbook(book,summary).status,'parcial');
  fields.forEach(([id],i)=>{const row=[11,12,13,14,15,21,22,23,24,25,26,27,28,29,30,31,32][i];ws['C'+row]={t:'n',v:values[id]/100};});
  ws.C17={t:'n',v:values.repasses/100};ws.C34={t:'n',v:values.receitas/100};ws.C36={t:'n',v:values.total/100};
  assert.equal(analyzeWorkbook(book,summary).status,'parcial'); // crédito ainda não preenchido
  ws.C7={t:'n',v:values.credito/100};
  assert.equal(analyzeWorkbook(book,summary).status,'preenchido');
  ws.C7={t:'n',f:'SUM(C17,C34)',v:0};
  assert.equal(analyzeWorkbook(book,summary).status,'conferir'); // fórmula protegida, requer recálculo
  ws.C7={t:'n',v:values.credito/100};
  ws.C17={t:'n',v:999};assert.equal(analyzeWorkbook(book,summary).status,'divergente');
  ws.C17={t:'n',v:values.repasses/100};ws.C34={t:'n',v:values.receitas/100};ws.C36={t:'n',v:values.total/100};
  ws.C7={t:'n',v:999};assert.equal(analyzeWorkbook(book,summary).status,'divergente');
});
test('valida somas previstas pelo PDF sem exigir conteúdo nas células de total',()=>{
  const {book,ws,lines,values}=fixture(),summary=parseSummary(lines.join('\n'));
  ws.C34={t:'n',f:'SUM(C21:C33)',v:0};ws.C36={t:'n',f:'C17+C34',v:0};
  const plan=analyzeWorkbook(book,summary);
  assert.ok(plan.totals.every(t=>t.planned===t.expected));
  assert.deepEqual(validatePlannedTotals(plan.totals).map(t=>t.cents),[values.credito,values.repasses,values.receitas,values.total]);
  assert.throws(()=>validatePlannedTotals(plan.totals.map((t,i)=>i? t:{...t,planned:t.planned+1})),/soma prevista/i);
  fields.forEach(([id],i)=>{const row=[11,12,13,14,15,21,22,23,24,25,26,27,28,29,30,31,32][i];ws['C'+row]={t:'n',v:values[id]/100};});
  const complete=analyzeWorkbook(book,summary);
  assert.equal(complete.status,'conferir');
  assert.equal(complete.writes.length,1);assert.equal(complete.writes[0].kind,'credito');
  ws.C7={t:'n',v:values.credito/100};
  assert.equal(analyzeWorkbook(book,summary).status,'conferir'); // fórmulas são conferidas novamente no Excel
  assert.equal(ws.C34.f,'SUM(C21:C33)');assert.equal(ws.C36.f,'C17+C34');
  ws.C17={t:'n',v:values.repasses/100};ws.C34.v=values.receitas/100;ws.C36.v=values.total/100;
  assert.equal(analyzeWorkbook(book,summary).status,'conferir'); // valores em cache ainda precisam da validação ao vivo no Excel
});
test('os quatro totais previstos fecham em centavos e nenhum é escrito',()=>{
  const {book,lines,values}=fixture(),plan=analyzeWorkbook(book,parseSummary(lines.join('\n')));
  assert.deepEqual(plan.totals.map(t=>[t.id,t.planned,t.expected]),[
    ['credito',values.credito,values.credito],['repasses',values.repasses,values.repasses],
    ['receitas',values.receitas,values.receitas],['total',values.total,values.total]
  ]);
  assert.ok(plan.writes.filter(w=>plan.totals.some(t=>t.address===w.address)).every(w=>w.kind==='credito'));
});
test('teste explícito mostra totais impressos errados e preserva o cálculo dos demonstrativos',async()=>{
  const {book,lines,values}=fixture();
  const bad=lines.map(s=>s.startsWith('VALOR TOTAL DOS RECEITAS')||s.startsWith('TOTAL (REPASSES + RECEITAS)')
    ?s.replace(fmt(values[s.startsWith('VALOR')?'receitas':'total']),fmt(values[s.startsWith('VALOR')?'receitas':'total']+10000)):s);
  assert.throws(()=>parseSummary(bad.join('\n')),/totais do PDF/);
  const summary=parseSummary(bad.join('\n'),{allowInconsistent:true});
  assert.deepEqual(summary.issues.map(i=>[i.id,i.difference]),[['receitas',10000],['total',10000]]);
  const plan=analyzeWorkbook(book,summary);
  assert.equal(plan.status,'divergente-pdf');assert.equal(plan.canTestTotals,true);
  assert.equal(plan.totals.find(t=>t.id==='receitas').planned,values.receitas);
  assert.throws(()=>validatePlannedTotals(plan.totals),/soma prevista/);
  assert.doesNotThrow(()=>validatePlannedTotals(plan.totals,{testTotals:true}));
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-arrec-different-'));
  try{
    const books=path.join(root,'01 - ARRECADAÇÃO'),pdfs=path.join(root,'12 - DEZEMBRO');
    fs.mkdirSync(books);fs.mkdirSync(pdfs);
    const name='12- DEZEMBRO- ARREC.xls',pdf='16.12.2026.pdf';
    XLSX.writeFile(book,path.join(books,name),{bookType:'biff8'});await writePdf(path.join(pdfs,pdf),bad);
    let calls=0;
    const svc=createArrecadacaoService({getFinancialRoot:async()=>root,testDefault:root,writer:async p=>{
      calls++;assert.equal(p.testTotals,true);assert.equal(p.totals.find(t=>t.id==='total').planned,values.total);
      return {backup:'backup'};
    }});
    const preview=await svc.prepare('test',12,name,pdf);
    await assert.rejects(()=>svc.run(preview.token),/disponível/);assert.equal(calls,0);
    const result=await svc.run(preview.token,()=>{},{testTotals:true});
    assert.equal(result.testTotals,true);assert.equal(calls,1);
    const prod=path.join(root,'01 - ARRECADAÇÃO'),prodPdfs=path.join(prod,'Resumo diário de arrecadação','12 - DEZEMBRO');
    fs.mkdirSync(prodPdfs,{recursive:true});
    fs.copyFileSync(path.join(books,name),path.join(prod,name));fs.copyFileSync(path.join(pdfs,pdf),path.join(prodPdfs,pdf));
    const production=await svc.prepare('production',12,name,pdf);
    await assert.rejects(()=>svc.run(production.token,()=>{},{testTotals:true}),/disponível/);
    assert.equal(calls,1);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('compara o PDF com células salvas ou abertas sem alterar a planilha',()=>{
  const {book,ws,lines,values}=fixture(),summary=parseSummary(lines.join('\n'));
  const layout=comparisonLayout(book,summary.date);
  assert.equal(compareValues(layout,summary).status,'missing');
  const live={dateValue:ws[layout.dateCell].v,cells:layout.entries.map(e=>({
    address:e.address,label:e.label,value:values[e.id]/100
  }))};
  assert.equal(compareValues(layout,summary,live).status,'match');
  live.cells[0].value+=0.01;
  const different=compareValues(layout,summary,live);
  assert.equal(different.status,'different');assert.equal(different.items[0].status,'different');
  assert.equal(ws[layout.entries[0].address],undefined);
  assert.throws(()=>compareValues(layout,summary,{...live,dateValue:1}),/data mudou/i);
  assert.throws(()=>compareValues(layout,summary,{...live,cells:[]}),/incompleta/i);
});
test('lista, prepara e impede gravação quando o arquivo muda',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-arrec-test-'));
  try{
    const books=path.join(root,'01 - ARRECADAÇÃO'),pdfs=path.join(root,'12 - DEZEMBRO');
    fs.mkdirSync(books);fs.mkdirSync(pdfs);
    const {book,lines}=fixture(),name='12- DEZEMBRO- ARREC.xls',file=path.join(books,name);
    XLSX.writeFile(book,file,{bookType:'biff8'});const pdf=path.join(pdfs,'16.12.2026.pdf');await writePdf(pdf,lines);
    assert.equal((await pdfSummary(pdf)).date,'2026-12-16');
    let calls=0;
    const svc=createArrecadacaoService({getFinancialRoot:async()=>'',testDefault:root,liveReader:async()=>null,writer:async(plan,emit)=>{
      calls++;assert.equal(plan.writes.length,18);assert.ok(plan.totals.every(t=>t.planned===t.expected));
      emit({stage:'cell',address:'C11'});return {backup:'backup'};
    }});
    const listed=await svc.list('test',12);assert.equal(listed.pdfs[0].status,'pendente');
    const catalog=await svc.catalog('test',12);assert.deepEqual(catalog.pdfs,['16.12.2026.pdf']);
    const comparison=await svc.compare('test',12,name,'16.12.2026.pdf');
    assert.equal(comparison.source,'saved');assert.equal(comparison.status,'missing');
    await assert.rejects(()=>svc.compare('test',12,name,'../16.12.2026.pdf'),/válido/);
    assert.ok((await svc.viewPdf('test',12,'16.12.2026.pdf')).length);
    await assert.rejects(()=>svc.viewPdf('test',12,'../16.12.2026.pdf'),/inválido/);
    const plan=await svc.prepare('test',12,name,'16.12.2026.pdf');
    assert.ok((await svc.readPdf(plan.token)).length);
    fs.appendFileSync(file,Buffer.from([0]));
    await assert.rejects(()=>svc.run(plan.token),/mudaram/);assert.equal(calls,0);
    XLSX.writeFile(book,file,{bookType:'biff8'});
    const fresh=await svc.prepare('test',12,name,'16.12.2026.pdf'),events=[];
    await svc.run(fresh.token,e=>events.push(e));assert.equal(calls,1);assert.equal(events.at(-1).stage,'done');
    fs.copyFileSync(pdf,path.join(pdfs,'duplicado.pdf'));
    await assert.rejects(()=>svc.prepare('test',12,name,'16.12.2026.pdf'),/outro PDF/);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('produção lista originais e compara cada PDF pela data com o Excel aberto',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-arrec-prod-'));
  try{
    const base=path.join(root,'01 - ARRECADAÇÃO'),pdfs=path.join(base,'Resumo diário de arrecadação','12 - DEZEMBRO');
    fs.mkdirSync(pdfs,{recursive:true});
    const {book,ws,lines,values}=fixture(),name='12- DEZEMBRO- ARREC.xls';
    ws.D6={t:'n',v:ws.C6.v+1};ws['!ref']='A1:D45';
    XLSX.writeFile(book,path.join(base,name),{bookType:'biff8'});
    await writePdf(path.join(pdfs,'16.12.pdf'),lines);
    await writePdf(path.join(pdfs,'17.12.pdf'),lines.map(s=>s.replace('16/12/2026','17/12/2026')));
    const original=fs.readFileSync(path.join(base,name));
    const svc=createArrecadacaoService({getFinancialRoot:async()=>root,liveReader:async(file,layout)=>({
      dateValue:layout.column==='C'?ws.C6.v:ws.D6.v,
      cells:layout.entries.map(e=>({address:e.address,label:e.label,value:values[e.id]/100}))
    })});
    assert.deepEqual((await svc.catalog('production',12)).pdfs,['16.12.pdf','17.12.pdf']);
    const first=await svc.compare('production',12,name,'16.12.pdf');
    const second=await svc.compare('production',12,name,'17.12.pdf');
    assert.equal(first.source,'excel');assert.equal(first.status,'match');assert.equal(first.column,'C');
    assert.equal(second.status,'match');assert.equal(second.column,'D');
    assert.deepEqual(fs.readFileSync(path.join(base,name)),original);
    assert.equal(await svc.openBook('production',12,name),path.join(base,name));
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('desfazer usa apenas o último registro confirmado e não ignora gravação incerta',async()=>{
  const {latestUndoJournal}=require('../arrecadacao-service');
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-undo-'));
  try{
    const file=path.join(root,'12- DEZEMBRO- ARREC.xls'),dir=path.join(root,'Atlas_Backups');
    fs.mkdirSync(dir);fs.writeFileSync(file,'workbook');
    const prefix=path.basename(file)+'.atlas-undo.';
    const name=n=>prefix+String(n).padStart(21,'0')+'-'+String(n).padStart(32,'0')+'.json';
    const record={version:1,workbook:path.basename(file),sheet:'ARRECADAÇÃO',cells:[{address:'C11',before:null,afterCents:100}]};
    const put=n=>fs.writeFileSync(path.join(dir,name(n)),JSON.stringify(record));
    const mark=(n,m)=>fs.writeFileSync(path.join(dir,name(n)+'.'+m),'');
    assert.equal(await latestUndoJournal(file),null);
    put(1);mark(1,'ready');
    assert.equal((await latestUndoJournal(file)).name,name(1));
    put(2);await assert.rejects(()=>latestUndoJournal(file),/sem confirmação/);
    mark(2,'aborted');assert.equal((await latestUndoJournal(file)).name,name(1));
    put(3);mark(3,'ready');assert.equal((await latestUndoJournal(file)).name,name(3));
    mark(3,'undone');assert.equal((await latestUndoJournal(file)).name,name(1));
    mark(1,'undone');assert.equal(await latestUndoJournal(file),null);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('selos dos cards distinguem preenchimento salvo, pendência e conferência',()=>{
  const {arrecCardState}=require('../arrecadacao-service');
  const {book,lines,ws,values}=fixture(),summary=parseSummary(lines.join('\n'));
  assert.equal(arrecCardState(null),'no-book');
  assert.equal(arrecCardState(analyzeWorkbook(book,summary)),'pending');
  const positions=[11,12,13,14,15,21,22,23,24,25,26,27,28,29,30,31,32];
  fields.forEach(([id],i)=>{ws['C'+positions[i]]={t:'n',v:values[id]/100};});
  ws.C7={t:'n',v:values.credito/100};
  assert.equal(arrecCardState(analyzeWorkbook(book,summary)),'review');
  for(const [id,row] of [['repasses',17],['receitas',34],['total',36]])ws['C'+row]={t:'n',v:values[id]/100};
  assert.equal(arrecCardState(analyzeWorkbook(book,summary)),'filled');
  const bad={...summary,issues:[{id:'total'}]};
  assert.equal(arrecCardState(analyzeWorkbook(book,bad)),'different');
  ws.C11.v=999;
  assert.equal(arrecCardState(analyzeWorkbook(book,summary)),'different');
});
