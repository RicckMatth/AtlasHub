const test=require('node:test'),assert=require('node:assert/strict');
const {resolveProfileName,humanizeAccountName}=require('../profile-name');

test('reconhece a pasta ericksilva e separa Erick do sobrenome Silva',()=>{
  const profile=resolveProfileName({home:'C:\\Users\\3.ericksilva',username:'3.ericksilva'});
  assert.deepEqual(profile,{name:'Erick Silva',displayName:'Erick Silva',firstName:'Erick',surname:'Silva',initials:'ES'});
});

test('formata nomes de conta separados por ponto, hífen ou sublinhado',()=>{
  assert.equal(humanizeAccountName('ana.souza'),'Ana Souza');
  assert.equal(humanizeAccountName('joao_dos_santos'),'Joao dos Santos');
});

test('separa nome e sobrenome a partir de um usuário de domínio simples',()=>{
  const profile=resolveProfileName({username:'4.ana.souza'});
  assert.equal(profile.displayName,'Ana Souza');
  assert.equal(profile.firstName,'Ana');
  assert.equal(profile.surname,'Souza');
});

test('prioriza o nome fornecido pela conta do Windows e mantém sobrenomes compostos',()=>{
  const profile=resolveProfileName({home:'C:\\Users\\maria.s',username:'maria.s',fullName:'Maria das Dores Silva'});
  assert.equal(profile.displayName,'Maria das Dores Silva');
  assert.equal(profile.firstName,'Maria');
  assert.equal(profile.surname,'das Dores Silva');
  assert.equal(profile.initials,'MS');
});

test('inclui o resolvedor de nomes no pacote de instalação do Windows',()=>{
  const manifest=require('../package.json');
  assert.ok(manifest.build.files.includes('profile-name.js'));
});
