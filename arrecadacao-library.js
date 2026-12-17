const fs=require('fs'),path=require('path');
const {sessionMemo,readSessionWorkbook,clearWorkbookCache,forgetSessionMemo,warmWorkbooks,snapshotWorkbooks}=require('./workbook-session-cache');
const {workbookSheetNames}=require('./workbook-detection');
const DEFAULT_ARRECADACAO_FOLDER=String.raw`I:\DICOF\Financeiro 2026\01 - ARRECADAÇÃO`;
const MONTHS=['JANEIRO','FEVEREIRO','MARÇO','ABRIL','MAIO','JUNHO','JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'];
const plain=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
function monthOf(name){
  const match=String(name).match(/^(0[1-9]|1[0-2])\s*-\s*([A-Za-zÀ-ÿ]+)(?:\s*-?\s*(?:ARREC(?:ADA[ÇC][ÃA]O)?|\d{4}))*\.(?:xls|xlsx|xlsm|xlsb)$/i);
  if(!match)return null;
  const month=Number(match[1]);
  return plain(match[2])===plain(MONTHS[month-1])?month:null;
}
async function scanArrecadacao(folder){
  let entries;
  try{entries=await fs.promises.readdir(folder,{withFileTypes:true});}
  catch(error){return {folder,available:false,files:[],unreadable:0,code:error.code||'UNAVAILABLE'};}
  const candidates=entries.filter(e=>e.isFile()&&!e.name.startsWith('~$')&&/\.(xls|xlsx|xlsm|xlsb)$/i.test(e.name)).map(e=>e.name);
  const files=[];let cursor=0,unreadable=0;
  async function scan(){
    while(cursor<candidates.length){
      const name=candidates[cursor++];
      try{
        const sheetNames=await workbookSheetNames(path.join(folder,name));
        if(!sheetNames?.length)throw new Error('Sem abas');
        await sessionMemo(path.join(folder,name),'arrec-validated',()=>path.join(folder,name));
        files.push({name,month:monthOf(name),sheetNames});
      }catch{unreadable++;}
    }
  }
  await Promise.all(Array.from({length:Math.min(3,candidates.length)},scan));
  files.sort((a,b)=>(a.month??99)-(b.month??99)||a.name.localeCompare(b.name,'pt-BR',{numeric:true}));
  const snapshots=await snapshotWorkbooks(files.map(f=>path.join(folder,f.name)));
  for(let i=files.length-1;i>=0;i--)if(!snapshots[i]){files.splice(i,1);unreadable++;}
  if(files.length)warmWorkbooks(folder,files.map(f=>path.join(folder,f.name)),'arrec');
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
async function listArrecadacao(folder=DEFAULT_ARRECADACAO_FOLDER,refresh=false){
  if(refresh)await clearWorkbookCache(folder);
  const result=await sessionMemo(folder,'arrec-list',()=>scanArrecadacao(folder));
  if(!result.available||result.unreadable)forgetSessionMemo(folder,'arrec-list');
  return result;
}
async function previewArrecadacao(name,sheet,offset=0,columnOffset=0,folder=DEFAULT_ARRECADACAO_FOLDER){
  if(typeof name!=='string'||!name||/[\\/]/.test(name)||!/\.(xls|xlsx|xlsm|xlsb)$/i.test(name))throw new Error('Nome de planilha inválido.');
  const start=Number(offset),col=Number(columnOffset);
  if(!Number.isSafeInteger(start)||start<0||start>1000000)throw new Error('Página inválida.');
  if(!Number.isSafeInteger(col)||col<0||col>16383)throw new Error('Página de colunas inválida.');
  const file=await sessionMemo(path.join(folder,name),'arrec-validated',()=>resolveArrecadacao(name,folder));
  return readSessionWorkbook(file,{profile:'arrec',sheet,offset:start,columnOffset:col});
}
module.exports={DEFAULT_ARRECADACAO_FOLDER,monthOf,listArrecadacao,resolveArrecadacao,previewArrecadacao};
