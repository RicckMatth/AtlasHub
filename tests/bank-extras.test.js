const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path');
const {PDFDocument}=require('pdf-lib');
const bank=require('../bank-automation');
const {classifyOtherDocument,moveBlockedDocuments}=require('../bank-extras');
const {buildBatch}=require('../daily-bank-watcher');
const {runDailyPipeline}=require('../daily-bank-pipeline');
test('classifica apenas documentos com evidência clara e sem sinais de extrato',()=>{
  assert.equal(classifyOtherDocument(['BOLETO BANCÁRIO\nBeneficiário\nLinha digitável']),'boleto bancário');
  assert.equal(classifyOtherDocument(['DANFE\nChave de acesso']),'nota fiscal');
  assert.equal(classifyOtherDocument(['Boleto bancário\nBeneficiário\nConta corrente 6198-0']),'');
  assert.equal(classifyOtherDocument(['Documento sem identificação']),'');
  assert.equal(classifyOtherDocument(['Comprovante de pagamento']), '');
});
test('move excedente verificado sem sobrescrever arquivo existente',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-block-'));
  try{
    const source=path.join(root,'boleto.pdf'),dest=path.join(root,'12 - DEZEMBRO','BLOQUEIO');
    fs.mkdirSync(dest,{recursive:true});fs.writeFileSync(source,'novo');fs.writeFileSync(path.join(dest,'boleto.pdf'),'antigo');
    const stat=fs.statSync(source),item={file:source,size:stat.size,mtimeMs:stat.mtimeMs,reason:'boleto bancário'};
    const [result]=await moveBlockedDocuments(root,[item]);
    assert.equal(result.moved,true);assert.equal(path.basename(result.destination),'boleto (1).pdf');
    assert.equal(fs.existsSync(source),false);assert.equal(fs.readFileSync(path.join(dest,'boleto.pdf'),'utf8'),'antigo');
    const other=path.join(root,'outro.pdf');fs.writeFileSync(other,'alterado');
    const [failed]=await moveBlockedDocuments(root,[{...item,file:other,size:0}]);
    assert.equal(failed.moved,false);assert.ok(fs.existsSync(other));
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('rotina diária separa documento identificado e unifica somente os pares',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-block-flow-'));
  try{
    const docs=[];
    for(const [name,lines] of [
      ['corrente',['Extrato de Conta Corrente','Conta corrente 6198-0','Periodo do extrato de 16/12/2026 ate 16/12/2026']],
      ['aplicacao',['Consultas - Investimentos Fundos - Mensal','Conta 6198-0']],
      ['boleto',['Boleto bancario','Beneficiario','Linha digitavel']]
    ]){
      const doc=await PDFDocument.create(),page=doc.addPage();
      lines.forEach((line,i)=>page.drawText(line,{x:40,y:750-i*25}));
      const file=path.join(root,name+'.pdf');fs.writeFileSync(file,await doc.save());
      const stat=fs.statSync(file),info=await bank.inspectDailySource(file);
      docs.push({...info,file,size:stat.size,mtimeMs:stat.mtimeMs});
    }
    const batch=buildBatch(docs);assert.equal(batch.extras.length,1);assert.equal(batch.files.length,2);
    const result=await runDailyPipeline({root,batch,bank});
    assert.equal(result.error,undefined);assert.equal(result.blocked[0].moved,true);
    assert.equal(result.blocked[0].name,'boleto.pdf');assert.equal(result.pairs,1);
    assert.equal((await PDFDocument.load(fs.readFileSync(result.output))).getPageCount(),2);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('seleciona pares da mesma conta e agência e separa órfãos, duplicatas e outros dias',()=>{
  const base={accountKey:'61980',agencyKey:'37931',date:'2026-12-16'};
  const files=[
    {...base,file:'corrente-antiga.pdf',kind:'corrente',mtimeMs:1},
    {...base,file:'corrente-nova.pdf',kind:'corrente',mtimeMs:2},
    {...base,file:'aplicacao.pdf',kind:'aplicação'},
    {...base,file:'orfao.pdf',kind:'aplicação',accountKey:'123'},
    {...base,file:'outro-dia.pdf',kind:'corrente',date:'2026-12-15'},
    {file:'sem-identificacao.pdf',kind:'desconhecido'}
  ];
  const plan=buildBatch(files);
  assert.equal(plan.pairs,1);
  assert.deepEqual(plan.files,['corrente-nova.pdf','aplicacao.pdf']);
  assert.equal(plan.extras.length,4);
  assert.equal(buildBatch([files[0],files[3]]),null);
});
