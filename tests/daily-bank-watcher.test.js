const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path');
const {monthName,validDate,isLooseName,buildBatch,archiveRootForOutput,archiveSources,createDailyWatcher,fingerprint}=require('../daily-bank-watcher');
function fixture(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-daily-'));
  const month=path.join(root,monthName(12)),draft=path.join(month,'RASCUNHO'),day=path.join(draft,'16.12.2026');
  fs.mkdirSync(day,{recursive:true});
  const current=path.join(root,'conta.pdf'),investment=path.join(root,'aplicacao.pdf'),output=path.join(month,'16.12.pdf');
  for(const file of [current,investment,output])fs.writeFileSync(file,'PDF '+path.basename(file));
  return {root,month,draft,day,current,investment,output,clean:()=>fs.rmSync(root,{recursive:true,force:true})};
}
test('identifica somente pares completos de uma data e ignora unificados',()=>{
  assert.equal(validDate('2026-02-30'),false);assert.equal(validDate('2026-12-16'),true);
  assert.equal(isLooseName('16.12.pdf'),false);assert.equal(isLooseName('Extratos_Unificados.pdf'),false);
  assert.equal(isLooseName('00914122026 (1).pdf'),true);
  const a={file:'/a.pdf',size:1,mtimeMs:1,accountKey:'61980',kind:'corrente',date:'2026-12-16',agencyKey:'37931'};
  const b={...a,file:'/b.pdf',kind:'aplicação',date:''};
  assert.equal(buildBatch([a]),null);assert.equal(buildBatch([a,b]).pairs,1);
  assert.equal(buildBatch([a,b,{...b,file:'/c.pdf'}]).extras.length,1);
  assert.equal(buildBatch([a,{...b,agencyKey:'123'}]),null);
  assert.equal(fingerprint([a,b]),fingerprint([b,a]));
});
test('monitor aguarda estabilidade e não repete uma oferta recusada',async()=>{
  const f=fixture();let clock=new Date(2026,11,16,9),offers=[];
  try{
    const monitor=createDailyWatcher({root:f.root,now:()=>clock,quietMs:1000,manualDelayMs:0,
      inspect:async file=>file===f.current?{accountKey:'1',kind:'corrente',date:'2026-12-16'}:
        file===f.investment?{accountKey:'1',kind:'aplicação'}:null,
      onOffer:async batch=>{offers.push(batch);return false;}});
    await monitor.scan();assert.equal(offers.length,0);
    clock=new Date(clock.getTime()+1500);await monitor.scan();assert.equal(offers.length,1);
    await monitor.scan();assert.equal(offers.length,1);
    await monitor.retry();assert.equal(offers.length,2);
    monitor.setEnabled(false);assert.equal(monitor.getStatus().enabled,false);
  }finally{f.clean();}
});
test('arquiva somente origens verificadas sem sobrescrever ou perder arquivos',async()=>{
  const f=fixture();
  try{
    assert.equal(archiveRootForOutput(f.root,f.output),f.draft);
    assert.equal(archiveRootForOutput(f.root,path.join(f.root,'fora.pdf')),'');
    const files=[f.current,f.investment].map(file=>{const s=fs.statSync(file);return {file,size:s.size,mtimeMs:s.mtimeMs};});
    fs.writeFileSync(path.join(f.day,path.basename(f.investment)),'original existente');
    const result=await archiveSources(f.root,f.output,files,f.day);
    assert.equal(result[0].moved,true);assert.equal(result[1].moved,false);
    assert.equal(fs.existsSync(f.current),false);assert.equal(fs.existsSync(f.investment),true);
    assert.equal(fs.readFileSync(path.join(f.day,path.basename(f.investment)),'utf8'),'original existente');
    await assert.rejects(archiveSources(f.root,f.output,files,f.root));
    const changed=await archiveSources(f.root,f.output,[{...files[1],size:0}],f.day);
    assert.equal(changed[0].moved,false);
  }finally{f.clean();}
});
test('verificação manual relê PDFs imediatamente após uma amostra estável, mesmo com cache',async()=>{
  const f=fixture();let clock=new Date(2026,11,16,9),reads=0,offers=[];
  try{
    const monitor=createDailyWatcher({root:f.root,now:()=>clock,quietMs:60000,manualDelayMs:0,
      inspect:async file=>{reads++;return file===f.current?{accountKey:'1',kind:'corrente',date:'2026-12-16'}:
        {accountKey:'1',kind:'aplicação'};},onOffer:async b=>offers.push(b)});
    await monitor.scan();assert.equal(reads,0);
    await monitor.retry();assert.equal(offers.length,1);assert.equal(reads,2);
    await monitor.retry();assert.equal(offers.length,2);assert.equal(reads,4);
  }finally{f.clean();}
});
test('verificação manual não oferece arquivo que mudou durante a amostra',async()=>{
  const f=fixture();let offers=0;
  try{
    const monitor=createDailyWatcher({root:f.root,wait:async()=>fs.appendFileSync(f.current,'gravando'),
      inspect:async file=>file===f.current?{accountKey:'1',kind:'corrente',date:'2026-12-16'}:
        {accountKey:'1',kind:'aplicação'},onOffer:async()=>offers++});
    const state=await monitor.retry();assert.equal(state.state,'waiting');assert.equal(offers,0);
  }finally{f.clean();}
});
test('reconhece originais com nome de data e ignora unificado pelo conteúdo',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-dated-'));let batch;
  const current=path.join(root,'16.12.pdf'),investment=path.join(root,'17.12.pdf'),unified=path.join(root,'18.12.pdf');
  try{
    for(const file of [current,investment,unified])fs.writeFileSync(file,'conteudo');
    const monitor=createDailyWatcher({root,manualDelayMs:0,inspect:async(file,options)=>{
      assert.equal(options.full,true);
      return file===current?{accountKey:'1',kind:'corrente',date:'2026-12-16'}:
        file===investment?{accountKey:'1',kind:'aplicação'}:{kind:'ignorar'};
    },onOffer:async b=>{batch=b;}});
    await monitor.retry();assert.equal(batch.pairs,1);assert.equal(batch.extras.length,0);
    assert.ok(batch.snapshots.every(x=>x.identifiedOriginal));
    const dest=path.join(root,'12 - DEZEMBRO','RASCUNHO','16.12.2026');
    fs.mkdirSync(dest,{recursive:true});
    const result=await archiveSources(root,path.join(root,'12 - DEZEMBRO','16.12.pdf'),batch.snapshots,dest);
    assert.ok(result.every(x=>x.moved));assert.ok(fs.existsSync(unified));
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('detecção automática reconhece arquivos novos sem esperar um clique',async()=>{
  const f=fixture();let clock=new Date(2026,11,16,9),offers=[];
  try{
    const monitor=createDailyWatcher({root:f.root,now:()=>clock,quietMs:12000,pairGraceMs:25000,
      inspect:async file=>file===f.current?{accountKey:'1',kind:'corrente',date:'2026-12-16'}:
        {accountKey:'1',kind:'aplicação'},onOffer:async b=>offers.push(b)});
    await monitor.scan();clock=new Date(clock.getTime()+12001);
    await monitor.scan();assert.equal(offers.length,1);
    fs.appendFileSync(f.current,' nova versão');
    await monitor.scan();assert.equal(offers.length,1);
    clock=new Date(clock.getTime()+12001);await monitor.scan();assert.equal(offers.length,2);
  }finally{f.clean();}
});
test('aguarda contrapartes enquanto novos extratos podem chegar',async()=>{
  const f=fixture();let clock=new Date(2026,11,16,9),offers=[];
  const extra=path.join(f.root,'outro.pdf');fs.writeFileSync(extra,'extrato');
  try{
    const monitor=createDailyWatcher({root:f.root,now:()=>clock,quietMs:1000,pairGraceMs:5000,
      inspect:async file=>file===f.current?{accountKey:'1',kind:'corrente',date:'2026-12-16'}:
        file===f.investment?{accountKey:'1',kind:'aplicação'}:{accountKey:'2',kind:'corrente',date:'2026-12-16'},
      onOffer:async b=>offers.push(b)});
    await monitor.scan();clock=new Date(clock.getTime()+1100);await monitor.scan();assert.equal(offers.length,0);
    clock=new Date(clock.getTime()+4000);await monitor.scan();assert.equal(offers.length,1);
    assert.equal(offers[0].extras.length,0);assert.equal(offers[0].currentOnly,1);assert.equal(offers[0].files.length,3);
  }finally{f.clean();}
});
test('arquivo inacessível não impede pares estáveis após tolerância e fica fora do lote',async()=>{
  const f=fixture();let clock=new Date(2026,11,16,9),batch;
  const locked=path.join(f.root,'bloqueado.pdf');fs.writeFileSync(locked,'ocupado');
  try{
    const monitor=createDailyWatcher({root:f.root,now:()=>clock,quietMs:1000,pairGraceMs:2000,
      inspect:async file=>{if(file===locked)throw Object.assign(new Error('Acesso negado'),{code:'EACCES'});
        return file===f.current?{accountKey:'1',kind:'corrente',date:'2026-12-16'}:{accountKey:'1',kind:'aplicação'};},
      onOffer:async b=>{batch=b;}});
    await monitor.scan();clock=new Date(clock.getTime()+1100);await monitor.scan();assert.equal(batch,undefined);
    clock=new Date(clock.getTime()+1000);await monitor.scan();
    assert.equal(batch.unreadableCount,1);assert.equal(batch.files.includes(locked),false);
    assert.equal(batch.extras.some(x=>x.file===locked),false);assert.ok(fs.existsSync(locked));
  }finally{f.clean();}
});
