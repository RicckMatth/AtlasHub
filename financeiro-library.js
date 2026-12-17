const fs=require('fs'),path=require('path');
const {Worker}=require('worker_threads');
const {workbookXml,decodeXml}=require('./workbook-detection');
const {DEFAULT_ACCOUNT_SHEETS,worksheetAccountKey}=require('./account-order');
const DEFAULT_FINANCE_FOLDER=String.raw`G:\DICOF\Financeiro 2026`;
const MONTHS=['JANEIRO','FEVEREIRO','MARÇO','ABRIL','MAIO','JUNHO','JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'];
const plain=value=>String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
function monthlyName(name){
  const match=String(name).match(/^(0[1-9]|1[0-2])\s*-\s*([A-Za-zÀ-ÿ]+)\s+(2026)\.(xlsx|xlsm)$/i);
  if(!match||plain(match[2])!==plain(MONTHS[Number(match[1])-1]))return null;
  return {month:Number(match[1]),year:Number(match[3])};
}
function accountSequence(names){
  const keys=names.map(worksheetAccountKey).filter(Boolean),expected=DEFAULT_ACCOUNT_SHEETS.map(worksheetAccountKey);
  return expected.every((key,i)=>keys[i]===key)&&keys.length===expected.length;
}
async function sheetNames(file){
  const xml=await workbookXml(file);
  return [...xml.matchAll(/<sheet\b[^>]*\bname="([^"]*)"/gi)].map(m=>decodeXml(m[1]));
}
async function listFinanceiro(folder=DEFAULT_FINANCE_FOLDER){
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
        if(accountSequence(names))files.push({name,...monthlyName(name),sheetNames:names});
      }catch{unreadable++;}
    }
  }
  await Promise.all(Array.from({length:3},scan));
  files.sort((a,b)=>a.month-b.month);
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
async function previewFinanceiro(name,sheet,folder=DEFAULT_FINANCE_FOLDER){
  const file=await resolveFinanceiro(name,folder),names=await sheetNames(file);
  const selected=sheet||names.find(n=>worksheetAccountKey(n));
  if(!names.includes(selected))throw new Error('A aba selecionada não existe.');
  return new Promise((resolve,reject)=>{
    const workerFile=path.join(__dirname.replace(/app\.asar$/, 'app.asar.unpacked'),'financeiro-reader.js');
    const worker=new Worker(workerFile,{workerData:{file,sheet:selected,xlsxPath:require.resolve('xlsx')}});
    const timer=setTimeout(()=>{worker.terminate();reject(new Error('A leitura da planilha excedeu o tempo limite.'));},30000);
    worker.once('message',message=>{clearTimeout(timer);if(message.error)reject(new Error(message.error));else resolve({sheet:selected,sheetNames:names,rows:message.rows});});
    worker.once('error',error=>{clearTimeout(timer);reject(error);});
    worker.once('exit',code=>{clearTimeout(timer);if(code!==0)reject(new Error('A leitura da planilha foi interrompida.'));});
  });
}
module.exports={DEFAULT_FINANCE_FOLDER,monthlyName,accountSequence,listFinanceiro,resolveFinanceiro,previewFinanceiro};
