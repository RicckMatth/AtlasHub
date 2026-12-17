const test=require('node:test'),assert=require('node:assert/strict');
const {createGuidance,matchesBalance,sectionFocus}=require('../excel-guidance');
const {findGrossGuidance,findBalanceGuidance}=require('../bank-automation');
function setup(){
  let time=10000,callback=null,clipboard=[],messages=[];
  const controller=createGuidance({now:()=>time,writeClipboard:x=>clipboard.push(x),
    setTimer:fn=>{callback=fn;return 1},clearTimer:()=>{callback=null}});
  const entry={settings:{workbook:'/dados/mes.xlsx',pdf:'/dados/extrato.pdf'},
    state:{status:'matched',sheet:'Conta 123-4',index:0},
    pairs:[{grossGuidance:{pageOffset:1,raw:'393.916,73',value:393916.73}}],
    win:{isDestroyed:()=>false,webContents:{send:(c,d)=>messages.push([c,d])}}};
  const event={workbook:'/dados/mes.xlsx',sheet:'Conta 123-4',row:61,column:6,scrollRow:45,investmentRow:54,target:true,foreground:true,at:time};
  controller.update(entry,{...event,row:60,column:5,target:false});messages.length=0;
  return {controller,entry,event,clipboard,messages,advance:ms=>time+=ms,fire:()=>{const fn=callback;callback=null;fn?.()},pending:()=>Boolean(callback),time:()=>time};
}
test('localiza apenas rendimento bruto inequívoco na aplicação',()=>{
  const doc={startPage:2,pageCount:2};
  assert.equal(findGrossGuidance(['','Rendimento Bruto (+) 393.916,73',''],doc).raw,'393.916,73');
  assert.equal(findGrossGuidance(['','Rendimento Bruto (+) 1,00','Rendimento Bruto (+) 2,00'],doc),null);
  assert.equal(findGrossGuidance(['','Rendimento Líquido 1,00',''],doc),null);
});
test('copia imediatamente o valor selecionado e não repete a cópia a cada leitura',()=>{
  const s=setup();s.controller.update(s.entry,s.event);
  assert.equal(s.messages[0][1].focus,'investment');
  assert.deepEqual(s.clipboard,['393.916,73']);
  assert.equal(s.messages.at(-1)[0],'account-viewer-copied');
  s.controller.update(s.entry,{...s.event,at:s.time()});assert.equal(s.clipboard.length,1);
});
test('não copia sem seleção válida ou com Excel fora de foco',()=>{
  const s=setup();s.controller.update(s.entry,{...s.event,target:false});
  s.controller.update(s.entry,{...s.event,foreground:false});assert.deepEqual(s.clipboard,[]);
  s.controller.update(s.entry,{...s.event,column:5,target:false});
  s.controller.update(s.entry,s.event);s.controller.update(s.entry,{...s.event,column:5,target:false});
  s.controller.update(s.entry,s.event);assert.equal(s.clipboard.length,2);
});
test('não copia uma célula que já estava selecionada ao iniciar a consulta',()=>{
  const s=setup();s.controller.reset(s.entry);s.controller.update(s.entry,s.event);
  s.controller.update(s.entry,s.event);assert.deepEqual(s.clipboard,[]);
});
test('identifica os saldos por rótulo e descarta valores ambíguos',()=>{
  const doc={startPage:2,pageCount:2};
  const values=findBalanceGuidance(['','Saldo Atual = 114.260.188,37\nDisponível p/ Resg = 114.244.444,68',''],doc);
  assert.deepEqual(values.map(v=>[v.kind,v.value]),[['saldo-atual',114260188.37],['disponivel-resgate',114244444.68]]);
  assert.deepEqual(findBalanceGuidance(['','Saldo Atual = 1,00\nSaldo Atual = 2,00'],{startPage:2,pageCount:1}),[]);
});
test('aceita até dez centavos nos dois sentidos e sinaliza diferenças maiores',()=>{
  assert.equal(matchesBalance(650261.52,650261.55),true);
  assert.equal(matchesBalance(650261.45,650261.55),true);
  assert.equal(matchesBalance(650261.65,650261.55),true);
  assert.equal(matchesBalance(650261.44,650261.55),false);
  assert.equal(matchesBalance(650261.66,650261.55),false);
  assert.equal(matchesBalance(-1.10,-1),true);
  assert.equal(matchesBalance(0,null),null);
});
test('envia o saldo da planilha para comparação mesmo sem seleção de rendimento',()=>{
  const s=setup();s.entry.pairs[0].balanceGuidance=[{kind:'saldo-atual',value:10}];
  s.controller.update(s.entry,{...s.event,target:false,balance:10,balanceAddress:'I52'});
  assert.deepEqual(s.messages.at(-1)[1].balance,{value:10,address:'I52'});
  assert.equal(s.messages.at(-1)[1].balances[0].value,10);assert.deepEqual(s.clipboard,[]);
  assert.equal(s.messages.at(-1)[1].balances[0].matches,true);
});
test('não copia para outra conta ou quando desativado',()=>{
  const s=setup();s.entry.autoCopy=false;s.controller.update(s.entry,s.event);assert.equal(s.pending(),false);
  s.entry.autoCopy=true;s.controller.update(s.entry,{...s.event,sheet:'Outra'});assert.equal(s.pending(),false);
});
test('rolagem troca o foco sem copiar',()=>{
  const s=setup();s.controller.update(s.entry,{...s.event,target:false,scrollRow:10});
  assert.equal(s.messages.at(-1)[1].focus,'current');
  s.controller.update(s.entry,{...s.event,target:false,scrollRow:45});
  assert.equal(s.messages.at(-1)[1].focus,'investment');assert.equal(s.pending(),false);
});

test('foco acompanha a seção real em abas longas e respeita a célula clicada',()=>{
  const base={currentRow:7,investmentRow:201,visibleRows:40,row:10,column:5,scrollRow:8};
  assert.equal(sectionFocus(base,null),'current');
  assert.equal(sectionFocus({...base,scrollRow:170},base),'investment');
  assert.equal(sectionFocus({...base,row:205,scrollRow:170},{...base,scrollRow:170}),'investment');
  assert.equal(sectionFocus({...base,row:180,scrollRow:170},{...base,row:205,scrollRow:170}),'current');
  assert.equal(sectionFocus({...base,scrollRow:120},{...base,scrollRow:170}),'current');
  assert.equal(sectionFocus({...base,target:true},null),'investment');
});
