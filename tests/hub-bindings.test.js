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
  const initStart=source.indexOf('  async function init() {'),initEnd=source.indexOf('  window.atlasWorkspaceRefresh',initStart);
  const init=source.slice(initStart,initEnd);
  assert.ok(init.indexOf('model.profile={name:')<init.indexOf('bindEvents();'),'perfil provisório deve aparecer antes de ligar controles');
  assert.ok(init.indexOf('renderIdentity();')<init.indexOf('getRoots()'),'perfil deve aparecer sem esperar a descoberta das pastas');
  assert.match(init,/void Promise\.resolve\(\)\.then\(\(\)=>window\.atlas\.getUserProfile\(\)\)/);
  assert.match(source,/if\(name==='home'\)animateHomeEntry\(\)/,'a Visão geral deve animar sempre que for aberta');
  assert.match(init,/animateHomeEntry\(\)/,'a Visão geral deve animar na abertura inicial');
  const motion=fs.readFileSync(path.join(root,'renderer/app-motion.css'),'utf8');
  assert.match(html,/href="app-motion\.css"/);
  assert.match(html,/class="app-shell app-shell-enter"/);
  assert.match(motion,/@keyframes atlas-app-arrive/);
  assert.match(motion,/@keyframes atlas-home-hero/);
  assert.match(motion,/prefers-reduced-motion:reduce/);
});
