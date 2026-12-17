const fs=require('fs'),path=require('path');
const {Worker}=require('worker_threads');
const DEFAULT_ARRECADACAO_FOLDER=String.raw`G:\DICOF\Financeiro 2026\01 - ARRECADAÇÃO`;
const MONTHS=['JANEIRO','FEVEREIRO','MARÇO','ABRIL','MAIO','JUNHO','JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'];
const plain=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
function monthOf(name){
  const match=String(name).match(/^(0[1-9]|1[0-2])\s*-\s*([A-Za-zÀ-ÿ]+)(?:\s*-?\s*(?:ARREC(?:ADA[ÇC][ÃA]O)?|\d{4}))*\.(?:xls|xlsx|xlsm|xlsb)$/i);
  if(!match)return null;
  const month=Number(match[1]);
  return plain(match[2])===plain(MONTHS[month-1])?month:null;
}
function readWorkbook(file,options={}){
  return new Promise((resolve,reject)=>{
    const workerFile=path.join(__dirname.replace(/app\.asar$/, 'app.asar.unpacked'),'financeiro-reader.js');
    const worker=new Worker(workerFile,{workerData:{file,xlsxPath:require.resolve('xlsx'),...options}});
    const timer=setTimeout(()=>{void worker.terminate();reject(new Error('A leitura da planilha excedeu o tempo limite.'));},30000);
    worker.once('message',message=>{clearTimeout(timer);if(message.error)reject(new Error(message.error));else resolve(message);});
    worker.once('error',error=>{clearTimeout(timer);reject(error);});
    worker.once('exit',code=>{clearTimeout(timer);if(code!==0)reject(new Error('A leitura da planilha foi interrompida.'));});
  });
}
async function listArrecadacao(folder=DEFAULT_ARRECADACAO_FOLDER){
  let entries;
  try{entries=await fs.promises.readdir(folder,{withFileTypes:true});}
  catch(error){return {folder,available:false,files:[],unreadable:0,code:error.code||'UNAVAILABLE'};}
  const candidates=entries.filter(e=>e.isFile()&&!e.name.startsWith('~$')&&/\.(xls|xlsx|xlsm|xlsb)$/i.test(e.name)).map(e=>e.name);
  const files=[];let cursor=0,unreadable=0;
  async function scan(){
    while(cursor<candidates.length){
      const name=candidates[cursor++];
      try{
        const {sheetNames}=await readWorkbook(path.join(folder,name),{metadata:true});
        if(!sheetNames?.length)throw new Error('Sem abas');
        files.push({name,month:monthOf(name),sheetNames});
      }catch{unreadable++;}
    }
  }
  await Promise.all(Array.from({length:Math.min(3,candidates.length)},scan));
  files.sort((a,b)=>(a.month??99)-(b.month??99)||a.name.localeCompare(b.name,'pt-BR',{numeric:true}));
  return {folder,available:true,files,unreadable};
}
async function resolveArrecadacao(name,folder=DEFAULT_ARRECADACAO_FOLDER){
  if(typeof name!=='string'||!name||/[\\/]/.test(name)||! /\.(xls|xlsx|xlsm|xlsb)$/i.test(name))throw new Error('Nome de planilha inválido.');
  const file=path.join(folder,name);
  try{
    const entries=await fs.promises.readdir(folder);
    if(!entries.includes(name)||!(await fs.promises.stat(file)).isFile())throw new Error();
    const root=await fs.promises.realpath(folder),real=await fs.promises.realpath(file);
    if(path.dirname(real)!==root)throw new Error();
    return real;
  }catch{throw new Error('A planilha de arrecadação está indisponível. Atualize a lista.');}
}
async function previewArrecadacao(name,sheet,offset=0,columnOffset=0,folder=DEFAULT_ARRECADACAO_FOLDER){
  const file=await resolveArrecadacao(name,folder);
  const start=Number(offset);
  if(!Number.isSafeInteger(start)||start<0||start>1000000)throw new Error('Página inválida.');
  const col=Number(columnOffset);
  if(!Number.isSafeInteger(col)||col<0||col>16383)throw new Error('Página de colunas inválida.');
  return readWorkbook(file,{sheet,offset:start,columnOffset:col,limit:100,columns:50});
}
module.exports={DEFAULT_ARRECADACAO_FOLDER,monthOf,listArrecadacao,resolveArrecadacao,previewArrecadacao};
