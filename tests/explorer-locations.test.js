const test=require('node:test'),assert=require('node:assert/strict');
const {buildExplorerLocations}=require('../explorer-locations');
test('mostra pastas pessoais e locais principais sem repetir aliases de rede',()=>{
  const locations=buildExplorerLocations({platform:'win32',
    quickFolders:{desktop:'C:\\Users\\Ana\\Desktop',documents:'C:\\Users\\Ana\\Documents',downloads:'C:\\Users\\Ana\\Downloads',pictures:'C:\\Users\\Ana\\Pictures'},
    systemDrive:'C:\\',financialRoot:'\\\\servidor\\DETRAN\\DICOF\\Financeiro 2026',
    drives:[{root:'G:\\',target:'\\\\servidor\\DETRAN',label:'DEFI-PLANEJ-ORC'},
      {root:'I:\\',target:'\\\\servidor\\DETRAN',label:'Outro nome'},
      {root:'K:\\',target:'\\\\servidor\\PUBLICO',label:'PUBLICO'}]});
  assert.deepEqual(locations.map(l=>l.label),['Área de Trabalho','Downloads','Documentos','Imagens','Disco local (C:)','Financeiro 2026','DEFI-PLANEJ-ORC','PUBLICO']);
  assert.equal(locations.filter(l=>l.group==='network').length,2);
});
test('não repete pasta principal quando ela equivale à unidade mapeada',()=>{
  const locations=buildExplorerLocations({platform:'win32',financialRoot:'\\\\server\\share',
    drives:[{root:'P:\\',target:'\\\\server\\share',label:'Compartilhamento'}]});
  assert.equal(locations.length,1);assert.equal(locations[0].label,'Financeiro 2026');
});
test('ignora raízes inválidas e usa o nome do compartilhamento sem rótulo',()=>{
  const locations=buildExplorerLocations({platform:'win32',quickFolders:{desktop:'relativo'},
    drives:[{root:'P:\\',target:'\\\\server\\PUBLICO',label:''},{root:'Q:\\',target:'',label:'Local Q'}]});
  assert.equal(locations.length,1);assert.equal(locations[0].label,'PUBLICO');
});
