const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path');
const {localDay,scopesFor,accepts,mergeScope,createWorkActivity}=require('../work-activity');

test('monitoramento limita os tipos e pastas e ignora temporários',()=>{
  const scopes=scopesFor('/financeiro');
  assert.equal(scopes.length,27);
  assert.ok(scopes.some(s=>s.folder===path.join('/financeiro','01 - ARRECADAÇÃO','Resumo diário de arrecadação','12 - DEZEMBRO')));
  assert.equal(accepts(scopes[0],'12 - DEZEMBRO.xls'),true);
  assert.equal(accepts(scopes[0],'~$planilha.xls'),false);
  assert.equal(accepts(scopes[2],'extrato.PDF'),true);
  assert.equal(accepts(scopes[2],'planilha.xlsx'),false);
  assert.equal(localDay(new Date(2026,11,22,12)),'2026-12-22');
});

test('a primeira leitura não gera alertas e mudanças posteriores são identificadas',()=>{
  const a={path:'/a.pdf',modified:1,size:2},b={path:'/b.pdf',modified:2,size:3};
  assert.deepEqual(mergeScope(undefined,{'/a.pdf':a},'agora'),[]);
  const events=mergeScope({'/a.pdf':a},{'/a.pdf':{...a,size:5},'/b.pdf':b},'agora');
  assert.deepEqual(events.map(e=>e.type),['modified','new']);
  assert.notEqual(events[0].id,events[1].id);
});

test('persiste uso e alertas, mantém leitura anterior sem acesso e limpa ao trocar raiz',async t=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-activity-'));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  let root=path.join(temp,'financeiro'),now=new Date(2026,11,22,12);
  const storeFile=path.join(temp,'activity.json');
  fs.mkdirSync(root);
  const pdfFolder=path.join(root,'01 - ARRECADAÇÃO','Resumo diário de arrecadação','12 - DEZEMBRO');
  fs.mkdirSync(pdfFolder,{recursive:true});
  const first=path.join(pdfFolder,'21.12.pdf'),second=path.join(pdfFolder,'22.12.pdf');
  fs.writeFileSync(first,'um');
  const options={storeFile,getRoot:async()=>root,clock:()=>now};
  const service=createWorkActivity(options);
  let s=await service.scan();assert.equal(s.events.length,0);assert.equal(s.available,true);
  fs.writeFileSync(second,'dois');now=new Date(2026,11,22,13);
  s=await service.scan();assert.equal(s.events.length,1);assert.equal(s.events[0].type,'new');
  assert.equal(service.resolveIndexed(second),second);
  assert.throws(()=>service.resolveIndexed(path.join(temp,'outro.pdf')));
  service.recordOpen(second);service.recordOpen(second);
  s=service.acknowledge(s.events[0].id);assert.equal(s.events[0].read,true);assert.equal(s.usage[0].count,2);
  service.setReconciliation(12,[{name:'22.12.pdf',date:'2026-12-22',cardState:'filled'}]);
  const restored=createWorkActivity(options);assert.equal(restored.snapshot().usage[0].count,2);
  assert.equal(restored.snapshot().reconciliation['12'].pdfs[0].state,'filled');
  root='';s=await restored.scan();assert.equal(s.available,false);assert.equal(s.events.length,1);
  root=path.join(temp,'outra');fs.mkdirSync(root);
  s=await restored.scan();assert.equal(s.events.length,0);assert.deepEqual(s.reconciliation,{});
});
