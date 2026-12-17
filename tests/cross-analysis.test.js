const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {EventEmitter}=require('node:events'),{PassThrough}=require('node:stream');
const {listPdfLibrary,resolveLibraryPdf,dateFromPdfName}=require('../pdf-library');

test('lista PDFs da pasta por data e rejeita caminhos externos',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-library-'));
  try{
    for(const name of ['01.12.pdf','16.12.PDF','02.12.pdf','notas.txt'])fs.writeFileSync(path.join(dir,name),'test');
    fs.mkdirSync(path.join(dir,'RASCUNHO'));fs.writeFileSync(path.join(dir,'RASCUNHO','17.12.pdf'),'test');
    const list=await listPdfLibrary(dir);
    assert.deepEqual(list.files.map(x=>x.name),['16.12.PDF','02.12.pdf','01.12.pdf']);
    assert.deepEqual(dateFromPdfName('11.12.2026.pdf'),{day:11,month:12,year:2026});
    assert.equal(await resolveLibraryPdf('02.12.pdf',dir),path.join(dir,'02.12.pdf'));
    await assert.rejects(resolveLibraryPdf('../01.12.pdf',dir));
    assert.equal((await listPdfLibrary(path.join(dir,'ausente'))).available,false);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('troca PDF mantendo a planilha e reabre a consulta depois de fechar',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-cross-'));
  try{
    const workbook=path.join(dir,'mensal.xlsx'),a=path.join(dir,'01.12.pdf'),b=path.join(dir,'02.12.pdf'),bad=path.join(dir,'invalido.pdf');
    for(const file of [workbook,a,b,bad])fs.writeFileSync(file,'test');
    const handlers=new Map(),windows=[],child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.kill=()=>{};
    const ipcMain={handle:(name,fn)=>handlers.set(name,fn)};
    class Window extends EventEmitter{
      constructor(){super();this.webContents={id:windows.length+1,send(){},once(){}};windows.push(this);this.closed=false;}
      isDestroyed(){return this.closed;}show(){}focus(){}loadFile(){}close(){this.closed=true;this.emit('closed');}
    }
    const fakeProcess=Object.create(process);Object.defineProperty(fakeProcess,'platform',{value:'win32'});
    const fakeRequire=name=>{
      if(name==='child_process')return {spawn:()=>child};
      if(name==='./filter-dialog')return ()=>({show:async()=> 'open'});
      if(name==='./bank-automation')return {normalizeAccount:x=>String(x).replace(/[^0-9X]/gi,''),indexAccountPdf:async file=>file===bad?[]:(file===b?['61980','1234']:['1234']).map(accountKey=>({accountKey,documents:[]}))};
      if(name==='./pdf-library')return {DEFAULT_PDF_FOLDER:dir,listPdfLibrary:()=>listPdfLibrary(dir),resolveLibraryPdf:name=>resolveLibraryPdf(name,dir)};
      if(name==='./excel-guidance')return require('../excel-guidance');
      if(name==='./workbook-detection')return {containsAccountName:()=>true,hasAccountSheets:async()=>true,workbookAccountKeys:async()=>['1234']};
      return require(name);
    };
    const module={exports:{}};let config={lastUnifiedPdf:{path:a}};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..','workspace-viewer.js'),'utf8'),
      {module,require:fakeRequire,process:fakeProcess,__dirname:path.join(__dirname,'..'),Buffer,console,Date,Set,Map,Uint8Array});
    const service=module.exports({ipcMain,dialog:{showMessageBox:async()=>({})},BrowserWindow:Window,shell:{},config:()=>config,saveConfig:c=>config=c,isAuthorizedFile:()=>true});
    service.start();
    child.stdout.write(JSON.stringify({status:'active',workbook,sheet:'Conta 123-4'})+'\n');
    for(let i=0;i<50&&!windows.length;i++)await new Promise(r=>setTimeout(r,10));
    assert.equal(windows.length,1);
    child.stdout.write(JSON.stringify({kind:'books',workbooks:[workbook,path.join(dir,'Outra Planilha.xlsx')]})+'\n');
    await new Promise(r=>setTimeout(r,10));
    const books=await handlers.get('pdf-library-workbooks')();
    assert.equal(books.length,2);
    assert.ok(books.some(x=>x.name==='Outra Planilha.xlsx'));
    await assert.rejects(handlers.get('pdf-library-open')({},'01.12.pdf','missing.xlsx'));
    assert.equal(await handlers.get('pdf-library-open')({},'01.12.pdf',workbook),true);
    assert.equal(windows.length,2);
    assert.equal(windows[0].closed,true);
    const libraryView=await handlers.get('account-viewer-init')({sender:windows[1].webContents});
    assert.equal(libraryView.pdf,a);
    const event={sender:windows[1].webContents};
    const switched=await handlers.get('account-viewer-select-library-pdf')(event,'02.12.pdf','1234');
    assert.equal(switched.pdf,b);assert.equal(switched.workbook,'mensal.xlsx');
    assert.equal(switched.selectedIndex,1);assert.equal(switched.selectedAccountKey,'1234');assert.equal(switched.accountPreserved,true);
    await assert.rejects(handlers.get('account-viewer-select-library-pdf')(event,'invalido.pdf'));
    assert.equal((await handlers.get('account-viewer-init')(event)).pdf,b);
    windows[1].close();
    assert.equal(await handlers.get('reopen-cross-analysis')(),true);
    assert.equal(windows.length,3);
    const reopened=await handlers.get('account-viewer-init')({sender:windows[2].webContents});
    assert.equal(reopened.pdf,b);assert.equal(reopened.workbook,'mensal.xlsx');
    child.stdout.write(JSON.stringify({kind:'books',workbooks:[]})+'\n');
    child.stdout.write(JSON.stringify({status:'no-excel'})+'\n');
    await new Promise(r=>setTimeout(r,10));
    assert.equal(await handlers.get('pdf-library-open')({},'01.12.pdf',''),true);
    const standaloneEvent={sender:windows[3].webContents};
    const standalone=await handlers.get('account-viewer-init')(standaloneEvent);
    assert.equal(standalone.state.status,'standalone');assert.equal(standalone.workbook,'');
    const independentSwitch=await handlers.get('account-viewer-select-library-pdf')(standaloneEvent,'02.12.pdf','61980');
    assert.equal(independentSwitch.selectedIndex,0);assert.equal(independentSwitch.selectedAccountKey,'61980');
    const missing=await handlers.get('account-viewer-select-library-pdf')(standaloneEvent,'01.12.pdf','61980');
    assert.equal(missing.selectedIndex,0);assert.equal(missing.accountPreserved,false);
    child.stdout.write(JSON.stringify({kind:'books',workbooks:[workbook]})+'\n');
    child.stdout.write(JSON.stringify({status:'active',workbook,sheet:'Conta 123-4'})+'\n');
    await new Promise(r=>setTimeout(r,20));
    const linked=await handlers.get('account-viewer-init')(standaloneEvent);
    assert.equal(linked.workbook,'mensal.xlsx');assert.equal(linked.state.status,'matched');
    assert.equal(await handlers.get('pdf-library-open')({},'invalido.pdf',''),true);
    const generic=await handlers.get('account-viewer-init')({sender:windows[4].webContents});
    assert.equal(generic.generic,true);assert.equal(generic.state.status,'generic');
    service.stop();
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
