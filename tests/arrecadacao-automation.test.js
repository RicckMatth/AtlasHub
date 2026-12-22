const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
const XLSX=require('xlsx'),{PDFDocument,StandardFonts}=require('pdf-lib');
const {fields,controls,parseMoney,parseSummary,analyzeWorkbook,validatePlannedTotals,pdfSummary,readWorkbook}=require('../arrecadacao-reconcile');
const {createArrecadacaoService}=require('../arrecadacao-service');
const fmt=n=>(n/100).toFixed(2).replace('.',',');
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
  assert.match(script, /Get-WorkbookPathVariants/);
  assert.match(script, /EnumNetworkDrives/);
  assert.match(script, /\$attachedWorkbook\s*=\s*\$true/);
  assert.match(script, /Get-AtlasRunningExcelObjects/);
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
test('lista, prepara e impede gravação quando o arquivo muda',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-arrec-test-'));
  try{
    const books=path.join(root,'01 - ARRECADAÇÃO'),pdfs=path.join(root,'12 - DEZEMBRO');
    fs.mkdirSync(books);fs.mkdirSync(pdfs);
    const {book,lines}=fixture(),name='12- DEZEMBRO- ARREC.xls',file=path.join(books,name);
    XLSX.writeFile(book,file,{bookType:'biff8'});const pdf=path.join(pdfs,'16.12.2026.pdf');await writePdf(pdf,lines);
    assert.equal((await pdfSummary(pdf)).date,'2026-12-16');
    let calls=0;
    const svc=createArrecadacaoService({getFinancialRoot:async()=>'',testDefault:root,writer:async(plan,emit)=>{
      calls++;assert.equal(plan.writes.length,18);assert.ok(plan.totals.every(t=>t.planned===t.expected));
      emit({stage:'cell',address:'C11'});return {backup:'backup'};
    }});
    const listed=await svc.list('test',12);assert.equal(listed.pdfs[0].status,'pendente');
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
