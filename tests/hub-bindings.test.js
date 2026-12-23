const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),path=require('path');

const root=path.join(__dirname,'..');
test('todos os controles ligados na inicialização existem no HTML atual',()=>{
  const source=fs.readFileSync(path.join(root,'renderer/hub.js'),'utf8');
  const html=fs.readFileSync(path.join(root,'renderer/index.html'),'utf8');
  const start=source.indexOf('  function bindEvents() {'),end=source.indexOf('  async function init()',start);
  assert.ok(start>=0&&end>start,'função bindEvents encontrada');
  const bindings=source.slice(start,end),ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
  const referenced=[...bindings.matchAll(/\$\('([^']+)'\)/g)].map(m=>m[1]);
  assert.deepEqual([...new Set(referenced.filter(id=>!ids.has(id)))],[],'IDs referenciados pela inicialização precisam existir');
  assert.match(bindings,/\$\('newNote'\)\.onclick=\(\)=>openNoteForm\(\)/);
  assert.match(bindings,/\$\('noteForm'\)\.onsubmit=saveNoteForm/);
  assert.match(bindings,/querySelector\('\[data-create-note\]'\)\.onclick=\(\)=>openNoteForm\(\)/);
});
