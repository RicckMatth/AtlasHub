const test=require('node:test'),assert=require('node:assert/strict');
const {updateWorkspacePanel,validDay}=require('../workspace-daily-service');
test('objetivos compartilham vínculos validados e podem ser concluídos, editados e excluídos',()=>{
  const allowed=p=>p==='/arquivo';
  let state=updateWorkspacePanel(null,'save',{title:'Conferir',kind:'review',date:'2026-12-23',paths:['/arquivo','/arquivo']},allowed);
  assert.equal(state.goals.length,1);const id=state.goals[0].id;
  assert.deepEqual(state.goals[0].paths,['/arquivo']);assert.equal(state.goals[0].kind,'review');
  state=updateWorkspacePanel(state,'toggle',{id,done:true});
  state=updateWorkspacePanel(state,'save',{id,title:'Conferido',kind:'review',date:'2026-12-23',paths:['/arquivo']},()=>false);
  assert.equal(state.goals[0].done,true);
  assert.throws(()=>updateWorkspacePanel(state,'save',{id,title:'X',paths:['/fora']},allowed));
  state=updateWorkspacePanel(state,'delete',{id});assert.equal(state.goals.length,0);
});
test('preferências preservam seções e rejeitam datas inválidas',()=>{
  const state=updateWorkspacePanel(null,'settings',{notes:false,unknown:false});
  assert.equal(state.sections.notes,false);assert.equal(state.sections.priority,true);assert.equal(state.sections.unknown,undefined);
  assert.throws(()=>validDay('2026-02-30'));assert.throws(()=>validDay('ontem'));
  assert.throws(()=>updateWorkspacePanel(state,'save',{title:'  '}));
});
