const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs');
const os=require('os');
const path=require('path');
const {
  installerVersion,compareVersions,candidateUpdateDirectories,createUpdateDirectoryResolver,
  createAutoUpdateDetector,stageInstaller
}=require('../app-update-service');

test('lê apenas instaladores do Atlas Hub com versão numérica maior',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-update-list-'));
  try{
    fs.writeFileSync(path.join(root,'AtlasHub-Setup-0.3.9.exe'),'old');
    fs.writeFileSync(path.join(root,'AtlasHub-Setup-0.3.10.exe'),'new');
    fs.writeFileSync(path.join(root,'AtlasHub-Setup-0.3.10-beta.exe'),'prerelease');
    fs.writeFileSync(path.join(root,'Receitas-PR-Installer.exe'),'other app');
    assert.equal(installerVersion('AtlasHub-Setup-0.3.10.exe'),'0.3.10');
    assert.equal(installerVersion('Receitas-PR-Installer.exe'),'');
    assert.equal(compareVersions('0.3.10','0.3.9'),1);
    assert.equal(compareVersions('0.3.10.0','0.3.10'),0);
    const detector=createAutoUpdateDetector({getDirectory:async()=>root,currentVersion:()=> '0.3.9',stabilityDelayMs:0});
    const candidate=await detector.scan();
    assert.equal(candidate.version,'0.3.10');
    assert.equal(candidate.fileName,'AtlasHub-Setup-0.3.10.exe');
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('detecta um instalador novo uma vez e volta a alertar quando chega outra versão',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-update-detect-')),offers=[];
  try{
    fs.writeFileSync(path.join(root,'AtlasHub-Setup-0.3.30.exe'),'setup 30');
    const detector=createAutoUpdateDetector({getDirectory:async()=>root,currentVersion:()=> '0.3.29',
      stabilityDelayMs:0,onAvailable:update=>offers.push(update)});
    await detector.scan();await detector.scan();
    assert.equal(offers.length,1);assert.equal(offers[0].version,'0.3.30');
    fs.writeFileSync(path.join(root,'AtlasHub-Setup-0.3.31.exe'),'setup 31');
    await detector.scan();
    assert.equal(offers.length,2);assert.equal(offers[1].version,'0.3.31');
    assert.equal(detector.getCandidate('0.3.31').fileName,'AtlasHub-Setup-0.3.31.exe');
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('espera o instalador parar de mudar antes de oferecer a atualização',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-update-stable-')),file=path.join(root,'AtlasHub-Setup-0.3.30.exe');
  let writing=true,offers=0;
  try{
    fs.writeFileSync(file,'part');
    const detector=createAutoUpdateDetector({getDirectory:async()=>root,currentVersion:()=> '0.3.29',stabilityDelayMs:1,
      delay:async()=>{if(writing){writing=false;fs.writeFileSync(file,'complete installer data');}},onAvailable:()=>offers++});
    assert.equal(await detector.scan(),null);assert.equal(offers,0);
    assert.ok(await detector.scan());assert.equal(offers,1);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('prioriza o caminho irmão do Financeiro e usa os caminhos compartilhados de contingência',async()=>{
  const financial=String.raw`G:\DICOF\Financeiro 2026`,expected=String.raw`G:\DICOF\0Gerencial Receita automatizada\Gerencial Receita - 24-25-26\Sistemas Principais`;
  const paths=candidateUpdateDirectories({financialRoot:financial,paths:path.win32});
  assert.equal(paths[0],expected);
  assert.ok(paths.some(folder=>folder.startsWith(String.raw`I:\DICOF`)));
  const resolver=createUpdateDirectoryResolver({getFinancialRoot:async()=>financial,paths:path.win32,
    isDirectory:async folder=>folder===expected});
  assert.equal(await resolver(),expected);
});

test('copia e confere o instalador antes de abrir e rejeita origem alterada',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-update-stage-'));
  try{
    const source=path.join(root,'AtlasHub-Setup-0.3.30.exe');
    fs.writeFileSync(source,Buffer.alloc(32*1024,7));
    const stat=fs.lstatSync(source),candidate={version:'0.3.30',fileName:path.basename(source),filePath:source,size:stat.size,mtimeMs:stat.mtimeMs};
    const staged=await stageInstaller(candidate,path.join(root,'temp'),{id:'safe-test'});
    assert.deepEqual(fs.readFileSync(staged),fs.readFileSync(source));
    fs.writeFileSync(source,'changed content');
    await assert.rejects(stageInstaller(candidate,path.join(root,'temp'),{id:'stale-test'}),/mudou depois da detecção/);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
