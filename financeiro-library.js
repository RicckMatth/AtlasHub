const fs=require('fs'),path=require('path');
const {sessionMemo,readSessionWorkbook,clearWorkbookCache,forgetSessionMemo,warmWorkbooks,snapshotWorkbooks}=require('./workbook-session-cache');
const {workbookSheetNames}=require('./workbook-detection');
const {DEFAULT_ACCOUNT_SHEETS,worksheetAccountKey}=require('./account-order');
const DEFAULT_FINANCE_FOLDER=String.raw`I:\DICOF\Financeiro 2026`;
const MONTHS=['JANEIRO','FEVEREIRO','MARÇO','ABRIL','MAIO','JUNHO','JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'];
const plain=value=>String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
function monthlyName(name){
  const match=String(name).match(/^(0[1-9]|1[0-2])\s*[-–]\s*([A-Za-zÀ-ÿ]+)\s+(2026)\.(xlsx|xlsm|xlsb|xls)$/i);
  if(!match||plain(match[2])!==plain(MONTHS[Number(match[1])-1]))return null;
  return {month:Number(match[1]),year:Number(match[3])};
}
function accountSequence(names){
  const keys=names.map(worksheetAccountKey).filter(Boolean);
  // Monthly files may add accounts or change their order. Require multiple distinct account tabs.
  return new Set(keys).size>=2;
}
async function sheetNames(file){
  return workbookSheetNames(file);
}
async function scanFinanceiro(folder){
  let entries;
  try{entries=await fs.promises.readdir(folder,{withFileTypes:true});}
  catch(error){return {folder,available:false,files:[],unreadable:0,code:error.code||'UNAVAILABLE'};}
  const candidates=entries.filter(e=>e.isFile()&&monthlyName(e.name)),files=[];
  let unreadable=0,cursor=0;
  async function scan(){
    while(cursor<candidates.length){
      const name=candidates[cursor++].name;
      try{
        const names=await sheetNames(path.join(folder,name));
        if(accountSequence(names)){
          await sessionMemo(path.join(folder,name),'finance-validated',()=>path.join(folder,name));
          files.push({name,...monthlyName(name),sheetNames:names});
        }
      }catch{unreadable++;}
    }
  }
  await Promise.all(Array.from({length:3},scan));
  files.sort((a,b)=>a.month-b.month);
  const snapshots=await snapshotWorkbooks(files.map(f=>path.join(folder,f.name)));
  for(let i=files.length-1;i>=0;i--)if(!snapshots[i]){files.splice(i,1);unreadable++;}
  if(files.length)warmWorkbooks(folder,files.map(f=>path.join(folder,f.name)),'finance');
  return {folder,available:true,files,unreadable};
}
async function resolveFinanceiro(name,folder=DEFAULT_FINANCE_FOLDER){
  if(typeof name!=='string'||/[\\/]/.test(name)||!monthlyName(name))throw new Error('Nome de planilha mensal inválido.');
  const file=path.join(folder,name);
  try{
    const entries=await fs.promises.readdir(folder);
    if(!entries.includes(name)||!(await fs.promises.stat(file)).isFile()||!accountSequence(await sheetNames(file)))throw new Error();
    return file;
  }catch{throw new Error('A planilha mensal está indisponível ou não segue a ordem de contas esperada. Atualize a lista.');}
}
async function listFinanceiro(folder=DEFAULT_FINANCE_FOLDER,refresh=false){
  if(refresh)await clearWorkbookCache(folder);
  const result=await sessionMemo(folder,'finance-list',()=>scanFinanceiro(folder));
  if(!result.available||result.unreadable)forgetSessionMemo(folder,'finance-list');
  return result;
}
async function previewFinanceiro(name,sheet,folder=DEFAULT_FINANCE_FOLDER){
  if(typeof name!=='string'||!monthlyName(name))throw new Error('Nome de planilha mensal inválido.');
  const file=await sessionMemo(path.join(folder,name),'finance-validated',()=>resolveFinanceiro(name,folder));
  const names=await sheetNames(file),selected=sheet||names.find(n=>worksheetAccountKey(n));
  if(!names.includes(selected))throw new Error('A aba selecionada não existe.');
  const preview=await readSessionWorkbook(file,{profile:'finance',sheet:selected});
  return {sheet:selected,sheetNames:names,rows:preview.rows};
}
module.exports={DEFAULT_FINANCE_FOLDER,monthlyName,accountSequence,listFinanceiro,resolveFinanceiro,previewFinanceiro};
