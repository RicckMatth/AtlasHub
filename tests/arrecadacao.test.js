const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path'),XLSX=require('xlsx');
const {monthOf,listArrecadacao,resolveArrecadacao,previewArrecadacao}=require('../arrecadacao-library');
test('reconhece as variações dos nomes mensais de arrecadação',()=>{
  assert.equal(monthOf('01- JANEIRO ARREC.xls'),1);
  assert.equal(monthOf('03 - MARÇO ARREC.xls'),3);
  assert.equal(monthOf('11- NOVEMBRO- ARREC.xls'),11);
  assert.equal(monthOf('12 - JANEIRO ARREC.xls'),null);
});
test('lista e consulta XLS legado, abas e páginas sem modificar a origem',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-arrec-'));
  try{
    const book=XLSX.utils.book_new(),rows=Array.from({length:125},(_,i)=>Array.from({length:55},(_,j)=>i+'-'+j));
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(rows),'ARRECADAÇÃO');
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['FONTE','DESCRIÇÃO'],[101,'Teste']]),'GERENCIAL DA RECEITA');
    const name='01- JANEIRO ARREC.xls',file=path.join(root,name);
    XLSX.writeFile(book,file,{bookType:'biff8'});XLSX.writeFile(book,path.join(root,'12- DEZEMBRO ARREC.xls'),{bookType:'biff8'});
    const before=fs.readFileSync(file);
    const list=await listArrecadacao(root);assert.equal(list.files.length,2);assert.deepEqual(list.files.map(x=>x.month),[1,12]);
    const first=await previewArrecadacao(name,undefined,0,0,root);
    assert.equal(first.sheet,'ARRECADAÇÃO');assert.equal(first.rows.length,100);assert.equal(first.totalColumns,55);
    const next=await previewArrecadacao(name,'ARRECADAÇÃO',100,50,root);
    assert.equal(next.rows.length,25);assert.equal(next.rows[0][0],'100-50');
    const other=await previewArrecadacao(name,'GERENCIAL DA RECEITA',0,0,root);
    assert.equal(other.rows[1][1],'Teste');
    await assert.rejects(resolveArrecadacao('../'+name,root));
    await assert.rejects(previewArrecadacao(name,'inexistente',0,0,root));
    assert.deepEqual(fs.readFileSync(file),before);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
