const test=require('node:test'),assert=require('node:assert/strict');
const {buildExplorerLocations}=require('../explorer-locations');
test('usa nomes do Windows para unidades de rede e mantém pastas principais',()=>{
  const locations=buildExplorerLocations({platform:'win32',
    quickFolders:{desktop:'C:\\Users\\Ana\\Desktop',documents:'C:\\Users\\Ana\\Documents',downloads:'C:\\Users\\Ana\\Downloads'},
    systemDrive:'C:\\',financialRoot:'\\\\servidor\\DETRAN\\DICOF\\Financeiro 2026',
    drives:[{root:'G:\\',target:'\\\\servidor\\DETRAN\\SEDE\\DEFI-PLANEJ-ORC',label:'DEFI-PLANEJ-ORC'},
      {root:'I:\\',target:'\\\\servidor\\DETRAN\\SEDE\\DEFI-DCF',label:'DEFI-DCF'},
      {root:'P:\\',target:'\\\\servidor\\DETRAN',label:'PUBLICO'},
      {root:'U:\\',target:'\\\\servidor',label:'detran-homes'}]});
  assert.deepEqual(locations.filter(l=>l.group==='network').map(l=>l.label),['DEFI-PLANEJ-ORC','DEFI-DCF','PUBLICO','detran-homes']);
  assert.equal(locations[0].label,'Área de Trabalho');
  assert.equal(locations.find(l=>l.label==='DEFI-DCF').detail,'\\\\servidor\\DETRAN\\SEDE\\DEFI-DCF');
});
test('preserva nomes próprios de atalhos e não repete a unidade equivalente',()=>{
  const locations=buildExplorerLocations({platform:'win32',
    networkLocations:[{path:'\\\\server\\share',label:'Financeiro'},{path:'\\\\server\\share',label:'Receitas'},{path:'\\\\SERVER\\SHARE\\',label:'Financeiro'}],
    drives:[{root:'G:\\',target:'\\\\server\\share',label:'detran'}]});
  assert.deepEqual(locations.map(l=>l.label),['Financeiro','Receitas']);
});
test('não repete pasta principal equivalente à unidade mapeada',()=>{
  const locations=buildExplorerLocations({platform:'win32',financialRoot:'\\\\server\\share',
    drives:[{root:'P:\\',target:'\\\\server\\share',label:'Compartilhamento'}]});
  assert.equal(locations.length,1);assert.equal(locations[0].label,'Financeiro 2026');
});
test('ignora raízes inválidas e sinaliza ausência de nome do Windows',()=>{
  const locations=buildExplorerLocations({platform:'win32',quickFolders:{desktop:'relativo'},
    drives:[{root:'P:\\',target:'\\\\server\\PUBLICO',label:''},{root:'Q:\\',target:'',label:'Local Q'}]});
  assert.equal(locations.length,1);assert.equal(locations[0].label,'Rede (P:)');
});
