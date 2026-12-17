const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {PDFDocument,StandardFonts}=require('pdf-lib');
const XLSX=require('xlsx');
const {DEFAULT_ACCOUNT_SHEETS,worksheetAccountKey,orderMergeGroups}=require('../account-order');
const {analyzeDailyBatch,runDailyMergeBatch,indexAccountPdf,cancelDailyBatch}=require('../bank-automation');

test('reconhece contas com máscara, dígito X e nomes com banco',()=>{
  assert.equal(worksheetAccountKey('Conta 5.262-0 BB'),'52620');
  assert.equal(worksheetAccountKey('Conta 12.818-X'),'12818X');
  assert.equal(worksheetAccountKey('612000-8'),'6120008');
  assert.equal(worksheetAccountKey('Arrecadação 2026'),'');
});
test('segue a posição das abas e sinaliza contas ausentes ou ambíguas',()=>{
  const groups=['61980','52620','99990'].map(accountKey=>({accountKey,documents:[]}));
  const result=orderMergeGroups(groups,['Arrecadação','Conta 5.262-0 BB','Conta 6.198-0 BB']);
  assert.deepEqual(result.groups.map(x=>x.accountKey),['52620','61980','99990']);
  assert.equal(result.issues[0].accountKey,'99990');
  assert.equal(orderMergeGroups([{accountKey:'52620',documents:[]}],
    ['Conta 5.262-0 BB','5.262-0 Itaú']).issues.length,1);
  assert.equal(orderMergeGroups([{accountKey:'52620',documents:[]},{accountKey:'52620',documents:[]}],
    ['Conta 5.262-0 BB']).issues.length,2);
});

async function makePdf(file,account,kind) {
  const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica);
  const page=doc.addPage();
  const lines=kind==='current'?['Extrato de Conta Corrente','Agencia 3793-1','Conta corrente '+account]:
    ['Consultas - Investimentos Fundos - Mensal','Agencia 3793-1','Conta '+account];
  lines.forEach((line,i)=>page.drawText(line,{x:40,y:750-i*24,size:12,font}));
  fs.writeFileSync(file,await doc.save());
}
test('unificação real mantém corrente/aplicação e segue a planilha, independentemente do nome dos PDFs',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-order-'));
  try {
    const workbook=path.join(dir,'mãe.xlsx'),output=path.join(dir,'unificado.pdf');
    const book=XLSX.utils.book_new();
    for(const name of ['Arrecadação','Conta 5.262-0 BB','Conta 6.198-0 BB','Conta 3.700-1 BB'])
      XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['teste']]),name);
    XLSX.writeFile(book,workbook);
    const files=[];
    for(const [name,account,kind] of [['a','6198-0','investment'],['b','5262-0','investment'],['c','6198-0','current'],['z','5262-0','current']]){
      const file=path.join(dir,name+'.pdf');await makePdf(file,account,kind);files.push(file);
    }
    const batch=await analyzeDailyBatch({mode:'merge',pdfPaths:files,workbookPath:workbook,outputPath:output},()=>true);
    assert.deepEqual(batch.mergeIssues,[]);
    assert.deepEqual(batch.sheets.map(x=>x.accountKey),['52620','61980']);
    const result=await runDailyMergeBatch(batch.sessionId);
    assert.deepEqual(result.accepted.map(x=>x.accountKey),['52620','61980']);
    assert.deepEqual(result.previewPairs.map(x=>x.documents.map(d=>d.name)),[['z.pdf','b.pdf'],['c.pdf','a.pdf']]);
    assert.deepEqual((await indexAccountPdf(output)).map(x=>x.accountKey),['52620','61980']);
    assert.deepEqual(XLSX.readFile(workbook,{bookSheets:true}).SheetNames,book.SheetNames);
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});

test('unifica sem planilha usando a ordem padrão do print',async()=>{
  assert.deepEqual(DEFAULT_ACCOUNT_SHEETS.map(worksheetAccountKey),[
    '52620','61980','37001','78980','114367','114758','117463','160008',
    '121177','121592','12818X','6120008','6000134','171123','95389','94897','10956'
  ]);
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-default-order-'));
  try{
    const files=[];
    for(const [name,account,kind] of [
      ['a','6198-0','investment'],['b','5262-0','investment'],
      ['c','6198-0','current'],['z','5262-0','current']
    ]){
      const file=path.join(dir,name+'.pdf');await makePdf(file,account,kind);files.push(file);
    }
    const output=path.join(dir,'unificado.pdf');
    const batch=await analyzeDailyBatch({mode:'merge',pdfPaths:files,outputPath:output},()=>true);
    assert.deepEqual(batch.mergeIssues,[]);
    const result=await runDailyMergeBatch(batch.sessionId);
    assert.deepEqual(result.accepted.map(x=>x.accountKey),['52620','61980']);
    assert.deepEqual((await indexAccountPdf(output)).map(x=>x.accountKey),['52620','61980']);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
