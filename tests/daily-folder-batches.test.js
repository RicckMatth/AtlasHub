const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
const {PDFDocument,StandardFonts}=require('pdf-lib');
const {buildFolderBatches,incomingDayDirectories}=require('../daily-folder-batches');
const {createDailyWatcher,isIncomingSource}=require('../daily-bank-watcher');
const bank=require('../bank-automation');
const {runDailyPipeline,archiveExistingBatch}=require('../daily-bank-pipeline');
function record(file,kind,date='',accountKey='61980'){
  return {file,kind,date,accountKey,agencyKey:'37931',size:1,mtimeMs:1};
}
test('investimento mensal em pasta errada acompanha a corrente mais recente da conta',()=>{
  const files=[record('/17.12/c.pdf','corrente','2026-12-17'),record('/18.12/c.pdf','corrente','2026-12-18'),record('/17.12/i.pdf','aplicação')];
  const {plans,pending}=buildFolderBatches(files);
  assert.equal(plans.length,2);assert.equal(plans[0].date,'2026-12-18');
  assert.deepEqual(plans[0].inferred,['61980']);assert.equal(plans[0].files[1],'/17.12/i.pdf');
  assert.equal(plans[1].date,'2026-12-17');assert.equal(plans[1].currentOnly,1);
  assert.equal(plans[1].files.length,1);assert.equal(pending.length,0);
});
test('informa as origens completas de todos os grupos, inclusive pendentes e pastas com nomes iguais',()=>{
  const files=[
    record('/financeiro/17.12/c.pdf','corrente','2026-12-17'),
    record('/financeiro/extratos/18.12/c.pdf','corrente','2026-12-18'),
    record('/financeiro/18.12/i.pdf','aplicação'),
    record('/financeiro/17.12/extra.pdf','aplicação','','37001')
  ];
  const {plans,groups}=buildFolderBatches(files);
  assert.equal(plans[0].groups.length,3);
  const selected=groups.find(g=>g.date==='2026-12-18');
  assert.deepEqual(selected.documents.map(d=>d.folder),['/financeiro/extratos/18.12','/financeiro/18.12']);
  assert.equal(selected.documents[1].inferred,true);
  assert.equal(groups.find(g=>g.date==='2026-12-17').state,'ready');
  assert.equal(groups.find(g=>g.state==='unassigned').documents[0].name,'extra.pdf');
});
test('não reutiliza investimento, não escolhe duplicados e respeita data explícita',()=>{
  const c=record('/c','corrente','2026-12-18'),a=record('/a','aplicação'),b=record('/b','aplicação');
  assert.equal(buildFolderBatches([c,a,b]).plans.length,0);
  const different=buildFolderBatches([c,{...a,date:'2026-12-17'}]);
  assert.equal(different.plans[0].currentOnly,1);
  assert.equal(different.groups.find(g=>g.state==='unassigned').documents[0].name,'a');
  assert.equal(buildFolderBatches([c,{...a,referenceMonth:'2026-11'}]).plans[0].currentOnly,1);
  assert.equal(buildFolderBatches([c,{...c,file:'/other',date:'2026-12-19',accountKey:'1230'},a]).plans.some(p=>p.date==='2026-12-19'),false);
  assert.equal(buildFolderBatches([c,{...c,file:'/c2'},a]).plans.length,0);
});
async function pdf(file,lines){
  const doc=await PDFDocument.create(),page=doc.addPage(),font=await doc.embedFont(StandardFonts.Helvetica);
  lines.forEach((line,i)=>page.drawText(line,{x:40,y:750-i*25,size:12,font}));
  fs.writeFileSync(file,await doc.save());
}
async function fixture(){
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-folders-'));
  const root=path.join(parent,'04 - EXTRATOS - DIÁRIOS');fs.mkdirSync(root);
  const d17=path.join(parent,'17.12'),d18=path.join(root,'18.12');fs.mkdirSync(d17);fs.mkdirSync(d18);
  const files=[];
  for(const [dir,name,lines] of [
    [d17,'c.pdf',['Extrato de Conta Corrente','Agencia 3793-1','Conta corrente 6198-0','Periodo do extrato 17/12/2026 ate 17/12/2026']],
    [d18,'c.pdf',['Extrato de Conta Corrente','Agencia 3793-1','Conta corrente 6198-0','Periodo do extrato 18/12/2026 ate 18/12/2026']],
    [d17,'i.pdf',['Consultas - Investimentos Fundos - Mensal','Agencia 3793-1','Conta 6198-0']]
  ]){
    const file=path.join(dir,name);await pdf(file,lines);const stat=fs.statSync(file);
    files.push({...await bank.inspectDailySource(file,{full:true}),file,size:stat.size,mtimeMs:stat.mtimeMs});
  }
  return {parent,root,files,clean:()=>fs.rmSync(parent,{recursive:true,force:true})};
}
test('descobre pastas no financeiro e no diretório diário e oferece o lote por conteúdo',async()=>{
  const f=await fixture();try{
    assert.equal((await incomingDayDirectories(f.root)).length,2);
    assert.ok(isIncomingSource(f.root,f.files[2].file,true));
    assert.equal(isIncomingSource(f.root,f.files[2].file,false),false);
    const offers=[];
    const w=createDailyWatcher({root:f.root,inspect:bank.inspectDailySource,onOffer:async b=>offers.push(b),quietMs:0,manualDelayMs:0,wait:async()=>{}});
    await w.scan({manual:true});assert.equal(offers.length,1);assert.equal(offers[0].date,'2026-12-18');
    const result=await runDailyPipeline({root:f.root,batch:offers[0],bank});
    assert.equal(result.error,undefined);assert.equal(result.moved,2);
    assert.deepEqual(result.emptyFolders,[await fs.promises.realpath(path.join(f.root,'18.12'))]);
    assert.ok(fs.existsSync(path.join(result.sourceFolder,'6198-0 - conta investimento.pdf')));
    assert.ok(fs.existsSync(f.files[0].file));
  }finally{f.clean();}
});
test('confere o conteúdo do unificado antes de arquivar sem sobrescrevê-lo',async()=>{
  const f=await fixture();try{
    const batch=buildFolderBatches(f.files).plans[0];
    const month=path.join(f.root,'12 - DEZEMBRO');fs.mkdirSync(month);
    const output=path.join(month,'18.12.pdf');
    const {PDFDocument}=require('pdf-lib'),merged=await PDFDocument.create();
    for(const file of batch.files){const source=await PDFDocument.load(fs.readFileSync(file));for(const p of await merged.copyPages(source,source.getPageIndices()))merged.addPage(p);}
    fs.writeFileSync(output,await merged.save());const stat=fs.statSync(output);
    assert.equal(await bank.verifyExistingMerge(output,batch.files),true);
    const before=fs.readFileSync(output);
    const bad=await archiveExistingBatch({root:f.root,batch:{...batch,archiveOnly:true,outputSnapshot:{size:stat.size+1,mtimeMs:stat.mtimeMs}},bank});
    assert.ok(bad.error);assert.equal(bad.moved,0);
    const result=await archiveExistingBatch({root:f.root,batch:{...batch,archiveOnly:true,outputSnapshot:{size:stat.size,mtimeMs:stat.mtimeMs}},bank});
    assert.equal(result.error,undefined);assert.equal(result.moved,2);assert.deepEqual(fs.readFileSync(output),before);
    assert.ok(fs.existsSync(f.files[0].file));
  }finally{f.clean();}
});
