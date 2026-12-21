const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path');
const {PDFDocument,StandardFonts}=require('pdf-lib');
const bank=require('../bank-automation');
const {runDailyPipeline,archiveUnifiedSources}=require('../daily-bank-pipeline');
const {buildBatch,monthName}=require('../daily-bank-watcher');
async function fixture(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-pipeline-'));
  const files=[];
  for(const [kind,lines] of [
    ['corrente',['Extrato de Conta Corrente','Agencia 3793-1','Conta corrente 6198-0','Periodo do extrato de 16/12/2026 ate 16/12/2026']],
    ['aplicação',['Consultas - Investimentos Fundos - Mensal','Agencia 3793-1','Conta 6198-0']]
  ]){
    const doc=await PDFDocument.create(),page=doc.addPage(),font=await doc.embedFont(StandardFonts.Helvetica);
    lines.forEach((line,i)=>page.drawText(line,{x:40,y:750-i*25,size:12,font}));
    const file=path.join(root,kind+'.pdf');fs.writeFileSync(file,await doc.save());
    const stat=fs.statSync(file),info=await bank.inspectDailySource(file);
    files.push({...info,file,size:stat.size,mtimeMs:stat.mtimeMs});
  }
  return {root,files,batch:buildBatch(files),clean:()=>fs.rmSync(root,{recursive:true,force:true})};
}
test('organiza originais antes de unificar e informa etapas e destino',async()=>{
  const f=await fixture(),events=[];let remembered;
  try{
    assert.ok(f.batch);
    const result=await runDailyPipeline({root:f.root,batch:f.batch,bank,emit:e=>events.push(e),remember:r=>{remembered=r;}});
    assert.equal(result.error,undefined);assert.equal(result.moved,2);assert.equal(result.pairs,1);
    assert.equal(path.basename(result.output),'16.12.pdf');
    assert.equal(path.basename(result.sourceFolder),'16.12.2026');
    assert.ok(fs.existsSync(result.output));assert.ok(remembered.mergedPdf);
    assert.ok(f.files.every(x=>!fs.existsSync(x.file)&&fs.existsSync(path.join(result.sourceFolder,path.basename(x.file)))));
    assert.deepEqual([...new Set(events.map(x=>x.stage))],['prepare','move','analyze','merge','complete']);
    const doc=await PDFDocument.load(fs.readFileSync(result.output));assert.equal(doc.getPageCount(),2);
  }finally{f.clean();}
});
test('não move originais se o PDF de destino já existe ou a origem mudou',async()=>{
  const f=await fixture();
  try{
    const month=path.join(f.root,monthName(12));fs.mkdirSync(month);
    const output=path.join(month,'16.12.pdf');fs.writeFileSync(output,'preservar');
    let result=await runDailyPipeline({root:f.root,batch:f.batch,bank});
    assert.ok(result.error);assert.equal(result.moved,0);assert.equal(fs.readFileSync(output,'utf8'),'preservar');
    fs.unlinkSync(output);fs.appendFileSync(f.files[0].file,'alterado');
    result=await runDailyPipeline({root:f.root,batch:f.batch,bank});
    assert.ok(result.error);assert.equal(result.moved,0);assert.ok(f.files.every(x=>fs.existsSync(x.file)));
  }finally{f.clean();}
});
test('falha na unificação mantém os originais na pasta informada',async()=>{
  const f=await fixture(),events=[];
  try{
    const failing={...bank,analyzeDailyBatch:async()=>{throw new Error('Falha de leitura');}};
    const result=await runDailyPipeline({root:f.root,batch:f.batch,bank:failing,emit:e=>events.push(e)});
    assert.equal(result.moved,2);assert.equal(result.error,'Falha de leitura');
    assert.equal(events.at(-1).stage,'error');assert.equal(fs.existsSync(result.output),false);
    assert.equal(fs.readdirSync(result.sourceFolder).length,2);
  }finally{f.clean();}
});
test('unifica corrente sem investimento, sozinha ou junto de um par',async()=>{
  for(const mixed of [false,true]){
    const f=await fixture();
    try{
      let files=[f.files[0]];
      if(mixed){
        const doc=await PDFDocument.create(),page=doc.addPage();
        ['Extrato de Conta Corrente','Agencia 3793-1','Conta corrente 5262-0','Periodo do extrato de 16/12/2026 ate 16/12/2026']
          .forEach((line,i)=>page.drawText(line,{x:40,y:750-i*25}));
        const file=path.join(f.root,'outra-corrente.pdf');fs.writeFileSync(file,await doc.save());
        const stat=fs.statSync(file);files=[...f.files,{...await bank.inspectDailySource(file),file,size:stat.size,mtimeMs:stat.mtimeMs}];
      }
      const batch=buildBatch(files,{allowCurrentOnly:true});
      assert.equal(batch.currentOnly,1);assert.equal(batch.pairs,mixed?1:0);
      const result=await runDailyPipeline({root:f.root,batch,bank});
      assert.equal(result.error,undefined);assert.equal(result.currentOnly,1);assert.equal(result.pairs,mixed?1:0);
      const output=await PDFDocument.load(fs.readFileSync(result.output));
      assert.equal(output.getPageCount(),mixed?3:1);
      const indexed=await bank.indexAccountPdf(result.output);
      assert.equal(indexed.length,mixed?2:1);
      assert.equal(indexed.find(x=>x.accountKey===(mixed?'52620':'61980')).documents.length,1);
      if(mixed)assert.equal(indexed.find(x=>x.accountKey==='61980').documents.length,2);
      assert.ok(fs.existsSync(result.output));
    }finally{f.clean();}
  }
});
test('arquiva originais do lote já unificado em RASCUNHO pela data e marca pastas vazias para confirmação',async()=>{
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-archive-after-merge-')),
    root=path.join(parent,'04 - EXTRATOS - DIÁRIOS'),source=path.join(root,'18.12');
  fs.mkdirSync(source,{recursive:true});
  const originals=[path.join(source,'corrente.pdf'),path.join(source,'investimento.pdf')];
  for(const file of originals)fs.writeFileSync(file,'original '+path.basename(file));
  const month=path.join(root,monthName(12));fs.mkdirSync(month,{recursive:true});
  const output=path.join(root,'18.12-unificado.pdf');fs.writeFileSync(output,'unificado');
  try{
    const result=await archiveUnifiedSources({root,output,date:'2026-12-18',sourcePaths:originals});
    assert.equal(result.moved,2);assert.deepEqual(result.failed,[]);
    assert.equal(result.destination,await fs.promises.realpath(path.join(month,'RASCUNHO','18.12.2026')));
    assert.deepEqual(result.emptyFolders,[await fs.promises.realpath(source)]);
    assert.equal(fs.readdirSync(source).length,0);
    assert.deepEqual(fs.readdirSync(result.destination).sort(),['corrente.pdf','investimento.pdf']);
    assert.equal(fs.readFileSync(output,'utf8'),'unificado');
  }finally{fs.rmSync(parent,{recursive:true,force:true});}
});
test('período corrente com datas diferentes não define data diária',async()=>{
  const f=await fixture();
  try{
    const doc=await PDFDocument.create(),page=doc.addPage();
    ['Conta corrente 6198-0','Periodo do extrato de 15/12/2026 ate 16/12/2026'].forEach((line,i)=>page.drawText(line,{x:30,y:750-i*20}));
    const file=path.join(f.root,'periodo.pdf');fs.writeFileSync(file,await doc.save());
    assert.equal((await bank.inspectDailySource(file)).date,'');
  }finally{f.clean();}
});
