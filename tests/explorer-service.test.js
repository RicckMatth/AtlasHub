const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path');
const {validName,fileKind,reminderDate,wordText,createExplorerService}=require('../explorer-service');

test('valida nomes, tipos e datas sem aceitar caminhos ou nomes reservados',()=>{
  for(const name of ['..','A/B','A\\B','CON.txt','bad:','a.'])assert.throws(()=>validName(name));
  assert.equal(validName('  Relatórios  '),'Relatórios');
  assert.equal(fileKind('a.PDF'),'pdf');assert.equal(fileKind('a.docx'),'word');
  assert.equal(fileKind('a.xls'),'sheet');assert.equal(fileKind('a',true),'folder');
  assert.throws(()=>reminderDate('2020-01-01',Date.now()));
  assert.equal(reminderDate('2030-01-01T00:00:00Z',0),'2030-01-01T00:00:00.000Z');
});

test('lista, pesquisa subpastas e copia sem sobrescrever',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-explorer-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const dir=path.join(root,'Pasta'),nested=path.join(dir,'Sub');
  fs.mkdirSync(nested,{recursive:true});fs.writeFileSync(path.join(nested,'Relatorio.txt'),'conteúdo');
  fs.writeFileSync(path.join(dir,'~$temporario.xls'),'x');
  const service=createExplorerService({authorize:p=>{const rel=path.relative(root,path.resolve(p));return rel===''||(!rel.startsWith('..')&&!path.isAbsolute(rel));}});
  const items=await service.directory(dir);assert.equal(items.length,1);assert.equal(items[0].kind,'folder');
  const found=await service.search(dir,'relatorio');assert.equal(found.matches.length,1);
  const preview=await service.preview(found.matches[0].path);assert.equal(preview.text,'conteúdo');
  await service.createFolder(dir,'Destino');const dest=path.join(dir,'Destino'),source=found.matches[0].path;
  assert.equal((await service.copySelected(dest,[source]))[0].ok,true);
  assert.equal((await service.copySelected(dest,[source]))[0].ok,false);
  await assert.rejects(()=>service.directory(path.dirname(root)));
  await assert.rejects(()=>service.createFolder(dir,'../fora'));
  const controller=new AbortController();controller.abort();await assert.rejects(()=>service.search(dir,'x',controller.signal));
});

test('rejeita Word inválido',()=>assert.throws(()=>wordText(Buffer.from('inválido'))));
