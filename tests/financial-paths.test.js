const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
const {DEFAULT_FINANCE_ROOT,KNOWN_UNC_ROOT,rootCandidates,createFinancialPaths}=require('../financial-paths');
const {createDailyWatcher}=require('../daily-bank-watcher');
test('prioriza I: e usa G: quando a pasta financeira está lá',async()=>{
  assert.match(DEFAULT_FINANCE_ROOT,/^I:/);
  const seen=[],legacy=DEFAULT_FINANCE_ROOT.replace(/^I:/,'G:');
  const resolver=createFinancialPaths({platform:'win32',probe:async p=>{seen.push(p);return p===legacy;},driveRoots:async()=>[]});
  assert.equal(await resolver.resolve(),legacy);assert.deepEqual(seen,[DEFAULT_FINANCE_ROOT,legacy]);
});
test('descobre compartilhamentos e unidades adicionais e permite caminho escolhido',async()=>{
  const other=String.raw`I:\DICOF\Financeiro 2026`,unc=String.raw`\\servidor\share\DICOF\Financeiro 2026`;
  assert.ok(rootCandidates([String.raw`\\servidor\share`],path.win32).includes(unc));
  const resolver=createFinancialPaths({platform:'win32',probe:async p=>p===unc,driveRoots:async()=>[String.raw`\\servidor\share`],paths:path.win32});
  assert.equal(await resolver.resolve(),unc);
  let chosen=other;
  const custom=createFinancialPaths({configured:()=>chosen,platform:'win32',probe:async p=>p===chosen});
  assert.equal(await custom.resolve(),other);chosen=unc;custom.invalidate();assert.equal(await custom.resolve(),unc);
});
test('pasta escolhida offline não é substituída silenciosamente',async()=>{
  const resolver=createFinancialPaths({configured:()=>'/offline',platform:'win32',probe:async p=>p===DEFAULT_FINANCE_ROOT});
  assert.equal(await resolver.resolve(),'');
});
test('monitor acompanha pasta real e limpa resultados quando vazia ou desconectada',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-roots-'));let current=root,offers=0;
  try{
    const watcher=createDailyWatcher({getRoot:async()=>current,inspect:async()=>({}),onOffer:async()=>offers++,quietMs:0,manualDelayMs:0});
    assert.equal((await watcher.scan()).count,0);current='';
    const state=await watcher.scan({manual:true});assert.equal(state.state,'unavailable');assert.equal(offers,0);
    current=root;assert.equal((await watcher.scan()).count,0);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
