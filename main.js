const {app, BrowserWindow, ipcMain, dialog, shell} = require('electron');
const fs = require('fs'); const path = require('path'); const {spawn} = require('child_process');
const CONFIG = () => path.join(app.getPath('userData'),'config.json');
const supported = new Set(['.xlsx','.xlsm','.xls','.csv','.pdf','.txt']);
function config(){try{return JSON.parse(fs.readFileSync(CONFIG(),'utf8'))}catch{return {folders:[],learned:{}}}}
function saveConfig(v){fs.mkdirSync(path.dirname(CONFIG()),{recursive:true});fs.writeFileSync(CONFIG(),JSON.stringify(v,null,2),'utf8')}
function filesIn(folders){const out=[]; function walk(dir){let entries=[];try{entries=fs.readdirSync(dir,{withFileTypes:true})}catch{return} for(const e of entries){if(e.name.startsWith('.')||e.name.toLowerCase()==='$recycle.bin')continue;const p=path.join(dir,e.name);if(e.isDirectory())walk(p);else if(supported.has(path.extname(e.name).toLowerCase())){try{const s=fs.statSync(p);out.push({name:e.name,path:p,type:path.extname(e.name).slice(1).toLowerCase(),size:s.size,modified:s.mtimeMs})}catch{}}}} folders.forEach(walk); return out}
function pdfcraftPath(){const candidates=[path.join(process.resourcesPath||'', 'pdfcraft','pdfcraft-cli.exe'),path.join(__dirname,'vendor','pdfcraft','pdfcraft-cli.exe'),path.join(process.env.LOCALAPPDATA||'', 'Programs','ArtCraft','PdfCraft','pdfcraft-cli.exe')];return candidates.find(fs.existsSync)||null}
function runPdfCraft(args){return new Promise((resolve,reject)=>{const exe=pdfcraftPath();if(!exe)return reject(new Error('Motor PdfCraft não está incorporado ao Atlas Hub.'));const child=spawn(exe,args,{windowsHide:true});let out='',err='';child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>err+=d);child.on('error',reject);child.on('close',code=>{if(code===0)resolve(out);else reject(new Error(err||`PdfCraft encerrou com código ${code}`));});});}
function createWindow(){const win=new BrowserWindow({width:1360,height:860,minWidth:1040,minHeight:680,backgroundColor:'#f4f7fb',autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,nodeIntegration:false}});win.loadFile(path.join(__dirname,'renderer','index.html'))}
ipcMain.handle('config',()=>config());
ipcMain.handle('choose-folder',async()=>{const r=await dialog.showOpenDialog({properties:['openDirectory']});if(r.canceled)return null;const c=config();if(!c.folders.includes(r.filePaths[0]))c.folders.push(r.filePaths[0]);saveConfig(c);return r.filePaths[0]});
ipcMain.handle('files',(_,folders)=>filesIn(folders||[]));
ipcMain.handle('pdfcraft-status',()=>({available:Boolean(pdfcraftPath()),path:pdfcraftPath()}));
ipcMain.handle('pdfcraft-info',async(_,file)=>{if(!file||path.extname(file).toLowerCase()!=='.pdf')throw new Error('Selecione um PDF autorizado.');return await runPdfCraft(['info',file])});
ipcMain.handle('open-file',(_,p)=>{shell.openPath(p);return true});
ipcMain.handle('run-automation',(_,payload)=>{const c=config();const base=c.folders[0]||app.getPath('desktop');const out=path.join(base,'Atlas_Hub_Resultados');fs.mkdirSync(out,{recursive:true});const file=path.join(out,'detalhamento_'+new Date().toISOString().replace(/[:.]/g,'-')+'.txt');fs.writeFileSync(file,'ATLAS HUB — DETALHAMENTO\n\nArquivos confirmados:\n'+payload.files.map(x=>x.path).join('\n')+'\n\nEtapa concluída em '+new Date().toLocaleString('pt-BR'),'utf8');return file});
app.whenReady().then(createWindow);app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit()});
