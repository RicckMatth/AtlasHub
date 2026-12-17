const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const XLSX=require('xlsx');
const {DEFAULT_ACCOUNT_SHEETS}=require('../account-order');
const {monthlyName,accountSequence,listFinanceiro,resolveFinanceiro,previewFinanceiro}=require('../financeiro-library');
test('aceita apenas nomes mensais coerentes com o ano e o mês',()=>{
  assert.deepEqual(monthlyName('12 - DEZEMBRO 2026.xlsx'),{month:12,year:2026});
  assert.deepEqual(monthlyName('03-MARÇO 2026.xlsm'),{month:3,year:2026});
  for(const name of ['12 - JANEIRO 2026.xlsx','excelmodel.xlsx','12 - DEZEMBRO 2025.xlsx','12 - DEZEMBRO 2026.pdf'])assert.equal(monthlyName(name),null);
});
test('exige a sequência das contas e permite abas auxiliares',()=>{
  assert.equal(accountSequence(['Arrecadação',...DEFAULT_ACCOUNT_SHEETS]),true);
  assert.equal(accountSequence([...DEFAULT_ACCOUNT_SHEETS].reverse()),false);
  assert.equal(accountSequence(DEFAULT_ACCOUNT_SHEETS.slice(1)),false);
});
test('lista, valida e pré-visualiza somente planilhas mensais do modelo',async()=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-finance-'));
  try{
    const book=XLSX.utils.book_new();
    for(const name of ['Arrecadação',...DEFAULT_ACCOUNT_SHEETS])XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['Saldo',123.45]]),name);
    const file='12 - DEZEMBRO 2026.xlsx';XLSX.writeFile(book,path.join(folder,file));
    fs.copyFileSync(path.join(folder,file),path.join(folder,'excelmodel.xlsx'));
    fs.writeFileSync(path.join(folder,'11 - NOVEMBRO 2026.xlsx'),'invalid');
    const listing=await listFinanceiro(folder);assert.deepEqual(listing.files.map(x=>x.name),[file]);
    assert.equal(await resolveFinanceiro(file,folder),path.join(folder,file));
    await assert.rejects(resolveFinanceiro('../'+file,folder));
    const preview=await previewFinanceiro(file,DEFAULT_ACCOUNT_SHEETS[0],folder);
    assert.equal(preview.sheet,DEFAULT_ACCOUNT_SHEETS[0]);assert.equal(preview.rows[0][0],'Saldo');
    await assert.rejects(previewFinanceiro(file,'inexistente',folder));
  }finally{fs.rmSync(folder,{recursive:true,force:true});}
});
