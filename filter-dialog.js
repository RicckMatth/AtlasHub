const fs=require('fs'),path=require('path');
const bank=require('./bank-automation');

module.exports=function createFilterDialogs({ipcMain,dialog,BrowserWindow}){
  const sessions=new Map();
  function show(kind,data={}){
    return new Promise(resolve=>{
      const win=new BrowserWindow({width:kind==='offer'?560:780,height:kind==='offer'?470:680,resizable:kind!=='offer',minWidth:kind==='offer'?560:620,minHeight:kind==='offer'?470:460,frame:false,show:false,alwaysOnTop:true,backgroundColor:'#f5f8f5',webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,nodeIntegration:false}});
      const sender=win.webContents.id,session={win,kind,data,resolve,files:[]};sessions.set(sender,session);
      win.on('closed',()=>{sessions.delete(sender);resolve(null)});win.once('ready-to-show',()=>{win.show();win.focus()});
      win.loadFile(path.join(__dirname,'renderer','filter-dialog.html'));
    });
  }
  const session=e=>{const s=sessions.get(e.sender.id);if(!s)throw new Error('Janela encerrada.');return s};
  ipcMain.handle('filter-dialog-init',e=>{const s=session(e);return {kind:s.kind,...s.data}});
  ipcMain.handle('filter-dialog-result',(e,value)=>{const s=session(e);let result=null;if(s.kind==='offer')result=['open','change'].includes(value)?value:null;else if(Number.isInteger(value)&&s.files[value])result={file:s.files[value].file,folder:s.data.folder};s.resolve(result);s.win.close();});
  ipcMain.handle('filter-dialog-folder',async e=>{const s=session(e);const pick=await dialog.showOpenDialog(s.win,{title:'Pasta dos PDFs unificados',properties:['openDirectory'],...(s.data.folder?{defaultPath:s.data.folder}:{})});if(pick.canceled)return s.data.folder||'';s.data.folder=pick.filePaths[0];return s.data.folder;});
  ipcMain.handle('filter-dialog-scan',async e=>{
    const s=session(e),root=s.data.folder;s.files=[];if(!root)return [];
    const files=[];
    async function walk(dir,depth){if(files.length>=400)return;let entries;try{entries=await fs.promises.readdir(dir,{withFileTypes:true})}catch(error){if(depth===0)throw new Error('Não foi possível acessar a pasta dos PDFs.');return;}
      for(const item of entries){if(files.length>=400)break;const file=path.join(dir,item.name);if(item.isDirectory()&&depth<2)await walk(file,depth+1);else if(item.isFile()&&/\.pdf$/i.test(item.name))files.push(file);}}
    await walk(root,0);
    const results=[];let cursor=0;
    async function worker(){while(cursor<files.length){const file=files[cursor++];try{const stat=await fs.promises.stat(file),info=await bank.inspectPdfCandidate(file);if(info.pages<2)continue;const name=path.basename(file),dateMatch=name.match(/(?:^|\D)(\d{1,2})[._ -](\d{1,2})(?:[._ -](\d{4}|\d{2}))?(?:\D|$)/);results.push({file,name,pages:info.pages,modified:stat.mtimeMs,date:dateMatch?`${dateMatch[1].padStart(2,'0')}/${dateMatch[2].padStart(2,'0')}`:'',likely:info.hasCurrent&&info.hasInvestment,named:/unificad|extratos/i.test(name)});}catch{}}}
    await Promise.all(Array.from({length:4},worker));results.sort((a,b)=>Number(b.likely)-Number(a.likely)||Number(b.named)-Number(a.named)||b.modified-a.modified);s.files=results;
    return results.map(({file,...item},index)=>({...item,index,location:path.relative(root,file)}));
  });
  return {show};
};
