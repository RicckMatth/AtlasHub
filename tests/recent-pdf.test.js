const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const vm=require('node:vm'),{EventEmitter}=require('node:events'),{PassThrough}=require('node:stream');

async function scenario(actions,hasRecent=true){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-recent-'));
  const workbook=path.join(dir,'mensal.xlsx'),recent=path.join(dir,'unificado.pdf'),other=path.join(dir,'outro.pdf');
  for(const file of [workbook,recent,other])fs.writeFileSync(file,'test');
  const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.kill=()=>{};
  const handlers=new Map(),prompts=[],indexed=[],windows=[];
  const ipcMain={handle:(name,fn)=>handlers.set(name,fn)};
  const dialog={showOpenDialog:async()=>({canceled:false,filePaths:[other]}),showMessageBox:async()=>({})};
  const filters={show:async(kind,data)=>{prompts.push({kind,...data});return actions.shift()||null;}};
  let nextId=1;
  class Window extends EventEmitter {
    constructor(){super();this.webContents={id:nextId++,send(){},once(){}};windows.push(this);}
    isDestroyed(){return false;} show(){} loadFile(){} close(){this.emit('closed');}
  }
  const fakeProcess=Object.create(process);
  Object.defineProperty(fakeProcess,'platform',{value:'win32'});
  const fakeRequire=name=>{
    if(name==='child_process')return {spawn:()=>child};
    if(name==='./filter-dialog')return ()=>filters;
    if(name==='./excel-guidance')return require('../excel-guidance');
    if(name==='./pdf-library')return {DEFAULT_PDF_FOLDER:'',listPdfLibrary:async()=>({available:false,files:[]})};
    if(name==='./bank-automation')return {normalizeAccount:x=>x,indexAccountPdf:async file=>{indexed.push(file);return [{accountKey:'123-4',documents:[]}];}};
    if(name==='./workbook-detection')return {containsAccountName:()=>true,hasAccountSheets:async()=>true};
    return require(name);
  };
  const module={exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..','workspace-viewer.js'),'utf8'),
    {module,require:fakeRequire,process:fakeProcess,__dirname:path.join(__dirname,'..'),Buffer,console,Date,Set,Map});
  const service=module.exports({ipcMain,dialog,BrowserWindow:Window,shell:{},config:()=>({lastUnifiedPdf:hasRecent?{path:recent}:null}),saveConfig(){},isAuthorizedFile:()=>true});
  service.start();
  child.stdout.write(JSON.stringify({kind:'state',status:'active',workbook,sheet:'123-4'})+'\n');
  for(let i=0;i<20&&!windows.length;i++)await new Promise(r=>setTimeout(r,10));
  service.stop();
  const result={prompts,indexed,windows:windows.length,recent,other,workbook};
  fs.rmSync(dir,{recursive:true,force:true});return result;
}
test('confirma o PDF recente antes de abrir',async()=>{
  const r=await scenario(['open']);
  assert.equal(r.prompts[0].pdfName,'unificado.pdf');
  assert.equal(r.prompts[0].source,'recent');
  assert.deepEqual(r.indexed,[r.recent]);assert.equal(r.windows,1);
});
test('permite alterar e confirmar o novo PDF',async()=>{
  const r=await scenario(['change','open']);
  assert.equal(r.prompts.length,2);assert.equal(r.prompts[1].pdfName,'outro.pdf');
  assert.deepEqual(r.indexed,[r.other]);
});
test('sem PDF recente solicita seleção e confirmação',async()=>{
  const r=await scenario(['open','open'],false);
  assert.equal(r.prompts[0].pdfName,'');assert.equal(r.prompts[1].pdfName,'outro.pdf');
  assert.deepEqual(r.indexed,[r.other]);
});
test('cancelar não abre a consulta',async()=>{
  const r=await scenario([null]);
  assert.equal(r.windows,0);assert.equal(r.indexed.length,0);
});
