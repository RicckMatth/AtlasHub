const {app, BrowserWindow, ipcMain, shell, Notification, dialog, protocol, clipboard} = require('electron');
const bankAutomation=require('./bank-automation');
const {DEFAULT_PDF_FOLDER}=require('./pdf-library');
const fs = require('fs'); const path = require('path'); const os = require('os'); const {execFile,spawn} = require('child_process');
const {randomUUID}=require('crypto');
protocol.registerSchemesAsPrivileged([{scheme:'atlas-pdf',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}]);
const mergePreviews=new Map();
let mainWindow=null;
function registerPdfPreviewProtocol(){
  protocol.handle('atlas-pdf',async request=>{
    const url=new URL(request.url),name=url.pathname.slice(1);
    if(url.hostname!=='viewer')return new Response('Not found',{status:404});
    const local={'preview.html':['renderer','pdf-preview.html'],'preview.js':['renderer','pdf-preview.js'],'preview.css':['renderer','pdf-preview.css'],'library.html':['renderer','pdf-library.html'],'library.js':['renderer','pdf-library-ui.js'],'library.css':['renderer','pdf-library-ui.css'],'arrec.html':['renderer','arrec-pdf.html'],'arrec.js':['renderer','arrec-pdf.js'],'arrec-pdf-locator.mjs':['renderer','arrec-pdf-locator.mjs'],'arrec-cards.html':['renderer','arrec-cards.html'],'arrec-cards.js':['renderer','arrec-cards.js'],'explorer-preview.html':['renderer','explorer-preview.html'],'explorer-preview.js':['renderer','explorer-preview.js']};
    let file=local[name]?path.join(__dirname,...local[name]):'';
    if(name==='pdf.mjs'||name==='pdf.worker.mjs')file=path.join(__dirname,'node_modules','pdfjs-dist','build',name);
    const resource=name.match(/^(standard_fonts|cmaps)\/([a-zA-Z0-9_.-]+)$/);
    if(resource)file=path.join(__dirname,'node_modules','pdfjs-dist',resource[1],resource[2]);
    if(!file)return new Response('Not found',{status:404});
    try{const data=await fs.promises.readFile(file);const type=name.endsWith('.html')?'text/html; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':/\.m?js$/.test(name)?'text/javascript; charset=utf-8':'application/octet-stream';return new Response(data,{headers:{'Content-Type':type,'X-Content-Type-Options':'nosniff'}})}catch{return new Response('Not found',{status:404})}
  });
}
const {DEFAULT_FINANCE_ROOT,DAILY_SUB,ARREC_SUB,createFinancialPaths}=require('./financial-paths');
const financialPaths=createFinancialPaths({configured:()=>config().financialRoot||''});
let detectedFinancialRoot='';
async function getFinancialRoot(refresh=false){
  const root=await financialPaths.resolve({refresh});
  detectedFinancialRoot=root;return root;
}
async function getDailyRoot(){const root=await getFinancialRoot();return root?path.join(root,DAILY_SUB):'';}
async function getPdfFolder(){const root=await getDailyRoot();return root?path.join(root,'12 - DEZEMBRO'):'';}
async function requireFinancialRoot(){const root=await getFinancialRoot();if(!root)throw new Error('Pasta financeira indisponível. Selecione a pasta financeira em Financeiro.');return root;}
const {createUpdateDirectoryResolver,createAutoUpdateDetector,stageInstaller,compareVersions}=require('./app-update-service');
const updateDirectoryResolver=createUpdateDirectoryResolver({
  getFinancialRoot,
  configuredDirectory:()=>config().atlasUpdateDirectory||''
});
let autoUpdateDetector=null;
const financeLibrary=require('./financeiro-library');
const arrecadacaoLibrary=require('./arrecadacao-library');
const arrecAutomation=require('./arrecadacao-service').createArrecadacaoService({getFinancialRoot,config});
const accountAutomation=require('./workspace-viewer')({ipcMain,dialog,BrowserWindow,shell,clipboard,config,saveConfig,isAuthorizedFile,getPdfFolder});
const dailyBank=require('./daily-bank-service')({ipcMain,dialog,BrowserWindow,bank:bankAutomation,config,saveConfig,getWindow:()=>mainWindow,rememberUnified:rememberUnifiedPdf,getDailyRoot});
const {createWorkActivity}=require('./work-activity');
const {createExplorerService,reminderDate}=require('./explorer-service');
const {readSessionWorkbook,clearWorkbookFile}=require('./workbook-session-cache');
const explorerWorkbookStamps=new Map();
async function readExplorerWorkbook(file,options){
  const stat=await fs.promises.stat(file),stamp=stat.mtimeMs+':'+stat.size;
  const key=process.platform==='win32'?file.toLowerCase():file,previous=explorerWorkbookStamps.get(key);
  if(previous&&previous!==stamp)await clearWorkbookFile(file);
  explorerWorkbookStamps.set(key,stamp);
  return readSessionWorkbook(file,options);
}
const explorerService=createExplorerService({authorize:target=>isAuthorizedFile(target),readWorkbook:readExplorerWorkbook});
const explorerSearches=new Map();
const {updateWorkspacePanel}=require('./workspace-daily-service');

let workActivity=null,activityTimer=null,arrecSummaryRunning=null,arrecFingerprint='';
function publishActivity(){
  if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('work-activity-changed',workActivity?.snapshot());
}
function recordActivity(file,area){
  try{workActivity?.recordOpen(file,{area});publishActivity();}catch{/* Opening a file must not depend on activity storage. */}
}
async function refreshArrecSummary(month=new Date().getMonth()+1){
  if(!workActivity)return;
  if(arrecSummaryRunning)return arrecSummaryRunning;
  arrecSummaryRunning=(async()=>{
    const result=await arrecAutomation.list('production',month);
    if(result.booksAvailable&&result.pdfsAvailable&&result.selectedBook&&!result.bookError){
      workActivity.setReconciliation(month,result.pdfs);publishActivity();
    }else{workActivity.clearReconciliation(month);publishActivity();}
    return result;
  })();
  try{return await arrecSummaryRunning;}finally{arrecSummaryRunning=null;}
}
async function scanWorkActivity(){
  if(!workActivity)return;
  const result=await workActivity.scan();publishActivity();
  if(result.available){
    const fingerprint=workActivity.fingerprint('Arrecadação')+':'+new Date().getMonth();
    if(fingerprint!==arrecFingerprint){
      arrecFingerprint=fingerprint;
      try{await refreshArrecSummary();}catch{arrecFingerprint='';}
    }
  }
  return workActivity.snapshot();
}
const CONFIG = () => path.join(app.getPath('userData'),'config.json');
let XLSX=null;function xlsx(){if(!XLSX){try{XLSX=require('xlsx')}catch{XLSX=false}}return XLSX||null}
const supported = new Set(['.xlsx','.xlsm','.xls','.xlsb','.ods','.csv','.tsv','.pdf','.txt']);
function config(){try{return {...{folders:[],learned:{},workspaces:[],automations:[],favorites:[],history:[],notes:[],itemMeta:{}},...JSON.parse(fs.readFileSync(CONFIG(),'utf8'))}}catch{return {folders:[],learned:{},workspaces:[],automations:[],favorites:[],history:[],notes:[],itemMeta:{}}}}
function saveConfig(v){fs.mkdirSync(path.dirname(CONFIG()),{recursive:true});fs.writeFileSync(CONFIG(),JSON.stringify(v,null,2),'utf8')}
function filesIn(folders){const out=[];const seen=new Set();function addFile(file){if(seen.has(file))return;seen.add(file);try{const stat=fs.statSync(file);out.push({name:path.basename(file),path:file,type:path.extname(file).slice(1).toLowerCase(),size:stat.size,modified:stat.mtimeMs})}catch{}}function walk(dir){let stat;try{stat=fs.statSync(dir)}catch{return}if(stat.isFile()){if(supported.has(path.extname(dir).toLowerCase()))addFile(dir);return}let entries=[];try{entries=fs.readdirSync(dir,{withFileTypes:true})}catch{return}for(const entry of entries){if(entry.name.startsWith('.')||entry.name.toLowerCase()==='$recycle.bin'||entry.name.toLowerCase()==='atlas_hub_resultados')continue;const item=path.join(dir,entry.name);if(entry.isDirectory())walk(item);else if(supported.has(path.extname(entry.name).toLowerCase()))addFile(item)}}folders.forEach(walk);return out}
function userProfile(){const home=process.env.USERPROFILE||os.homedir();return {name:path.basename(path.resolve(home)),home:path.resolve(home),displayName:path.basename(path.resolve(home))}}
const {QUICK,buildExplorerLocations}=require('./explorer-locations');
let networkShares=null,networkDiscovery=null,explorerDrives=[];
function knownExplorerFolders(){
  const folders={};
  for(const [id] of QUICK){try{folders[id]=app.getPath(id);}catch{}}
  return folders;
}
function discoverNetworkShares(force=false){
  if(process.platform!=='win32')return Promise.resolve([]);
  if(networkShares&&!force)return Promise.resolve(networkShares);
  if(networkDiscovery)return networkDiscovery;
  const script=[
    "$ErrorActionPreference='SilentlyContinue'",
    "[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false)",
    "$disks=@(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=4')",
    "$unc=([string][char]92)+([string][char]92)",
    "$rows=@()",
    "foreach($d in $disks){if($d.ProviderName -and $d.ProviderName.StartsWith($unc)){$rows+=@{root=($d.DeviceID+[char]92);target=$d.ProviderName;label=$d.VolumeName}}}",
    "foreach($d in @(Get-PSDrive -PSProvider FileSystem)){if($d.Name -match '^[A-Za-z]$' -and $d.DisplayRoot -and $d.DisplayRoot.StartsWith($unc) -and $d.Root -notin @($rows|ForEach-Object {$_.root})){$rows+=@{root=$d.Root;target=$d.DisplayRoot;label=''}}}",
    "ConvertTo-Json -InputObject @($rows) -Compress"
  ].join(';');
  const encoded=Buffer.from(script,'utf16le').toString('base64');
  networkDiscovery=new Promise(resolve=>execFile('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',encoded],
    {windowsHide:true,timeout:6000,maxBuffer:128*1024,encoding:'utf8'},(_,stdout)=>{
      try{const rows=JSON.parse(String(stdout||'[]').replace(/^\uFEFF/,''));explorerDrives=(Array.isArray(rows)?rows:[rows]).filter(d=>d&&typeof d.root==='string'&&typeof d.target==='string');}
      catch{explorerDrives=[];}
      networkShares=[...new Set(explorerDrives.map(d=>d.target).filter(p=>p.startsWith('\\\\')))];
      networkDiscovery=null;resolve(networkShares);
    }));
  return networkDiscovery;
}
async function explorerLocations(refresh=false){
  await discoverNetworkShares(refresh);
  let timer;
  const financialRoot=config().financialRoot||detectedFinancialRoot||await Promise.race([
    getFinancialRoot(),new Promise(resolve=>{timer=setTimeout(()=>resolve(''),2500);})
  ]).finally(()=>clearTimeout(timer));
  const systemDrive=process.platform==='win32'?(process.env.SystemDrive||'C:')+'\\':'/';
  const locations=buildExplorerLocations({quickFolders:knownExplorerFolders(),systemDrive,drives:explorerDrives,financialRoot});
  // A disconnected share must not block the sidebar or appear as an available location.
  async function exists(folder){
    let timer;try{
      const stat=await Promise.race([fs.promises.stat(folder),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('timeout')),3000);})]);
      return stat.isDirectory();
    }catch{return false;}finally{clearTimeout(timer);}
  }
  const available=await Promise.all(locations.map(async l=>await exists(l.path)?l:null));
  return available.filter(Boolean);
}
function accessibleRoots(){const roots=new Set();const add=value=>{if(!value)return;const absolute=path.resolve(value);try{if(fs.statSync(absolute).isDirectory()&&fs.accessSync(absolute,fs.constants.R_OK)===undefined)roots.add(absolute)}catch{}};add(os.homedir());if(process.platform==='win32'){add(DEFAULT_PDF_FOLDER);for(let code=67;code<=90;code++)add(String.fromCharCode(code)+':\\')}else{add('/');}for(const folder of Object.values(knownExplorerFolders()))add(folder);for(const name of ['Desktop','Documents','Downloads','Pictures','Videos','Music'])add(path.join(os.homedir(),name));add(config().financialRoot);add(detectedFinancialRoot);for(const folder of config().folders||[])add(folder);for(const share of networkShares||[])add(share);add(path.join(app.getPath('userData'),'Backups'));return [...roots].sort((a,b)=>a.localeCompare(b,'pt-BR',{numeric:true,sensitivity:'base'}))}
function authorizedRoot(target){const absolute=path.resolve(String(target||''));const roots=accessibleRoots();for(const folder of roots){const root=path.resolve(folder);const prefix=root.endsWith(path.sep)?root:root+path.sep;if(absolute!==root&&!absolute.startsWith(prefix))continue;try{const realRoot=fs.realpathSync(root);let probe=absolute;while(!fs.existsSync(probe)){const parent=path.dirname(probe);if(parent===probe)break;probe=parent}const realProbe=fs.realpathSync(probe);const relative=path.relative(realRoot,realProbe);if(relative===''||(!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative)))return folder}catch{}}return null}
function listDirectory(target){const root=authorizedRoot(target);if(!root)throw new Error('Esta pasta não está acessível neste perfil do Windows.');const dir=path.resolve(target);const entries=fs.readdirSync(dir,{withFileTypes:true});return entries.filter(e=>!e.name.startsWith('.')&&e.name.toLowerCase()!=='$recycle.bin').map(e=>{const full=path.join(dir,e.name);let stat;try{stat=fs.statSync(full);if(stat.isDirectory())fs.accessSync(full,fs.constants.R_OK)}catch{return null}return {name:e.name,path:full,isDirectory:stat.isDirectory(),type:stat.isDirectory()?'pasta':path.extname(e.name).slice(1).toLowerCase()||'arquivo',size:stat.size,modified:stat.mtimeMs}}).filter(Boolean).sort((a,b)=>Number(b.isDirectory)-Number(a.isDirectory)||a.name.localeCompare(b.name,'pt-BR',{numeric:true,sensitivity:'base'}))}
function managedCopyRoot(){return path.resolve(app.getPath('userData'),'Trabalhos')}
function isManagedCopy(target){const absolute=path.resolve(String(target||'')),root=managedCopyRoot(),prefix=root.endsWith(path.sep)?root:root+path.sep;return absolute===root||absolute.startsWith(prefix)}
function safeWindowsName(value){const name=String(value||'').trim();if(!name||/[<>:"|?*]/.test(name)||name.includes('/')||name.includes('\\')||/[. ]$/.test(name)||name==='.'||name==='..')throw new Error('Use um nome válido para o Windows.');return name}
function createFolder(parent,name){const dir=path.resolve(String(parent||''));if(!isManagedCopy(dir))throw new Error('Para editar sem alterar a pasta original, primeiro use Clonar.');if(!authorizedRoot(dir)||!fs.statSync(dir).isDirectory())throw new Error('A cópia não está acessível.');const full=path.join(dir,safeWindowsName(name));if(fs.existsSync(full))throw new Error('Já existe um item com esse nome.');fs.mkdirSync(full);return full}
function renameItem(target,name){const absolute=path.resolve(String(target||''));if(!isManagedCopy(absolute))throw new Error('Só é possível editar uma cópia de trabalho do Atlas.');if(!isAuthorizedFile(absolute))throw new Error('Este item não está acessível.');if(accessibleRoots().some(x=>path.resolve(x)===absolute))throw new Error('A pasta conectada não pode ser renomeada por aqui.');const full=path.join(path.dirname(absolute),safeWindowsName(name));if(full===absolute)return absolute;if(fs.existsSync(full))throw new Error('Já existe um item com esse nome.');fs.renameSync(absolute,full);const c=config(),move=x=>x===absolute?full:x.startsWith(absolute+path.sep)?full+x.slice(absolute.length):x;c.favorites=(c.favorites||[]).map(move);if(c.itemMeta?.[absolute]){c.itemMeta[full]=c.itemMeta[absolute];delete c.itemMeta[absolute]}for(const ws of c.workspaces||[]){ws.items=(ws.items||ws.folders||[]).map(x=>typeof x==='string'?move(x):({...x,path:move(x.path)}));ws.folders=ws.items.filter(x=>typeof x==='string'?fs.existsSync(x)&&fs.statSync(x).isDirectory():x.kind==='folder').map(x=>typeof x==='string'?x:x.path)}saveConfig(c);return full}
function toggleFavorite(target){const absolute=path.resolve(String(target||''));if(!isAuthorizedFile(absolute))throw new Error('Este item não está em uma pasta autorizada.');const c=config();const list=c.favorites||[];const exists=list.includes(absolute);c.favorites=exists?list.filter(x=>x!==absolute):[absolute,...list];saveConfig(c);return {favorites:c.favorites,added:!exists}}
function saveWorkspace(workspace){const c=config(),name=String(workspace?.name||'').trim();if(!name)throw new Error('Dê um nome para a área de trabalho.');const paths=[...new Set((workspace.items||workspace.folders||[]).map(x=>path.resolve(String(typeof x==='string'?x:x.path))))];if(paths.some(item=>!isAuthorizedFile(item)))throw new Error('Uma pasta ou arquivo não está acessível neste perfil.');const items=paths.map(item=>({path:item,kind:fs.statSync(item).isDirectory()?'folder':'file'}));const id=String(workspace.id||`ws-${Date.now()}`),next={id,name,description:String(workspace.description||''),items,folders:items.filter(x=>x.kind==='folder').map(x=>x.path),priority:workspace.priority||'normal',order:Number(workspace.order)||0,category:String(workspace.category||''),updatedAt:new Date().toISOString()};const i=c.workspaces.findIndex(x=>x.id===id);if(i<0)c.workspaces.push({...next,createdAt:next.updatedAt});else c.workspaces[i]={...c.workspaces[i],...next};saveConfig(c);return next}
function saveAutomation(flow){const c=config(),name=String(flow?.name||'').trim();if(!name)throw new Error('Dê um nome para a automação.');if(!Array.isArray(flow.nodes)||!flow.nodes.length)throw new Error('Adicione blocos ao fluxo antes de salvar.');const id=String(flow.id||`flow-${Date.now()}`),existing=c.automations.find(x=>x.id===id);const nodes=flow.nodes.map(node=>{if(node.type!=='notification')return node;const cfg={...(node.config||{})};let notifyAt=null;try{notifyAt=cfg.notifyAt?new Date(cfg.notifyAt).toISOString():null}catch{throw new Error('Defina uma data e hora válidas para a notificação.')}const old=existing?.nodes?.find(x=>x.id===node.id)?.config;return {...node,config:{...cfg,notifyAt,priority:['baixa','normal','alta','urgente'].includes(cfg.priority)?cfg.priority:'normal',title:String(cfg.title||'Aviso do Atlas Hub'),text:String(cfg.text||''),notified:Boolean(old?.notifyAt===notifyAt&&old?.notified)}}});const next={id,name,description:String(flow.description||''),nodes,updatedAt:new Date().toISOString()};const i=c.automations.findIndex(x=>x.id===next.id);if(i<0)c.automations.push(next);else c.automations[i]=next;saveConfig(c);return next}
function spreadsheetValue(value){return value instanceof Date?value.toISOString():value??''}
function uniqueHeaders(cells){const seen=new Map();return cells.map((cell,index)=>{let base=String(cell??'').trim()||`Coluna ${index+1}`;if(base.startsWith('__atlas_'))base=`Dados · ${base}`;const count=(seen.get(base)||0)+1;seen.set(base,count);return count===1?base:`${base} (${count})`})}
function readSpreadsheetRows(files,headerRows,skipTotals){const lib=xlsx();if(!lib)throw new Error('O componente de planilhas não está instalado. Reinstale o Atlas Hub.');const records=[];let readSheets=0;for(const file of files){const ext=path.extname(file.path).toLowerCase();if(!['.xlsx','.xlsm','.xls','.xlsb','.ods','.csv','.tsv'].includes(ext))continue;if(file.size>100*1024*1024)throw new Error(`A planilha “${file.name}” excede o limite de 100 MB.`);let book;try{book=lib.readFile(file.path,{cellDates:true,cellFormula:false})}catch(error){throw new Error(`Não consegui abrir “${file.name}”. Verifique se o arquivo não está corrompido ou protegido. ${error.message}`)}for(const sheetName of book.SheetNames){const sheet=book.Sheets[sheetName];let grid;try{grid=lib.utils.sheet_to_json(sheet,{header:1,raw:true,defval:'',blankrows:false})}catch(error){throw new Error(`Não consegui ler a aba “${sheetName}” de “${file.name}”: ${error.message}`)}const headerIndex=Math.max(0,headerRows-1);if(headerIndex>=grid.length)continue;const maxColumns=Math.max(0,...grid.slice(0,headerRows).map(row=>row.length));const combinedHeader=Array.from({length:maxColumns},(_,column)=>grid.slice(0,headerRows).map(row=>String(row?.[column]??'').trim()).filter(Boolean).join(' · '));const headers=uniqueHeaders(combinedHeader);if(!headers.length)continue;readSheets++;for(let i=headerIndex+1;i<grid.length;i++){const row=grid[i]||[];if(!row.some(value=>String(value??'').trim()))continue;if(skipTotals&&row.some(value=>/^\s*(sub)?total(?:\b|\s)/i.test(String(value??''))))continue;const record={};headers.forEach((key,index)=>record[key]=spreadsheetValue(row[index]));record.__atlas_file=file.name;record.__atlas_source_id=file.path;record.__atlas_sheet=sheetName;record.__atlas_row=i+1;records.push(record);if(records.length>250000)throw new Error('A coleta ultrapassou 250.000 linhas. Divida os arquivos em lotes menores para evitar lentidão.')}}}if(!readSheets)throw new Error('Nenhuma aba com cabeçalho foi encontrada. Ajuste a linha de cabeçalho no bloco de leitura.');return records}
function compareCell(value,operator,expected){const a=String(value??'').trim(),b=String(expected??'').trim(),lowerA=a.toLocaleLowerCase('pt-BR'),lowerB=b.toLocaleLowerCase('pt-BR');if(operator==='empty')return !a;if(operator==='not-empty')return !!a;if(operator==='equals')return lowerA===lowerB;if(operator==='not-equals')return lowerA!==lowerB;if(operator==='contains')return lowerA.includes(lowerB);if(operator==='starts')return lowerA.startsWith(lowerB);if(operator==='ends')return lowerA.endsWith(lowerB);const parse=n=>{const v=String(n).trim().replace(/\s|R\$|%/g,'');if(v.includes(','))return Number(v.replace(/\./g,'').replace(',','.'));return Number(v)};const x=parse(a),y=parse(b);if(!Number.isFinite(x)||!Number.isFinite(y))return false;if(operator==='greater')return x>y;if(operator==='greater-equal')return x>=y;if(operator==='less')return x<y;if(operator==='less-equal')return x<=y;return false}
function safeSheetName(value,used){let base=String(value||'Cenário').replace(/[\\/?:*\[\]]/g,' ').trim().slice(0,31)||'Cenário',name=base,index=2;while(used.has(name.toLocaleLowerCase('pt-BR'))){const suffix=` (${index++})`;name=base.slice(0,31-suffix.length)+suffix}used.add(name.toLocaleLowerCase('pt-BR'));return name}
function runVisualAutomation(flow){
  const nodes=Array.isArray(flow?.nodes)?flow.nodes:[];if(!nodes.length)throw new Error('O fluxo não tem blocos.');if(nodes.length>30)throw new Error('Este fluxo excede o limite de 30 blocos.');
  const allowed=['source-folder','source-workspace','filter-type','extract-data','filter-rows','join-by-key','split-scenarios','copy-files','write-report','write-workbook','notification'];for(const node of nodes)if(!allowed.includes(node.type))throw new Error(`Bloco não suportado: ${node.type}`);
  const notices=nodes.filter(n=>n.type==='notification');if(notices.length){if(nodes.some(n=>n.type!=='notification'))throw new Error('Salve notificações em um fluxo separado das rotinas de planilhas.');return {log:['Notificação salva para este perfil.'],items:0}}
  const sources=nodes.filter(n=>['source-folder','source-workspace'].includes(n.type));if(sources.length!==1||nodes[0]!==sources[0])throw new Error('O primeiro bloco deve ser uma única origem: pasta ou área de trabalho.');
  const outputs=nodes.filter(n=>['copy-files','write-report','write-workbook'].includes(n.type));if(outputs.length!==1||nodes[nodes.length-1]!==outputs[0])throw new Error('Adicione exatamente uma saída como último bloco do fluxo. Isso evita resultados parciais.');
  const extractIndex=nodes.findIndex(n=>n.type==='extract-data');for(const type of ['filter-rows','join-by-key','split-scenarios','write-workbook']){const index=nodes.findIndex(n=>n.type===type);if(index>=0&&extractIndex<0)throw new Error('Inclua “Coletar dados de planilhas” antes dos blocos de tratamento de linhas.');if(index>=0&&index<extractIndex)throw new Error('A coleta de planilhas precisa vir antes dos blocos de tratamento de linhas.')}if(nodes.some(n=>n.type==='filter-type'&&extractIndex>=0&&nodes.indexOf(n)>extractIndex))throw new Error('O filtro por extensão deve ficar antes da coleta de dados.');if(nodes.some(n=>n.type==='copy-files')&&extractIndex>=0)throw new Error('Para copiar planilhas, deixe a saída “Copiar arquivos” antes do bloco de coleta ou use uma rotina separada.');
  const log=[];let data=[];let sourceRoots=[];let extracted=false;let scenarioGroups=null;
  for(const node of nodes){const cfg=node.config||{};
    if(node.type==='source-folder'){if(!authorizedRoot(cfg.folder))throw new Error('A pasta de origem precisa estar acessível.');const base=path.resolve(cfg.folder);if(!fs.statSync(base).isDirectory())throw new Error('A origem escolhida não é uma pasta.');sourceRoots=[base];data=filesIn([base]);log.push(`${data.length} arquivo(s) encontrados na pasta de origem`)}
    else if(node.type==='source-workspace'){const workspace=(config().workspaces||[]).find(x=>x.id===cfg.workspaceId);if(!workspace)throw new Error('Escolha uma área de trabalho existente.');const paths=(workspace.items||workspace.folders||[]).map(x=>typeof x==='string'?x:x.path);if(paths.some(x=>!isAuthorizedFile(x)))throw new Error('Um item da área não está mais acessível. Atualize a área de trabalho e tente novamente.');sourceRoots=paths.filter(x=>{try{return fs.statSync(x).isDirectory()}catch{return false}}).map(x=>path.resolve(x));data=filesIn(paths);log.push(`${data.length} arquivo(s) encontrados na área “${workspace.name}”`)}
    else if(node.type==='filter-type'){const ext=new Set(String(cfg.extensions||'').toLowerCase().split(/[\s,;]+/).map(x=>x.replace(/^\./,'')).filter(Boolean));if(!ext.size)throw new Error('Informe pelo menos uma extensão no filtro de arquivos.');data=data.filter(x=>ext.has(x.type));log.push(`${data.length} arquivo(s) após o filtro de extensão`)}
    else if(node.type==='extract-data'){const headerRows=Number(cfg.headerRows||cfg.headerRow||1);if(!Number.isInteger(headerRows)||headerRows<1||headerRows>5)throw new Error('Informe de 1 a 5 linhas de cabeçalho.');data=readSpreadsheetRows(data,headerRows,cfg.skipTotals==='yes');extracted=true;log.push(`${data.length} linha(s) coletadas de planilhas Excel/CSV`)}
    else if(node.type==='filter-rows'){if(!extracted)throw new Error('O filtro de linhas precisa vir depois da coleta de planilhas.');const column=String(cfg.column||'').trim();if(!column)throw new Error('Informe o nome da coluna a filtrar.');if(!['equals','not-equals','contains','starts','ends','greater','greater-equal','less','less-equal','empty','not-empty'].includes(cfg.operator||'equals'))throw new Error('Escolha uma condição válida para o filtro.');if(!['empty','not-empty'].includes(cfg.operator||'equals')&&!String(cfg.value??'').trim())throw new Error('Informe o valor de comparação do filtro.');const filterColumns=[...new Set(data.flatMap(row=>Object.keys(row).filter(key=>key===column||key.endsWith(' · '+column))))];if(!filterColumns.length)throw new Error('A coluna “'+column+'” não foi encontrada. Confira o cabeçalho escolhido.');const before=data.length;data=data.filter(row=>{const values=[...new Set(filterColumns.map(key=>String(row[key]??'').trim()).filter(Boolean))];if(values.length>1)throw new Error('Há mais de um campo chamado “'+column+'” após o cruzamento. Informe o nome completo do campo da origem desejada.');return compareCell(values[0]||'',cfg.operator||'equals',cfg.value||'')});log.push((before-data.length)+' linha(s) removidas pelo filtro; '+data.length+' permanecem')}
    else if(node.type==='join-by-key'){if(!extracted)throw new Error('A combinação precisa vir depois da coleta de planilhas.');const key=String(cfg.keyColumn||'').trim();if(!key)throw new Error('Informe a coluna que identifica os registros para combinar planilhas.');if(data.some(row=>!Object.hasOwn(row,key)))throw new Error(`A chave “${key}” não existe em todas as planilhas.`);const sourcesFound=new Set(data.map(row=>row.__atlas_source_id||row.__atlas_file));if(sourcesFound.size<2)throw new Error('O bloco Combinar planilhas precisa receber dados de pelo menos dois arquivos diferentes.');const merged=new Map(),seen=new Set();for(const row of data){const value=String(row[key]??'').trim();if(!value)continue;const src=`${row.__atlas_source_id||row.__atlas_file}::${row.__atlas_sheet}::${value}`;if(seen.has(src))throw new Error(`A chave “${value}” aparece mais de uma vez em “${row.__atlas_file}”, aba “${row.__atlas_sheet}”. Corrija duplicidades antes de combinar.`);seen.add(src);const out=merged.get(value)||{[key]:row[key],__atlas_file:'Planilhas combinadas',__atlas_sheet:'Consolidado',__atlas_row:''};for(const column of Object.keys(row)){if(column.startsWith('__atlas_')||column===key)continue;const outputKey=`${row.__atlas_file} · ${row.__atlas_sheet} · ${column}`;out[outputKey]=row[column]}merged.set(value,out)}data=[...merged.values()];if(!data.length)throw new Error('Não há chaves preenchidas para combinar.');log.push(`${data.length} registro(s) combinados pela chave “${key}”`)}
    else if(node.type==='split-scenarios'){if(!extracted)throw new Error('A separação por cenários precisa vir depois da coleta de planilhas.');const column=String(cfg.column||'').trim();if(!column)throw new Error('Informe a coluna usada para separar os cenários.');const scenarioColumns=[...new Set(data.flatMap(row=>Object.keys(row).filter(key=>key===column||key.endsWith(' · '+column))))];if(!scenarioColumns.length)throw new Error('A coluna de cenário “'+column+'” não foi encontrada.');scenarioGroups=new Map();for(const row of data){const values=[...new Set(scenarioColumns.map(key=>String(row[key]??'').trim()).filter(Boolean))];if(values.length>1)throw new Error('Há mais de um valor para a coluna de cenário “'+column+'” após o cruzamento. Informe o nome completo do campo da origem desejada.');const key=values[0]||'Sem valor';if(!scenarioGroups.has(key))scenarioGroups.set(key,[]);scenarioGroups.get(key).push(row);if(scenarioGroups.size>30)throw new Error('Foram encontrados mais de 30 cenários. Refine os dados antes de exportar.')}log.push(scenarioGroups.size+' cenário(s) separados pela coluna “'+column+'”')}else if(node.type==='copy-files'){if(!data.length)throw new Error('Nenhum arquivo corresponde aos filtros. Nada foi copiado.');const dest=path.resolve(String(cfg.destination||''));if(!authorizedRoot(dest)||!fs.statSync(dest).isDirectory())throw new Error('Escolha uma pasta de destino acessível.');for(const root of sourceRoots)if(path.relative(root,dest)===''||(!path.relative(root,dest).startsWith('..'+path.sep)&&path.relative(root,dest)!=='..'&&!path.isAbsolute(path.relative(root,dest))))throw new Error('O destino não pode ficar dentro da origem.');if(data.some(file=>!file.path||!isAuthorizedFile(file.path)))throw new Error('A cópia só aceita arquivos acessíveis; confira se os filtros estão antes da saída.');const stage=fs.mkdtempSync(path.join(dest,'.atlas-staging-'));const staged=[],published=[],reserved=new Set();try{for(const file of data){const stagedPath=path.join(stage,`${staged.length}-${path.basename(file.path)}`);fs.copyFileSync(file.path,stagedPath);const target=uniqueDestination(dest,file.name,reserved);reserved.add(target);staged.push({from:stagedPath,to:target})}for(const item of staged){fs.renameSync(item.from,item.to);published.push(item.to)}}catch(error){for(const file of published)try{fs.unlinkSync(file)}catch{}throw new Error(`A cópia foi cancelada e revertida: ${error.message}`)}finally{try{fs.rmSync(stage,{recursive:true,force:true})}catch{}}log.push(`${published.length} arquivo(s) copiados para ${dest}`)}
    else if(node.type==='write-report'){if(!data.length)throw new Error('Nenhuma linha ou arquivo corresponde aos filtros. O relatório não foi criado.');const base=path.resolve(String(cfg.folder||''));if(!authorizedRoot(base)||!fs.statSync(base).isDirectory())throw new Error('Escolha uma pasta de destino acessível.');const dir=path.join(base,'Atlas_Hub_Resultados');fs.mkdirSync(dir,{recursive:true});const out=uniqueDestination(dir,`relatorio_${new Date().toISOString().replace(/[:.]/g,'-')}.csv`);let rows;if(extracted){const columns=[...new Set(data.flatMap(row=>Object.keys(row).filter(k=>!k.startsWith('__atlas_'))))];const headers=uniqueHeaders([...columns,'Arquivo de origem','Aba de origem','Linha de origem']);rows=[headers.map(x=>`"${x.replace(/"/g,'""')}"`).join(';'),...data.map(row=>[...columns.map(k=>row[k]),row.__atlas_file,row.__atlas_sheet,row.__atlas_row].map(x=>`"${String(x??'').replace(/"/g,'""')}"`).join(';'))]}else rows=['Arquivo;Tipo;Tamanho;Modificado',...data.map(f=>[f.name,f.type,f.size,new Date(f.modified).toLocaleString('pt-BR')].map(x=>`"${String(x??'').replace(/"/g,'""')}"`).join(';'))];fs.writeFileSync(out+'.tmp','\ufeff'+rows.join('\r\n'),'utf8');fs.renameSync(out+'.tmp',out);log.push(`Relatório criado em ${out}`)}
    else if(node.type==='write-workbook'){if(!data.length)throw new Error('Nenhuma linha corresponde aos filtros. A planilha de saída não foi criada.');if(!extracted)throw new Error('Inclua “Coletar dados de planilhas” antes de exportar uma pasta de trabalho.');const base=path.resolve(String(cfg.folder||''));if(!authorizedRoot(base)||!fs.statSync(base).isDirectory())throw new Error('Escolha uma pasta de destino acessível.');const rawName=String(cfg.fileName||'Atlas_Consolidado').trim();if(!rawName||/[<>:"|?*\\/]/.test(rawName)||/[. ]$/.test(rawName))throw new Error('Informe um nome de arquivo válido, sem caracteres especiais.');const dir=path.join(base,'Atlas_Hub_Resultados');fs.mkdirSync(dir,{recursive:true});const out=uniqueDestination(dir,rawName.toLowerCase().endsWith('.xlsx')?rawName:`${rawName}.xlsx`);const lib=xlsx(),book=lib.utils.book_new(),used=new Set();const groups=scenarioGroups||new Map([['Consolidado',data]]);for(const [scenario,items] of groups){const columns=[...new Set(items.flatMap(row=>Object.keys(row).filter(k=>!k.startsWith('__atlas_'))))];const headers=uniqueHeaders([...columns,'Arquivo de origem','Aba de origem','Linha de origem']);const metaHeaders=headers.slice(columns.length);const rows=items.map(row=>{const result={};columns.forEach(col=>result[col]=spreadsheetValue(row[col]));result[metaHeaders[0]]=row.__atlas_file||'';result[metaHeaders[1]]=row.__atlas_sheet||'';result[metaHeaders[2]]=row.__atlas_row||'';return result});const sheet=lib.utils.json_to_sheet(rows,{header:headers});lib.utils.book_append_sheet(book,sheet,safeSheetName(scenario,used))}if(!book.SheetNames.length)throw new Error('Nenhuma linha para exportar. Revise os filtros e cenários.');const temp=`${out}.tmp.xlsx`;try{lib.writeFile(book,temp,{bookType:'xlsx'});fs.renameSync(temp,out)}catch(error){try{if(fs.existsSync(temp))fs.unlinkSync(temp)}catch{}throw new Error(`Não foi possível salvar a planilha de saída: ${error.message}`)}log.push(`Pasta de trabalho criada com ${book.SheetNames.length} aba(s): ${out}`)}
  }
  return {log,items:data.length};
}
function previewVisualAutomation(flow){
  const nodes=Array.isArray(flow?.nodes)?flow.nodes:[],mode=nodes.some(n=>n.type==='extract-data')?'spreadsheet':'files';
  const sourceFolder=nodes.find(n=>n.type==='source-folder'),sourceWorkspace=nodes.find(n=>n.type==='source-workspace');
  if(!sourceFolder&&!sourceWorkspace)throw new Error('Escolha uma pasta ou área de trabalho como origem antes de analisar.');
  let paths=[];
  if(sourceFolder){const folder=path.resolve(String(sourceFolder.config?.folder||''));if(!authorizedRoot(folder)||!fs.existsSync(folder)||!fs.statSync(folder).isDirectory())throw new Error('A pasta de origem não está acessível neste perfil.');paths=[folder]}
  else{const workspace=(config().workspaces||[]).find(x=>x.id===sourceWorkspace.config?.workspaceId);if(!workspace)throw new Error('Escolha uma área de trabalho existente.');paths=(workspace.items||workspace.folders||[]).map(x=>typeof x==='string'?x:x.path);if(paths.some(x=>!isAuthorizedFile(x)))throw new Error('Um item da área de trabalho não está mais acessível. Atualize a área e tente novamente.')}
  let files=filesIn(paths);
  const filter=nodes.find(n=>n.type==='filter-type');if(filter){const ext=new Set(String(filter.config?.extensions||'').toLowerCase().split(/[\s,;]+/).map(x=>x.replace(/^\./,'')).filter(Boolean));if(ext.size)files=files.filter(x=>ext.has(x.type))}
  if(!files.length)throw new Error('Nenhum arquivo corresponde à origem e às extensões escolhidas.');
  let records=[],columns=[],sheets=[];
  if(mode==='spreadsheet'){
    const read=nodes.find(n=>n.type==='extract-data'),headerRows=Number(read?.config?.headerRows||1);if(!Number.isInteger(headerRows)||headerRows<1||headerRows>5)throw new Error('Informe de 1 a 5 linhas de cabeçalho.');
    records=readSpreadsheetRows(files,headerRows,read?.config?.skipTotals==='yes');
    columns=[...new Set(records.flatMap(row=>Object.keys(row).filter(k=>!k.startsWith('__atlas_'))))];
    sheets=[...new Set(records.map(row=>row.__atlas_file+' · '+row.__atlas_sheet))];
    for(const [type,key] of [['filter-rows','column'],['join-by-key','keyColumn'],['split-scenarios','column']]){const node=nodes.find(n=>n.type===type),name=String(node?.config?.[key]||'').trim();if(node&&name&&!columns.some(c=>c===name||c.endsWith(' · '+name)))throw new Error('A coluna “'+name+'” não apareceu nos cabeçalhos lidos. Confira a análise e ajuste o nome.')}
    const join=nodes.find(n=>n.type==='join-by-key');if(join){const key=String(join.config?.keyColumn||'').trim();if(!key)throw new Error('Informe a coluna-chave antes de analisar.');if(records.some(row=>!Object.hasOwn(row,key)))throw new Error('A coluna-chave “'+key+'” não existe em todas as planilhas.');if(new Set(records.map(row=>row.__atlas_source_id||row.__atlas_file)).size<2)throw new Error('A combinação precisa de pelo menos dois arquivos de planilha.');const seen=new Set();for(const row of records){const value=String(row[key]??'').trim();if(!value)continue;const item=String(row.__atlas_source_id||row.__atlas_file)+'::'+String(row.__atlas_sheet)+'::'+value;if(seen.has(item))throw new Error('A chave “'+value+'” aparece repetida na planilha “'+row.__atlas_file+'”, aba “'+row.__atlas_sheet+'”.');seen.add(item)}}
  }
  return {fileCount:files.length,fileNames:files.slice(0,8).map(x=>x.name),moreFiles:Math.max(0,files.length-8),rowCount:records.length,sheetCount:sheets.length,sheetNames:sheets.slice(0,8),columns:columns.slice(0,40),moreColumns:Math.max(0,columns.length-40),analyzedAt:new Date().toISOString()};
}
function isAuthorizedFile(file){const absolute=path.resolve(String(file||''));return Boolean(authorizedRoot(absolute))&&fs.existsSync(absolute)}
async function copyPath(source,destination){const stat=fs.statSync(source);if(stat.isDirectory())await fs.promises.cp(source,destination,{recursive:true,errorOnExist:true,force:false});else await fs.promises.copyFile(source,destination);return destination}
function uniqueDestination(folder,name,reserved=new Set()){const ext=path.extname(name),stem=path.basename(name,ext);let result=path.join(folder,name),n=1;while(fs.existsSync(result)||reserved.has(result)){result=path.join(folder,`${stem} (${n++})${ext}`)}return result}
async function cloneItem(target){const source=path.resolve(String(target||''));if(!isAuthorizedFile(source))throw new Error('Este item não está acessível.');const destinationRoot=managedCopyRoot();if(source===destinationRoot||destinationRoot.startsWith(source+(source.endsWith(path.sep)?'':path.sep)))throw new Error('Não é possível clonar a própria área de cópias.');fs.mkdirSync(destinationRoot,{recursive:true});const destination=uniqueDestination(destinationRoot,path.basename(source));await copyPath(source,destination);const c=config();c.folders=[...new Set([...(c.folders||[]),destinationRoot])];saveConfig(c);return {path:destination,root:destinationRoot}}
async function backupItem(target){const source=path.resolve(String(target||''));if(!isAuthorizedFile(source))throw new Error('Este item não está acessível.');const stamp=new Date().toISOString().replace(/[:.]/g,'-');const destinationRoot=path.join(app.getPath('userData'),'Backups',stamp);fs.mkdirSync(destinationRoot,{recursive:true});const destination=uniqueDestination(destinationRoot,path.basename(source));await copyPath(source,destination);return destination}
function saveItemMetadata(payload){const target=path.resolve(String(payload?.path||''));if(!isAuthorizedFile(target))throw new Error('Este item não está acessível.');const c=config(),old=(c.itemMeta||{})[target]||{};c.itemMeta=c.itemMeta||{};c.itemMeta[target]={...old,category:String(payload?.category??old.category??''),note:String(payload?.note??old.note??''),modifiedAt:new Date().toISOString()};saveConfig(c);return c.itemMeta[target]}
function addItemToWorkspace(payload){const c=config(),workspace=c.workspaces.find(x=>x.id===String(payload?.workspaceId||''));const item=path.resolve(String(payload?.path||''));if(!workspace)throw new Error('Escolha uma área de trabalho existente.');if(!isAuthorizedFile(item))throw new Error('Este item não está acessível.');const current=(workspace.items||workspace.folders||[]).map(x=>typeof x==='string'?{path:x,kind:fs.existsSync(x)&&fs.statSync(x).isDirectory()?'folder':'file'}:x);const kind=fs.statSync(item).isDirectory()?'folder':'file';workspace.items=[...current.filter(x=>x.path!==item),{path:item,kind}];workspace.folders=workspace.items.filter(x=>x.kind==='folder').map(x=>x.path);workspace.updatedAt=new Date().toISOString();saveConfig(c);return workspace}
function saveNote(note){
  const c=config(),title=String(note?.title||'').trim(),text=String(note?.text||'').trim();
  if(!title||!text)throw new Error('Preencha o título e o texto da anotação.');
  c.notes=c.notes||[];
  const id=String(note?.id||randomUUID()),i=c.notes.findIndex(x=>x.id===id),old=i>=0?c.notes[i]:null;
  const notifyAt=note?.notifyAt?new Date(note.notifyAt).toISOString():null;
  const next={id,title,text,priority:['baixa','normal','alta','urgente'].includes(note?.priority)?note.priority:'normal',
    notifyAt,notified:old?.notifyAt===notifyAt?Boolean(old.notified):false,updatedAt:new Date().toISOString()};
  if(old?.filePath)next.filePath=old.filePath;
  if(i<0)c.notes.unshift(next);else c.notes[i]=next;saveConfig(c);return next;
}
function deleteNote(id){const c=config();c.notes=(c.notes||[]).filter(n=>n.id!==String(id));saveConfig(c);return c.notes}
function notifyDueNotes(){const c=config(),now=Date.now();let changed=false;for(const note of c.notes||[]){if(note.notifyAt&&!note.notified&&new Date(note.notifyAt).getTime()<=now){if(Notification.isSupported()){
  const notification=new Notification({title:`${String(note.priority||'normal').toUpperCase()} · ${note.title}`,body:note.text.slice(0,240)});
  if(note.filePath)notification.on('click',()=>{
    if(!mainWindow||mainWindow.isDestroyed())return;
    if(mainWindow.isMinimized())mainWindow.restore();mainWindow.show();mainWindow.focus();
    mainWindow.webContents.send('explorer-reveal',note.filePath);
  });
  notification.show();
}note.notified=true;changed=true}}for(const flow of c.automations||[]){for(const node of flow.nodes||[]){const cfg=node.config||{};if(node.type==='notification'&&cfg.notifyAt&&!cfg.notified&&new Date(cfg.notifyAt).getTime()<=now){if(Notification.isSupported())new Notification({title:`${String(cfg.priority||'normal').toUpperCase()} · ${cfg.title||flow.name}`,body:String(cfg.text||flow.description||'').slice(0,240)}).show();cfg.notified=true;changed=true}}}if(changed)saveConfig(c)}
function createWindow(){const win=new BrowserWindow({width:1360,height:860,minWidth:1040,minHeight:680,show:false,backgroundColor:'#f4f7fb',icon:path.join(__dirname,'assets','atlas-hub.ico'),autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,nodeIntegration:false}});win.once('ready-to-show',()=>win.show());win.loadFile(path.join(__dirname,'renderer','index.html'));return win}
ipcMain.handle('config',()=>config());
ipcMain.handle('app-update-apply',async(event,version)=>{
  if(process.platform!=='win32')throw new Error('A instalação automática está disponível no Atlas Hub para Windows.');
  const newer=await autoUpdateDetector?.scan();
  if(newer&&compareVersions(newer.version,String(version||''))>0)throw new Error(`A versão ${newer.version} é mais recente. A oferta foi atualizada. Clique em Atualizar agora novamente.`);
  const currentVersion=app.getVersion(),candidate=autoUpdateDetector?.getCandidate(String(version||''));
  if(!candidate||compareVersions(candidate.version,currentVersion)<=0)throw new Error('A versão escolhida não está mais disponível. Verifique a pasta de atualizações novamente.');
  const staged=await stageInstaller(candidate,app.getPath('temp'));
  const installer=spawn(staged,[],{detached:true,stdio:'ignore',windowsHide:false});
  await new Promise((resolve,reject)=>{installer.once('spawn',resolve);installer.once('error',reject);});
  installer.unref();
  const win=BrowserWindow.fromWebContents(event.sender);
  if(win&&!win.isDestroyed())win.webContents.send('app-update-launching',{version:candidate.version});
  setTimeout(()=>app.quit(),500);
  return {started:true,version:candidate.version};
});
ipcMain.handle('roots',async(_,refresh)=>{await discoverNetworkShares(Boolean(refresh));return accessibleRoots()});
ipcMain.handle('managed-copy-root',()=>managedCopyRoot());
ipcMain.handle('is-managed-copy',(_,target)=>isManagedCopy(target));
ipcMain.handle('clone-item',(_,target)=>cloneItem(target));
ipcMain.handle('backup-item',(_,target)=>backupItem(target));
ipcMain.handle('save-item-metadata',(_,payload)=>saveItemMetadata(payload));
ipcMain.handle('add-item-to-workspace',(_,payload)=>addItemToWorkspace(payload));
ipcMain.handle('save-note',(_,note)=>saveNote(note));
ipcMain.handle('delete-note',(_,id)=>deleteNote(id));
ipcMain.handle('files',(_,folders)=>filesIn(folders||[]));
ipcMain.handle('choose-financial-root',async event=>{
  const win=BrowserWindow.fromWebContents(event.sender),options={title:'Selecionar pasta Financeiro',defaultPath:(await getFinancialRoot())||config().financialRoot||DEFAULT_FINANCE_ROOT,properties:['openDirectory']};
  const result=win?await dialog.showOpenDialog(win,options):await dialog.showOpenDialog(options);
  if(result.canceled||!result.filePaths[0])return false;
  const folder=path.resolve(result.filePaths[0]);
  if(!(await fs.promises.stat(folder)).isDirectory())throw new Error('Selecione uma pasta válida.');
  const c=config();c.financialRoot=folder;saveConfig(c);detectedFinancialRoot='';financialPaths.invalidate();
  return true;
});
ipcMain.handle('arrec-automation-list',async(_,mode,month,book)=>{
  const result=await arrecAutomation.list(mode,month,book);
  if(mode==='production'&&result.booksAvailable&&result.pdfsAvailable&&result.selectedBook&&!result.bookError){
    workActivity?.setReconciliation(month,result.pdfs);publishActivity();
  }
  return result;
});
ipcMain.handle('arrec-review-catalog',async(_,mode,month)=>arrecAutomation.catalog(mode,month));
ipcMain.handle('arrec-review-compare',async(_,mode,month,book,pdf)=>arrecAutomation.compare(mode,month,book,pdf));
ipcMain.handle('arrec-review-open-books',async(_,mode,month)=>arrecAutomation.openBooks(mode,month));
ipcMain.handle('arrec-review-open',async(_,mode,month,book)=>{
  const file=await arrecAutomation.openBook(mode,month,book);
  if(await arrecAutomation.isBookOpen(mode,month,book)){recordActivity(file,'Arrecadação');return true;}
  const error=await shell.openPath(file);
  if(error)throw new Error('Não foi possível abrir a planilha: '+error);
  recordActivity(file,'Arrecadação');return true;
});
ipcMain.handle('arrec-automation-prepare',async(_,mode,month,book,pdf)=>arrecAutomation.prepare(mode,month,book,pdf));
ipcMain.handle('arrec-automation-view-pdf',async(_,mode,month,name)=>arrecAutomation.viewPdf(mode,month,name));
ipcMain.handle('arrec-automation-pdf',async(_,token)=>arrecAutomation.readPdf(token));
ipcMain.handle('arrec-automation-run',async(event,token,testTotals=false)=>arrecAutomation.run(token,data=>{
  if(!event.sender.isDestroyed())event.sender.send('arrec-automation-progress',data);
},{testTotals:testTotals===true}));
ipcMain.handle('arrec-automation-undo-status',async(_,mode,month,book)=>arrecAutomation.undoStatus(mode,month,book));
ipcMain.handle('arrec-automation-undo',async(event,mode,month,book,journal)=>arrecAutomation.undo(mode,month,book,journal,data=>{
  if(!event.sender.isDestroyed())event.sender.send('arrec-automation-progress',data);
}));
ipcMain.handle('arrec-automation-root',async event=>{
  const win=BrowserWindow.fromWebContents(event.sender);
  const options={title:'Selecionar pasta de testes de arrecadação',defaultPath:config().arrecTestRoot||String.raw`U:\Testes\Arrecadação`,properties:['openDirectory']};
  const result=win?await dialog.showOpenDialog(win,options):await dialog.showOpenDialog(options);
  if(result.canceled||!result.filePaths[0])return false;
  const root=path.resolve(result.filePaths[0]);
  if(!(await fs.promises.stat(root)).isDirectory())throw new Error('Pasta inválida.');
  const c=config();c.arrecTestRoot=root;saveConfig(c);return true;
});
ipcMain.handle('arrecadacao-list',async(_,refresh)=>{
  const root=await getFinancialRoot(refresh===true);
  if(!root)return {folder:path.join(config().financialRoot||DEFAULT_FINANCE_ROOT,ARREC_SUB),available:false,files:[],unreadable:0};
  return arrecadacaoLibrary.listArrecadacao(path.join(root,ARREC_SUB),refresh===true);
});
ipcMain.handle('arrecadacao-preview',async(_,name,sheet,offset,columns)=>arrecadacaoLibrary.previewArrecadacao(name,sheet,offset,columns,path.join(await requireFinancialRoot(),ARREC_SUB)));
ipcMain.handle('arrecadacao-open',async(_,name)=>{
  const file=await arrecadacaoLibrary.resolveArrecadacao(name,path.join(await requireFinancialRoot(),ARREC_SUB));
  const error=await shell.openPath(file);
  if(error)throw new Error('Não foi possível abrir a planilha no Excel: '+error);
  recordActivity(file,'Arrecadação');return true;
});
ipcMain.handle('finance-list',async(_,refresh)=>{
  const root=await getFinancialRoot(refresh===true);
  if(!root)return {folder:config().financialRoot||DEFAULT_FINANCE_ROOT,available:false,files:[],unreadable:0};
  return financeLibrary.listFinanceiro(root,refresh===true);
});
ipcMain.handle('finance-preview',async(_,name,sheet)=>financeLibrary.previewFinanceiro(name,sheet,await requireFinancialRoot()));
ipcMain.handle('finance-open',async(_,name)=>{
  const file=await financeLibrary.resolveFinanceiro(name,await requireFinancialRoot());
  const error=await shell.openPath(file);
  if(error)throw new Error('Não foi possível abrir a planilha no Excel: '+error);
  recordActivity(file,'Financeiro');return true;
});
ipcMain.handle('open-file',async(_,file)=>{if(!isAuthorizedFile(file))throw new Error('O arquivo não está em uma pasta autorizada.');const absolute=path.resolve(String(file));const error=await shell.openPath(absolute);if(error)throw new Error(`Não foi possível abrir o arquivo: ${error}`);recordActivity(absolute,'Explorador');return true});
ipcMain.handle('run-automation',(_,payload)=>{const c=config();const base=c.folders[0]||app.getPath('desktop');const out=path.join(base,'Atlas_Hub_Resultados');fs.mkdirSync(out,{recursive:true});const file=path.join(out,'detalhamento_'+new Date().toISOString().replace(/[:.]/g,'-')+'.txt');fs.writeFileSync(file,'ATLAS HUB — DETALHAMENTO\n\nArquivos confirmados:\n'+payload.files.map(x=>x.path).join('\n')+'\n\nEtapa concluída em '+new Date().toLocaleString('pt-BR'),'utf8');return file});
ipcMain.handle('work-activity-get',()=>workActivity?.snapshot()||null);
ipcMain.handle('workspace-panel-save',(_,action,payload)=>{
  const c=config();c.workspacePanel=updateWorkspacePanel(c.workspacePanel,action,payload,isAuthorizedFile);
  saveConfig(c);return c.workspacePanel;
});
ipcMain.handle('workspace-pick',async(event,kind)=>{
  if(!['file','folder'].includes(kind))throw new Error('Tipo inválido.');
  const win=BrowserWindow.fromWebContents(event.sender);
  const result=await dialog.showOpenDialog(win,{title:kind==='folder'?'Selecionar pasta':'Selecionar arquivos',
    properties:kind==='folder'?['openDirectory']:['openFile','multiSelections']});
  if(result.canceled)return [];
  const c=config();c.folders=c.folders||[];const items=[];
  for(const selected of result.filePaths){
    const file=path.resolve(selected),stat=await fs.promises.stat(file);
    if(kind==='folder'?!stat.isDirectory():!stat.isFile())continue;
    if(!isAuthorizedFile(file)){const root=stat.isDirectory()?file:path.dirname(file);if(!c.folders.includes(root))c.folders.push(root);}
    items.push({path:file,kind:stat.isDirectory()?'folder':'file'});
  }
  saveConfig(c);return items;
});
ipcMain.handle('workspace-drop',async(_,paths)=>{
  if(!Array.isArray(paths)||paths.length>30)throw new Error('Selecione até 30 itens.');
  const c=config();c.folders=c.folders||[];const items=[];
  for(const selected of paths){
    if(typeof selected!=='string'||!path.isAbsolute(selected))continue;
    const file=path.resolve(selected),stat=await fs.promises.stat(file);
    if(!stat.isDirectory()&&!stat.isFile())continue;
    if(!isAuthorizedFile(file)){const root=stat.isDirectory()?file:path.dirname(file);if(!c.folders.includes(root))c.folders.push(root);}
    items.push({path:file,kind:stat.isDirectory()?'folder':'file'});
  }
  saveConfig(c);return items;
});
ipcMain.handle('work-activity-refresh',()=>scanWorkActivity());
ipcMain.handle('work-activity-read',(_,id)=>{const result=workActivity.acknowledge(id);publishActivity();return result;});
ipcMain.handle('work-activity-open',async(_,target)=>{
  const file=workActivity.resolveIndexed(target);
  const stat=await fs.promises.stat(file);if(!stat.isFile())throw new Error('Arquivo indisponível.');
  const error=await shell.openPath(file);if(error)throw new Error('Não foi possível abrir o arquivo: '+error);
  recordActivity(file,'Atlas');return true;
});
ipcMain.handle('work-activity-view',async(_,area,name,month)=>{
  const root=await requireFinancialRoot();let file;
  if(area==='arrec-book')file=await arrecadacaoLibrary.resolveArrecadacao(name,path.join(root,ARREC_SUB));
  else if(area==='finance-book')file=await financeLibrary.resolveFinanceiro(name,root);
  else if(area==='arrec-pdf'){
    const catalog=await arrecAutomation.catalog('production',Number(month));
    if(!catalog.pdfs.includes(name))throw new Error('PDF inválido.');
    file=path.join(catalog.folders.pdfs,name);
  }else throw new Error('Área inválida.');
  recordActivity(file,area==='finance-book'?'Financeiro':'Arrecadação');return true;
});
ipcMain.handle('work-task-save',(_,task)=>{
  const c=config();c.tasks=c.tasks||[];
  const existing=c.tasks.find(t=>t.id===String(task?.id||''));
  const title=String(task?.title||existing?.title||'').trim().slice(0,160);
  if(!title)throw new Error('Informe o título da tarefa.');
  const due=String(task?.due??existing?.due??'');
  if(due&&!/^\d{4}-\d{2}-\d{2}$/.test(due))throw new Error('Data inválida.');
  const next={id:existing?.id||randomUUID(),title,due,done:typeof task?.done==='boolean'?task.done:!!existing?.done,
    priority:['normal','alta','urgente'].includes(task?.priority)?task.priority:existing?.priority||'normal',updatedAt:new Date().toISOString()};
  c.tasks=c.tasks.filter(t=>t.id!==next.id);c.tasks.push(next);saveConfig(c);return c.tasks;
});
ipcMain.handle('user-profile',()=>userProfile());
ipcMain.handle('list-directory',(_,folder)=>listDirectory(folder));
ipcMain.handle('create-folder',(_,payload)=>createFolder(payload?.parent,payload?.name));
ipcMain.handle('rename-item',(_,payload)=>renameItem(payload?.path,payload?.name));
ipcMain.handle('trash-item',async(_,target)=>{const absolute=path.resolve(String(target||''));if(!isManagedCopy(absolute)||absolute===managedCopyRoot())throw new Error('Só é possível mover itens da cópia de trabalho do Atlas para a Lixeira.');if(!isAuthorizedFile(absolute))throw new Error('Este item não está em uma pasta autorizada.');await shell.trashItem(absolute);const c=config();c.favorites=(c.favorites||[]).filter(x=>x!==absolute);saveConfig(c);return true});
ipcMain.handle('toggle-favorite',(_,target)=>toggleFavorite(target));
ipcMain.handle('explorer-locations',(_,refresh)=>explorerLocations(Boolean(refresh)));
ipcMain.handle('explorer-list',async(_,folder)=>{
  const items=await explorerService.directory(folder),c=config();
  const root=await getFinancialRoot(),reconciliation=workActivity?.snapshot().reconciliation||{};
  const summaryRoot=root?path.join(root,ARREC_SUB,'Resumo diário de arrecadação'):'';
  return items.map(item=>{
    const rel=summaryRoot?path.relative(summaryRoot,item.path).split(path.sep):[];
    const month=rel.length===2?Number(rel[0].slice(0,2)):0;
    const status=month>=1&&month<=12?reconciliation[String(month)]?.pdfs?.find(p=>p.name===item.name)?.state:'';
    return {...item,status:status||'',category:c.itemMeta?.[item.path]?.category||'',favorite:(c.favorites||[]).includes(item.path)};
  });
});
ipcMain.handle('explorer-preview',(_,file,options)=>explorerService.preview(file,options));
ipcMain.handle('explorer-search',async(event,folder,query)=>{
  const key=event.sender.id;explorerSearches.get(key)?.abort();
  const controller=new AbortController();explorerSearches.set(key,controller);
  try{return await explorerService.search(folder,query,controller.signal);}
  finally{if(explorerSearches.get(key)===controller)explorerSearches.delete(key);}
});
ipcMain.handle('explorer-create-folder',(_,parent,name)=>explorerService.createFolder(parent,name));
ipcMain.handle('explorer-connect',async event=>{
  const win=BrowserWindow.fromWebContents(event.sender);
  const result=await dialog.showOpenDialog(win,{title:'Conectar pasta ao Explorador',properties:['openDirectory']});
  if(result.canceled||!result.filePaths[0])return '';
  const folder=path.resolve(result.filePaths[0]);if(!(await fs.promises.stat(folder)).isDirectory())throw new Error('Pasta inválida.');
  const c=config();c.folders=[...new Set([...(c.folders||[]),folder])];saveConfig(c);return folder;
});
ipcMain.handle('explorer-import',async(event,parent)=>{
  const win=BrowserWindow.fromWebContents(event.sender);
  await explorerService.statAuthorized(parent);
  const result=await dialog.showOpenDialog(win,{title:'Selecionar arquivos para copiar',properties:['openFile','multiSelections']});
  return result.canceled?[]:explorerService.copySelected(parent,result.filePaths);
});
ipcMain.handle('explorer-reminder-save',async(_,payload)=>{
  const {file}=await explorerService.statAuthorized(payload?.path);
  const text=String(payload?.text||'').trim().slice(0,1000);
  if(!text)throw new Error('Informe a descrição do lembrete.');
  const notifyAt=reminderDate(payload?.notifyAt),c=config();
  const existing=payload?.id?(c.notes||[]).find(n=>n.id===payload.id&&n.filePath===file):null;
  if(payload?.id&&!existing)throw new Error('Lembrete não encontrado para este item.');
  const next={id:existing?.id||randomUUID(),title:'Lembrete · '+path.basename(file),text,priority:'normal',notifyAt,notified:false,filePath:file,updatedAt:new Date().toISOString()};
  c.notes=c.notes||[];c.notes=c.notes.filter(n=>n.id!==next.id);c.notes.unshift(next);saveConfig(c);return next;
});
ipcMain.handle('explorer-reminder-delete',(_,id)=>{
  const c=config();c.notes=(c.notes||[]).filter(n=>!(n.id===id&&n.filePath));saveConfig(c);return true;
});
ipcMain.handle('explorer-favorite-remove',(_,target)=>{
  const c=config();c.favorites=(c.favorites||[]).filter(p=>p!==target);saveConfig(c);return c.favorites;
});

ipcMain.handle('save-workspace',(_,workspace)=>saveWorkspace(workspace));
ipcMain.handle('delete-workspace',(_,id)=>{const c=config();c.workspaces=c.workspaces.filter(x=>x.id!==id);saveConfig(c);return c.workspaces});
ipcMain.handle('save-automation',(_,flow)=>saveAutomation(flow));
ipcMain.handle('delete-automation',(_,id)=>{const c=config();c.automations=c.automations.filter(x=>x.id!==id);saveConfig(c);return c.automations});
ipcMain.handle('preview-visual-automation',(_,flow)=>previewVisualAutomation(flow));
ipcMain.handle('pick-bank-pdfs',async()=>{const result=await dialog.showOpenDialog({properties:['openFile','multiSelections'],filters:[{name:'Arquivos PDF',extensions:['pdf']}]});return result.canceled?[]:result.filePaths.filter(isAuthorizedFile)});
ipcMain.handle('pick-bank-pdf-output',async(_,defaultPath,preferLibrary)=>{let destination=String(defaultPath||'Extratos_Unificados.pdf');if(preferLibrary){try{const folder=await getPdfFolder();if(folder&&(await fs.promises.stat(folder)).isDirectory())destination=path.join(folder,path.basename(destination));}catch{}}const result=await dialog.showSaveDialog({title:'Salvar PDF unificado',buttonLabel:'Salvar PDF',defaultPath:destination,filters:[{name:'Arquivo PDF',extensions:['pdf']}]});if(result.canceled||!result.filePath)return '';return path.extname(result.filePath).toLowerCase()==='.pdf'?result.filePath:`${result.filePath}.pdf`});
ipcMain.handle('pick-bank-workbook',async()=>{const result=await dialog.showOpenDialog({properties:['openFile'],filters:[{name:'Pasta de trabalho Excel',extensions:['xlsx']}]});return result.canceled?'':(result.filePaths||[]).find(isAuthorizedFile)||''});
ipcMain.handle('last-ordering-workbook',()=>{
  const file=config().lastOrderingWorkbook;
  try{return file&&/\.xlsx$/i.test(file)&&isAuthorizedFile(file)&&fs.statSync(file).isFile()?file:''}catch{return ''}
});
ipcMain.handle('analyze-daily-bank-batch',async(event,payload)=>{
  if(payload?.mode!=='merge')return bankAutomation.analyzeDailyBatch(payload,isAuthorizedFile);
  const {inspectMergePlan,moveBlockedDocuments,blockingDirectory}=require('./bank-extras');
  const {samePath}=require('./daily-bank-watcher');
  if(!Array.isArray(payload.pdfPaths)||payload.pdfPaths.length>250)return bankAutomation.analyzeDailyBatch(payload,isAuthorizedFile);
  if(payload.outputPath&&payload.pdfPaths.some(file=>samePath(file,payload.outputPath)))
    throw new Error('O arquivo de saída não pode substituir um dos PDFs selecionados.');
  const plan=await inspectMergePlan(payload.pdfPaths,bankAutomation,isAuthorizedFile);
  if(!plan||!plan.extras.length)return bankAutomation.analyzeDailyBatch(payload,isAuthorizedFile);
  const {extras}=plan;
  const DAILY_ROOT=await getDailyRoot();
  if(!DAILY_ROOT)throw new Error('Pasta de extratos indisponível para encaminhar documentos excedentes.');
  const session=await bankAutomation.analyzeDailyBatch({...payload,pdfPaths:plan.files,date:plan.date},isAuthorizedFile);
  if(session.mergeIssues.length)return session;
  let results;
  try{results=await moveBlockedDocuments(DAILY_ROOT,extras,isAuthorizedFile);}
  catch(error){results=extras.map(item=>({name:path.basename(item.file),moved:false,error:error.message}));}
  const win=BrowserWindow.fromWebContents(event.sender);
  const lines=results.map(item=>item.moved?item.name+' → '+item.destination+' · '+item.reason:item.name+' · Não movido: '+item.error);
  const options={type:results.some(x=>!x.moved)?'warning':'info',title:'Documentos excedentes · Atlas Hub',
    message:'Resultado do encaminhamento para BLOQUEIO',detail:lines.join('\n')+'\nPasta: '+blockingDirectory(DAILY_ROOT),buttons:['Entendi']};
  if(win)await dialog.showMessageBox(win,options);else await dialog.showMessageBox(options);
  const failures=results.filter(x=>!x.moved);
  if(failures.length)session.mergeIssues.push(...failures.map(x=>({accountKey:'',files:[x.name],problems:['Não foi possível mover para BLOQUEIO: '+x.error]})));
  return session;
});
ipcMain.handle('approve-daily-bank-sheet',(_,sessionId,sheetId,decision,edits)=>bankAutomation.approveDailySheet(sessionId,sheetId,decision,edits));
// Remember only a PDF that was successfully written by the merge routine.
function rememberUnifiedPdf(result){
  if(!result?.mergedPdf)return result;
  try{
    const c=config();
    c.lastUnifiedPdf={path:path.resolve(result.mergedPdf),savedAt:new Date().toISOString()};
    if(result.orderingWorkbook)c.lastOrderingWorkbook=path.resolve(result.orderingWorkbook);
    saveConfig(c);
  }catch(error){return {...result,rememberWarning:'O PDF foi criado, mas o Atlas não conseguiu memorizar o caminho.'};}
  return result;
}
ipcMain.handle('run-daily-bank-merge',async(_,sessionId)=>{const result=await dailyBank.registerResult(rememberUnifiedPdf(await bankAutomation.runDailyMergeBatch(sessionId)));const previewId=randomUUID();mergePreviews.set(previewId,result.mergedPdf);while(mergePreviews.size>4)mergePreviews.delete(mergePreviews.keys().next().value);return {...result,previewId}});
ipcMain.handle('read-merge-preview',async(_,id)=>{const file=mergePreviews.get(String(id));if(!file)throw new Error('A prévia expirou. Abra o PDF pelo botão de resultado.');return new Uint8Array(await fs.promises.readFile(file))});
ipcMain.handle('open-merge-preview',async(_,id)=>{const file=mergePreviews.get(String(id));if(!file)throw new Error('A prévia expirou.');const error=await shell.openPath(file);if(error)throw new Error(error);return true});
ipcMain.handle('release-merge-preview',(_,id)=>mergePreviews.delete(String(id)));
ipcMain.handle('finalize-daily-bank-batch',async(_,sessionId)=>{const result=await dailyBank.registerResult(rememberUnifiedPdf(await bankAutomation.finalizeDailyBatch(sessionId)));if(result.mergedPdf){const openError=await shell.openPath(result.mergedPdf);return {...result,openError:openError||''}}return result});
ipcMain.handle('open-generated-pdf',async(_,target)=>{const file=path.resolve(String(target||''));if(path.extname(file).toLowerCase()!=='.pdf'||!fs.existsSync(file)||!fs.statSync(file).isFile())throw new Error('O PDF gerado não está disponível para abertura.');const error=await shell.openPath(file);if(error)throw new Error(`Não foi possível abrir o PDF: ${error}`);return true});
ipcMain.handle('cancel-daily-bank-batch',(_,sessionId)=>bankAutomation.cancelDailyBatch(sessionId));
ipcMain.handle('run-visual-automation',(_,flow)=>{const result=runVisualAutomation(flow);const c=config();const record={id:`run-${Date.now()}`,name:String(flow?.name||'Automação'),ranAt:new Date().toISOString(),items:result.items,log:result.log};c.history=[record,...(c.history||[])].slice(0,100);saveConfig(c);return {...result,history:record}});
app.whenReady().then(()=>{workActivity=createWorkActivity({storeFile:path.join(app.getPath('userData'),'work-activity.json'),getRoot:getFinancialRoot});
registerPdfPreviewProtocol();if(process.platform==='win32')app.setAppUserModelId('br.detran.atlashub');mainWindow=createWindow();mainWindow.webContents.once('did-finish-load',()=>{
void scanWorkActivity().catch(()=>{});activityTimer=setInterval(()=>void scanWorkActivity().catch(()=>{}),120000);
dailyBank.start();if(process.platform==='win32'){autoUpdateDetector=createAutoUpdateDetector({getDirectory:updateDirectoryResolver,currentVersion:()=>app.getVersion(),onAvailable:update=>{if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('app-update-available',update)}});autoUpdateDetector.start()}});accountAutomation.start();notifyDueNotes();setInterval(notifyDueNotes,15000)});app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit()});


app.on('before-quit',()=>{require('./workbook-session-cache').closeWorkbookCache();clearInterval(activityTimer);dailyBank.stop();accountAutomation.stop();autoUpdateDetector?.stop()});
