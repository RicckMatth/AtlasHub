const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path');
const registerDailyBank=require('../daily-bank-service');
const {monthName}=require('../daily-bank-watcher');

test('revisão apresenta pastas vazias e só as apaga após confirmação explícita',async()=>{
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-service-')),
    root=path.join(parent,'04 - EXTRATOS - DIÁRIOS'),source=path.join(root,'18.12');
  fs.mkdirSync(source,{recursive:true});
  const files=[path.join(source,'current.pdf'),path.join(source,'invest.pdf')];
  for(const file of files)fs.writeFileSync(file,'original');
  const month=path.join(root,monthName(12));fs.mkdirSync(month,{recursive:true});
  const output=path.join(root,'18.12-unificado.pdf');fs.writeFileSync(output,'merged');
  const handlers=new Map(),ipcMain={handle:(name,fn)=>handlers.set(name,fn)};
  const service=registerDailyBank({
    ipcMain,dialog:{showMessageBox:async()=>({response:1})},BrowserWindow:{fromWebContents:()=>null},
    bank:{inspectDailySource:async()=>null},config:()=>({dailyBankEnabled:false,dailyBankProcessed:[]}),
    saveConfig:()=>{},getWindow:()=>null,getDailyRoot:async()=>root
  });
  try{
    const realSource=await fs.promises.realpath(source);
    const result=await service.registerResult({mergedPdf:output,date:'2026-12-18',sourcePaths:files});
    assert.equal(result.archive.moved,2);assert.deepEqual(result.archive.failed,[]);
    assert.equal(result.archive.destination,await fs.promises.realpath(path.join(month,'RASCUNHO','18.12.2026')));
    assert.ok(result.archive.cleanupToken);
    assert.equal(fs.existsSync(files[0]),false);
    const review=await handlers.get('daily-bank-delete-empty-folders')({sender:{}},result.archive.cleanupToken);
    assert.equal(review.requiresConfirmation,true);assert.deepEqual(review.folders,[realSource]);
    assert.equal(fs.existsSync(source),true);
    const deletion=await handlers.get('daily-bank-delete-empty-folders')({sender:{}},result.archive.cleanupToken,true);
    assert.deepEqual(deletion.deleted,[realSource]);assert.equal(fs.existsSync(source),false);
  }finally{service.stop();fs.rmSync(parent,{recursive:true,force:true});}
});
test('não remove uma pasta que recebeu conteúdo após a solicitação',async()=>{
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-service-race-')),
    root=path.join(parent,'04 - EXTRATOS - DIÁRIOS'),source=path.join(root,'18.12');
  fs.mkdirSync(source,{recursive:true});const file=path.join(source,'current.pdf');fs.writeFileSync(file,'original');
  const month=path.join(root,monthName(12));fs.mkdirSync(month,{recursive:true});const output=path.join(root,'18.12-unificado.pdf');fs.writeFileSync(output,'merged');
  const handlers=new Map(),ipcMain={handle:(name,fn)=>handlers.set(name,fn)};
  const service=registerDailyBank({ipcMain,dialog:{showMessageBox:async()=>({response:0})},
    BrowserWindow:{fromWebContents:()=>null},bank:{inspectDailySource:async()=>null},
    config:()=>({dailyBankEnabled:false,dailyBankProcessed:[]}),saveConfig:()=>{},
    getWindow:()=>null,getDailyRoot:async()=>root});
  try{
    const result=await service.registerResult({mergedPdf:output,date:'2026-12-18',sourcePaths:[file]});
    const review=await handlers.get('daily-bank-delete-empty-folders')({sender:{}},result.archive.cleanupToken);
    assert.equal(review.requiresConfirmation,true);
    fs.writeFileSync(path.join(source,'new.txt'),'new file');
    const deletion=await handlers.get('daily-bank-delete-empty-folders')({sender:{}},result.archive.cleanupToken,true);
    assert.deepEqual(deletion.deleted,[]);assert.deepEqual(deletion.kept,[await fs.promises.realpath(source)]);assert.equal(fs.existsSync(source),true);
    assert.equal(fs.existsSync(path.join(source,'new.txt')),true);
  }finally{service.stop();fs.rmSync(parent,{recursive:true,force:true});}
});

test('manter pastas encerra a revisão sem apagar os diretórios',async()=>{
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-service-keep-')),
    root=path.join(parent,'04 - EXTRATOS - DIÁRIOS'),source=path.join(root,'18.12');
  fs.mkdirSync(source,{recursive:true});const file=path.join(source,'current.pdf');fs.writeFileSync(file,'original');
  const month=path.join(root,monthName(12));fs.mkdirSync(month,{recursive:true});
  const output=path.join(root,'18.12-unificado.pdf');fs.writeFileSync(output,'merged');
  const handlers=new Map(),ipcMain={handle:(name,fn)=>handlers.set(name,fn)};
  const service=registerDailyBank({ipcMain,dialog:{showMessageBox:async()=>({response:0})},
    BrowserWindow:{fromWebContents:()=>null},bank:{inspectDailySource:async()=>null},
    config:()=>({dailyBankEnabled:false,dailyBankProcessed:[]}),saveConfig:()=>{},
    getWindow:()=>null,getDailyRoot:async()=>root});
  try{
    const result=await service.registerResult({mergedPdf:output,date:'2026-12-18',sourcePaths:[file]});
    const review=await handlers.get('daily-bank-delete-empty-folders')({sender:{}},result.archive.cleanupToken);
    assert.equal(review.requiresConfirmation,true);
    const keep=await handlers.get('daily-bank-delete-empty-folders')({sender:{}},result.archive.cleanupToken,false);
    assert.equal(keep.deleted.length,0);assert.deepEqual(keep.kept,[await fs.promises.realpath(source)]);
    assert.equal(fs.existsSync(source),true);
  }finally{service.stop();fs.rmSync(parent,{recursive:true,force:true});}
});
