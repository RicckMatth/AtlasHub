const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path'),XLSX=require('xlsx');
const finance=require('../financeiro-library'),arrec=require('../arrecadacao-library');
const {clearWorkbookCache,clearWorkbookFile,readSessionWorkbook}=require('../workbook-session-cache');
function write(file,value,names){
  const book=XLSX.utils.book_new();
  for(const name of names)XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([[name,value]]),name);
  XLSX.writeFile(book,file);
}
test('mantém arquivos e todas as abas na sessão até atualizar explicitamente',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-session-'));
  const a=path.join(root,'01- JANEIRO ARREC.xlsx'),f=path.join(root,'12 - DEZEMBRO 2026.xlsx');
  try{
    const names=['ARRECADAÇÃO','GERENCIAL DA RECEITA'],accounts=['Conta 5.262-0 BB','Conta 6.198-0 BB'];
    write(a,'antes',names);write(f,'antes',accounts);
    assert.equal((await arrec.listArrecadacao(root)).files.length,2);
    assert.equal((await finance.listFinanceiro(root)).files.length,1);
    write(a,'depois',names);write(f,'depois',accounts);
    assert.equal((await arrec.previewArrecadacao(path.basename(a),names[1],0,0,root)).rows[0][1],'antes');
    assert.equal((await finance.previewFinanceiro(path.basename(f),accounts[1],root)).rows[0][1],'antes');
    await arrec.listArrecadacao(root,true);
    assert.equal((await arrec.previewArrecadacao(path.basename(a),names[1],0,0,root)).rows[0][1],'depois');
    assert.equal((await finance.previewFinanceiro(path.basename(f),accounts[1],root)).rows[0][1],'depois');
  }finally{await clearWorkbookCache(root);fs.rmSync(root,{recursive:true,force:true});}
});
test('atualiza apenas a planilha solicitada',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-session-file-'));
  const a=path.join(root,'a.xlsx'),b=path.join(root,'b.xlsx'),options={profile:'explorer'};
  try{
    write(a,'antes',['Dados']);write(b,'antes',['Dados']);
    await readSessionWorkbook(a,options);await readSessionWorkbook(b,options);
    write(a,'depois',['Dados']);write(b,'depois',['Dados']);await clearWorkbookFile(a);
    assert.equal((await readSessionWorkbook(a,options)).rows[0][1],'depois');
    assert.equal((await readSessionWorkbook(b,options)).rows[0][1],'antes');
  }finally{await clearWorkbookCache(root);fs.rmSync(root,{recursive:true,force:true});}
});
