const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path');
const {offerPaths,inspectOffer,acquireOfferLock}=require('../daily-offer-state');
const {createDailyWatcher}=require('../daily-bank-watcher');
function fixture(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-offer-'));
  const file=path.join(root,'corrente.pdf');fs.writeFileSync(file,'original');
  const stat=fs.statSync(file);
  const batch={root,date:'2026-12-16',snapshots:[{file,size:stat.size,mtimeMs:stat.mtimeMs}],extras:[]};
  return {root,file,batch,clean:()=>fs.rmSync(root,{recursive:true,force:true})};
}
test('fecha a oferta quando a origem muda ou o unificado aparece',async()=>{
  const f=fixture();
  try{
    assert.equal((await inspectOffer(f.batch)).state,'ready');
    fs.unlinkSync(f.file);assert.equal((await inspectOffer(f.batch)).state,'changed');
    const {output}=offerPaths(f.batch);fs.mkdirSync(path.dirname(output));fs.writeFileSync(output,'unificado');
    assert.equal((await inspectOffer(f.batch)).state,'completed');
  }finally{f.clean();}
});
test('somente um computador obtém a trava compartilhada e pode liberá-la',async()=>{
  const f=fixture();
  try{
    const releases=await Promise.all([acquireOfferLock(f.batch),acquireOfferLock(f.batch)]);
    assert.equal(releases.filter(Boolean).length,1);
    assert.equal((await inspectOffer(f.batch)).state,'busy');
    await releases.find(Boolean)();
    assert.equal((await inspectOffer(f.batch)).state,'ready');
    const release=await acquireOfferLock(f.batch);assert.ok(release);await release();
  }finally{f.clean();}
});
test('aviso invalidado pode ser oferecido novamente após a pasta voltar',async()=>{
  const f=fixture();let offers=0;
  const other=path.join(f.root,'investimento.pdf');fs.writeFileSync(other,'aplicacao');
  try{
    const watcher=createDailyWatcher({root:f.root,manualDelayMs:0,inspect:async file=>
      file===f.file?{accountKey:'1',kind:'corrente',date:'2026-12-16'}:{accountKey:'1',kind:'aplicação'},
      onOffer:async()=>{offers++;return 'invalidated';}});
    await watcher.scan({manual:true});await watcher.scan({manual:true});assert.equal(offers,2);
  }finally{f.clean();}
});
test('metadados indisponíveis de PDF não selecionado não bloqueiam a oferta válida',async()=>{
  const f=fixture();
  try{
    f.batch.discovery=[{file:f.file}];
    assert.equal((await inspectOffer(f.batch)).state,'ready');
    f.batch.snapshots[0].size=0;
    assert.equal((await inspectOffer(f.batch)).state,'changed');
  }finally{f.clean();}
});
test('falha ao abrir aviso é informada e a detecção tenta novamente',async()=>{
  const f=fixture();let time=Date.now(),offers=0;
  fs.writeFileSync(path.join(f.root,'investimento.pdf'),'aplicação');
  try{
    const watcher=createDailyWatcher({root:f.root,quietMs:0,now:()=>new Date(time),
      inspect:async file=>file===f.file?{accountKey:'61980',kind:'corrente',date:'2026-12-16'}:{accountKey:'61980',kind:'aplicação'},
      onOffer:async()=>{offers++;if(offers===1)throw Error('rede indisponível');return 'dismissed';}});
    const first=await watcher.scan();assert.match(first.message,/rede indisponível/);
    time+=16000;await watcher.scan();assert.equal(offers,2);
    time+=16000;await watcher.scan();assert.equal(offers,2);
  }finally{f.clean();}
});
test('verificar agora não fica preso enquanto o aviso aguarda resposta',async()=>{
  const f=fixture();let finish;
  fs.writeFileSync(path.join(f.root,'investimento.pdf'),'aplicação');
  try{
    const watcher=createDailyWatcher({root:f.root,quietMs:0,
      inspect:async file=>file===f.file?{accountKey:'61980',kind:'corrente',date:'2026-12-16'}:{accountKey:'61980',kind:'aplicação'},
      onOffer:()=>new Promise(resolve=>{finish=resolve;})});
    const scan=watcher.scan();
    for(let i=0;!finish&&i<100;i++)await new Promise(r=>setTimeout(r,5));
    assert.ok(finish);
    const status=await watcher.retry();assert.equal(status.state,'ready');
    finish('dismissed');await scan;
  }finally{if(finish)finish('dismissed');f.clean();}
});
