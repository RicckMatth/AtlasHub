(() => {
  const $ = id => document.getElementById(id);
  const model = { folders: [], workspaces: [], automations: [], history: [], favorites: [], notes: [], itemMeta: {}, selectedPaths: new Set(), pendingWorkspaceItems: [], contextPath: null, flowPreview: null, profile: null, currentFolder: null, entries: [], flow: null, dragged: -1, bankPaths: [], bankWorkbook: '', bankOutputPath: '', bankSession: null, bankIndex: 0, bankOutput: null, bankDecisions: {}, bankMode: 'merge' };
  let stopMergePreview=()=>{},queuedDailyBatch=null,dailySourceDate='';
  const pageTitles = {home:'Visão geral',explorer:'Explorador',workspaces:'Áreas de trabalho',automations:'Automações',financeiro:'Financeiro',arrecadacao:'Arrecadação',pdfs:'Extratos diarios',notes:'Notas'};
  const nodeTypes = {
    'source-folder': {title:'Buscar arquivos',kind:'Origem',icon:'▤',className:'node-source'},
    'source-workspace': {title:'Ler área de trabalho',kind:'Origem',icon:'▦',className:'node-source'},
    'filter-type': {title:'Filtrar por tipo',kind:'Condição',icon:'⌕',className:'node-filter'},
    'extract-data': {title:'Coletar dados de planilhas',kind:'Leitura',icon:'▧',className:'node-report'},
    'filter-rows': {title:'Filtrar linhas',kind:'Condição',icon:'⌕',className:'node-filter'},
    'join-by-key': {title:'Combinar planilhas por chave',kind:'Tratamento',icon:'⋈',className:'node-source'},
    'split-scenarios': {title:'Separar cenários',kind:'Tratamento',icon:'⑂',className:'node-report'},
    'write-workbook': {title:'Gerar planilha consolidada',kind:'Saída',icon:'▧',className:'node-copy'},
    'notification': {title:'Agendar notificação',kind:'Aviso',icon:'◷',className:'node-filter'},
    'copy-files': {title:'Copiar arquivos',kind:'Ação',icon:'⇢',className:'node-copy'},
    'write-report': {title:'Gerar inventário',kind:'Saída',icon:'▧',className:'node-report'}
  };
  const formatBytes = n => n < 1024 ? `${n} B` : n < 1048576 ? `${(n/1024).toFixed(1)} KB` : `${(n/1048576).toFixed(1)} MB`;
  const escape = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const rootLabel = p => String(p||'').split(/[\\/]/).filter(Boolean).at(-1) || p;
  function toast(message, error=false) { const el=$('toast'); el.textContent=message;el.classList.toggle('error',error);el.classList.add('visible');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('visible'),3800); }
  const lockedPages=new Set(['automations']);
  const navIcons={
    home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
    explorer:'<path d="M3 7h7l2 2h9v10H3z"/><path d="M3 7V5h7l2 2"/>',
    workspaces:'<rect x="3" y="4" width="8" height="7" rx="1.5"/><rect x="14" y="4" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="8" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    automations:'<path d="m13 2-9 12h7l-1 8 10-13h-7z"/>',
    arrecadacao:'<path d="M4 20h16M6 16v-5m6 5V7m6 9V4"/><path d="M4 7l5-3"/>',
    financeiro:'<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 10h18M8 15h3m4 0h2"/>',
    pdfs:'<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v6h5M9 13h7m-7 4h5"/>',
    notes:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h4"/>'
  };
  document.querySelectorAll('.nav-item').forEach(button=>{
    const icon=button.querySelector('.nav-icon'),shape=navIcons[button.dataset.page];
    if(icon&&shape)icon.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+shape+'</svg>';
  });
  let homeEntryTimer=null;
  function animateHomeEntry(){const home=$('page-home');if(!home||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;clearTimeout(homeEntryTimer);home.classList.remove('home-entering');void home.offsetWidth;home.classList.add('home-entering');homeEntryTimer=setTimeout(()=>home.classList.remove('home-entering'),1500);}
  function showPage(name) { if(lockedPages.has(name))return; document.querySelectorAll('.page').forEach(p=>p.classList.toggle('active',p.id===`page-${name}`));document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.page===name));$('pageLabel').textContent=pageTitles[name]||name;if(name==='home')animateHomeEntry();if(name==='explorer'){document.querySelector('.page-wrap').scrollTop=0;window.atlasExplorer?.activate();}if(name==='workspaces')renderWorkspaces();if(name==='automations')renderAutomations();if(name==='notes')renderNotes();if(name==='pdfs')openPdfLibraryPage();if(name==='financeiro')loadFinanceiro();if(name==='arrecadacao')loadArrecadacao(); }
  let financeFiles=[],financeListVersion=0,financePreviewVersion=0,financeSelected='';
  const financePreviews=new Map(),arrecPreviews=new Map();
  function cachedPreview(cache,key,load){
    if(!cache.has(key)){
      const pending=Promise.resolve().then(load);cache.set(key,pending);
      pending.catch(()=>{if(cache.get(key)===pending)cache.delete(key);});
    }
    return cache.get(key);
  }
  const financePreviewCached=(name,sheet)=>cachedPreview(financePreviews,JSON.stringify([name,sheet||'']),()=>window.atlas.financePreview(name,sheet));
  const arrecPreviewCached=(name,sheet,row=0,col=0)=>cachedPreview(arrecPreviews,JSON.stringify([name,sheet||'',row,col]),()=>window.atlas.arrecadacaoPreview(name,sheet,row,col));
  function financeGrid(rows,mini=false){
    const table=document.createElement('table'),body=document.createElement('tbody');
    const data=mini?rows.slice(0,7):rows;
    for(const row of data){
      const tr=document.createElement('tr');
      for(const value of (mini?row.slice(0,6):row)){
        const td=document.createElement('td');td.textContent=value;tr.append(td);
      }
      body.append(tr);
    }
    table.append(body);return table;
  }
  function drawFinanceCards(){
    const root=$('finance-cards'),query=$('finance-search').value.trim().toLocaleLowerCase('pt-BR');
    root.replaceChildren();
    const files=financeFiles.filter(file=>file.name.toLocaleLowerCase('pt-BR').includes(query));
    if(!files.length){const empty=document.createElement('p');empty.className='finance-empty';empty.textContent='Nenhuma planilha mensal correspondente.';root.append(empty);return;}
    const version=++financeListVersion,queue=[];
    for(const file of files){
      const card=document.createElement('button'),thumb=document.createElement('div'),info=document.createElement('div');
      card.className='finance-card';thumb.className='finance-thumb';thumb.textContent='Carregando prévia…';info.className='finance-card-info';
      const title=document.createElement('b'),meta=document.createElement('small');title.textContent=file.name.replace(/\.(xlsx|xlsm)$/i,'');meta.textContent=file.sheetNames.length+' abas · Abrir prévia →';
      info.append(title,meta);card.append(thumb,info);root.append(card);
      card.onclick=()=>showFinancePreview(file);
      queue.push({file,thumb});
    }
    let cursor=0;
    async function worker(){
      while(cursor<queue.length&&version===financeListVersion){
        const {file,thumb}=queue[cursor++];
        try{const preview=await financePreviewCached(file.name);if(version===financeListVersion){thumb.replaceChildren(financeGrid(preview.rows,true));}}
        catch{thumb.textContent='Prévia indisponível';}
      }
    }
    void Promise.all([worker(),worker()]);
  }
  async function loadFinanceiro(refresh=false){
    if(!refresh&&(loadFinanceiro.loaded||loadFinanceiro.loading))return;
    if(refresh){financePreviews.clear();financeListVersion++;financePreviewVersion++;}
    loadFinanceiro.loading=true;
    const request=++loadFinanceiro.request;
    $('finance-status').textContent='Consultando a pasta financeira…';
    try{
      const result=await window.atlas.financeList(refresh);if(request!==loadFinanceiro.request)return;
      loadFinanceiro.loaded=result.available&&!result.unreadable;
      clearTimeout(loadFinanceiro.retryTimer);
      if(result.available&&result.unreadable)loadFinanceiro.retryTimer=setTimeout(()=>void loadFinanceiro(),15000);
      $('finance-folder').textContent=result.folder;financeFiles=result.files;
      $('finance-status').textContent=!result.available?'Pasta indisponível. Verifique a unidade de rede ou altere a pasta.':result.files.length+' planilha(s) mensal(is) encontrada(s).'+(result.unreadable?' Alguns arquivos não puderam ser lidos.':'');
      drawFinanceCards();
    }catch(error){if(request===loadFinanceiro.request)$('finance-status').textContent=error.message||'Não foi possível consultar a pasta.';}
    finally{if(request===loadFinanceiro.request)loadFinanceiro.loading=false;}
  }
  loadFinanceiro.request=0;
  async function showFinancePreview(file,sheet){
    if(!sheet)void window.atlas.recordActivityView('finance-book',file.name).catch(()=>{});
    financeSelected=file.name;
    $('finance-cards').hidden=true;$('finance-status').hidden=true;$('finance-preview').hidden=false;
    $('finance-title').textContent=file.name;
    const request=++financePreviewVersion;
    $('finance-preview-status').textContent='Carregando a aba…';$('finance-grid').replaceChildren();
    try{
      const preview=await financePreviewCached(file.name,sheet);
      if(request!==financePreviewVersion)return;
      const tabs=$('finance-tabs');tabs.replaceChildren();
      for(const name of preview.sheetNames){
        const tab=document.createElement('button');tab.textContent=name;tab.classList.toggle('active',name===preview.sheet);
        tab.onclick=()=>showFinancePreview(file,name);tabs.append(tab);
      }
      $('finance-grid').replaceChildren(financeGrid(preview.rows));
      $('finance-preview-status').textContent='Prévia das primeiras 24 linhas e 12 colunas · Somente leitura';
    }catch(error){if(request===financePreviewVersion)$('finance-preview-status').textContent=error.message||'Não foi possível ler a aba.';}
  }
  $('finance-folder-select').onclick=async()=>{
    try{
      if(!await window.atlas.chooseFinancialRoot())return;
      loadFinanceiro.loaded=false;loadArrecadacao.loaded=false;
      await Promise.all([loadFinanceiro(true),loadArrecadacao(true)]);
      toast('Pasta financeira atualizada.');
    }catch(error){toast(error.message,true);}
  };
  $('finance-back').onclick=()=>{financePreviewVersion++;financeSelected='';$('finance-preview').hidden=true;$('finance-cards').hidden=false;$('finance-status').hidden=false;};
  $('finance-open').onclick=async()=>{try{if(financeSelected)await window.atlas.financeOpen(financeSelected);}catch(error){toast(error.message,true);}};
  $('finance-refresh').onclick=()=>loadFinanceiro(true);
  $('finance-search').oninput=drawFinanceCards;
  let arrecFiles=[],arrecListVersion=0,arrecPreviewVersion=0,arrecSelected=null,arrecSheet='',arrecOffset=0,arrecColumn=0;
  const arrecPlain=value=>String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');
  function drawArrecCards(){
    const root=$('arrec-cards'),query=arrecPlain($('arrec-search').value.trim()),version=++arrecListVersion;
    root.replaceChildren();
    const files=arrecFiles.filter(file=>arrecPlain(file.name).includes(query));
    if(!files.length){const empty=document.createElement('p');empty.className='finance-empty';empty.textContent='Nenhuma planilha correspondente.';root.append(empty);return;}
    const queue=[];
    for(const file of files){
      const card=document.createElement('button'),thumb=document.createElement('div'),info=document.createElement('div');
      card.className='finance-card';thumb.className='finance-thumb';thumb.textContent='Carregando prévia…';info.className='finance-card-info';
      const title=document.createElement('b'),meta=document.createElement('small');title.textContent=file.name.replace(/\.(xls|xlsx|xlsm|xlsb)$/i,'');meta.textContent=file.sheetNames.length+' abas · Abrir prévia →';
      info.append(title,meta);card.append(thumb,info);
      if(file.month){const chip=document.createElement('span');chip.className='month-chip';chip.textContent=String(file.month).padStart(2,'0');chip.title='Mês da planilha';card.append(chip);}
      root.append(card);card.onclick=()=>showArrecPreview(file);
      queue.push({file,thumb});
    }
    let cursor=0;
    async function worker(){
      while(cursor<queue.length&&version===arrecListVersion){
        const {file,thumb}=queue[cursor++];
        try{const preview=await arrecPreviewCached(file.name);if(version===arrecListVersion)thumb.replaceChildren(financeGrid(preview.rows,true));}
        catch{thumb.textContent='Prévia indisponível';}
      }
    }
    void Promise.all([worker(),worker()]);
  }
  let arrecBooksDirty=false;
  window.addEventListener('atlas-arrec-books-changed',()=>{
    arrecBooksDirty=true;
    if($('page-arrecadacao').classList.contains('active'))void loadArrecadacao();
  });
  async function loadArrecadacao(refresh=false){
    if(arrecBooksDirty){refresh=true;arrecBooksDirty=false;}
    if(!refresh&&(loadArrecadacao.loaded||loadArrecadacao.loading))return;
    if(refresh){arrecPreviews.clear();arrecListVersion++;arrecPreviewVersion++;}
    loadArrecadacao.loading=true;
    const request=++loadArrecadacao.request;$('arrec-status').textContent='Consultando a pasta de arrecadação…';
    try{
      const result=await window.atlas.arrecadacaoList(refresh);if(request!==loadArrecadacao.request)return;
      loadArrecadacao.loaded=result.available&&!result.unreadable;
      clearTimeout(loadArrecadacao.retryTimer);
      if(result.available&&result.unreadable)loadArrecadacao.retryTimer=setTimeout(()=>void loadArrecadacao(),15000);
      $('arrec-folder').textContent=result.folder;arrecFiles=result.files;
      $('arrec-status').textContent=!result.available?'Pasta indisponível. Verifique a unidade de rede ou altere a pasta.':result.files.length+' planilha(s) encontrada(s).'+(result.unreadable?' '+result.unreadable+' arquivo(s) não puderam ser lidos.':'');
      drawArrecCards();
    }catch(error){if(request===loadArrecadacao.request)$('arrec-status').textContent=error.message||'Não foi possível consultar a pasta.';}
    finally{if(request===loadArrecadacao.request)loadArrecadacao.loading=false;}
  }
  loadArrecadacao.request=0;
  async function showArrecPreview(file,sheet=undefined,offset=0,column=0){
    if(!sheet&&!offset&&!column)void window.atlas.recordActivityView('arrec-book',file.name).catch(()=>{});
    arrecSelected=file.name;arrecSheet=sheet||'';arrecOffset=offset;arrecColumn=column;
    $('arrec-cards').hidden=true;$('arrec-status').hidden=true;$('arrec-preview').hidden=false;$('arrec-title').textContent=file.name;
    const request=++arrecPreviewVersion;$('arrec-preview-status').textContent='Carregando a aba…';$('arrec-grid').replaceChildren();
    for(const id of ['arrec-prev','arrec-next','arrec-left','arrec-right'])$(id).disabled=true;
    try{
      const preview=await arrecPreviewCached(file.name,sheet,offset,column);if(request!==arrecPreviewVersion)return;
      arrecSheet=preview.sheet;
      const tabs=$('arrec-tabs');tabs.replaceChildren();
      for(const name of preview.sheetNames){
        const tab=document.createElement('button');tab.textContent=name;tab.classList.toggle('active',name===preview.sheet);
        tab.onclick=()=>showArrecPreview(file,name);tabs.append(tab);
      }
      $('arrec-grid').replaceChildren(financeGrid(preview.rows));
      $('arrec-preview-status').textContent=preview.totalRows?'Linhas '+(offset+1)+'–'+Math.min(offset+100,preview.totalRows)+' de '+preview.totalRows+' · Colunas '+(column+1)+'–'+Math.min(column+50,preview.totalColumns)+' de '+preview.totalColumns+' · Somente leitura':'Aba vazia · Somente leitura';
      $('arrec-prev').disabled=offset===0;$('arrec-next').disabled=offset+100>=preview.totalRows;
      $('arrec-left').disabled=column===0;$('arrec-right').disabled=column+50>=preview.totalColumns;
    }catch(error){if(request===arrecPreviewVersion)$('arrec-preview-status').textContent=error.message||'Não foi possível ler a aba.';}
  }
  $('arrec-back').onclick=()=>{arrecPreviewVersion++;arrecSelected=null;$('arrec-preview').hidden=true;$('arrec-cards').hidden=false;$('arrec-status').hidden=false;};
  $('arrec-open').onclick=async()=>{try{if(arrecSelected)await window.atlas.arrecadacaoOpen(arrecSelected);}catch(error){toast(error.message,true);}};
  $('arrec-refresh').onclick=()=>loadArrecadacao(true);$('arrec-search').oninput=drawArrecCards;
  function moveArrec(rows,columns){const file=arrecFiles.find(f=>f.name===arrecSelected);if(file)void showArrecPreview(file,arrecSheet,Math.max(0,arrecOffset+rows),Math.max(0,arrecColumn+columns));}
  $('arrec-prev').onclick=()=>moveArrec(-100,0);$('arrec-next').onclick=()=>moveArrec(100,0);
  $('arrec-left').onclick=()=>moveArrec(0,-50);$('arrec-right').onclick=()=>moveArrec(0,50);
  $('pdf-unify').onclick=()=>bankOpen('merge');
  function openPdfLibraryPage(){
    const frame=$('pdf-library-frame');
    if(!frame.src)frame.src='atlas-pdf://viewer/library.html';
  }
  window.addEventListener('message',async event=>{
    const frame=$('pdf-library-frame'),data=event.data;
    if(event.source!==frame.contentWindow||!data||!['atlas-library-list','atlas-library-read','atlas-library-open'].includes(data.type))return;
    const reply=(result,transfer=[])=>frame.contentWindow.postMessage({type:'atlas-library-response',id:data.id,...result},'*',transfer);
    try{
      if(data.type==='atlas-library-list')reply({list:await window.atlas.listPdfLibrary()});
      else if(data.type==='atlas-library-read'){
        const bytes=await window.atlas.readPdfLibrary(data.name);
        const buffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);reply({bytes:buffer},[buffer]);
      }else{
        await window.atlas.openPdfLibrary(data.name,'');reply({});
      }
    }catch(error){reply({error:error.message||'Não foi possível concluir a operação.'});}
  });
  function showModal(id) { $(id).hidden=false; }
  function hideModal(id) { $(id).hidden=true;if(id==='bankModal'&&queuedDailyBatch){const batch=queuedDailyBatch;queuedDailyBatch=null;setTimeout(()=>startDailyBank(batch),0);} }
  function renderIdentity() { const profile=model.profile||{},name=String(profile.displayName||profile.name||'Usuário').trim()||'Usuário',parts=name.split(/\s+/),firstName=profile.firstName||parts[0],surname=profile.surname??parts.slice(1).join(' '),greetingName=[firstName,surname].filter(Boolean).join(' '),initials=profile.initials||((parts.length>1?parts[0][0]+parts[parts.length-1][0]:name.slice(0,2)).toUpperCase()),hour=new Date().getHours();$('greetingSalute').textContent=(hour<12?'Bom dia':hour<18?'Boa tarde':'Boa noite')+', '+greetingName+'!';$('profileName').textContent=name;$('profileInitial').textContent=initials;$('profileInitialTop').textContent=initials; }
  function renderRoots() {
    const roots=model.folders, list=$('folderList');
    if(list)list.innerHTML=roots.length?roots.map(f=>`<button class="root-chip" title="${escape(f)}" data-root="${escape(f)}"><span>▤</span>${escape(rootLabel(f))}</button>`).join(''):'Nenhuma unidade acessível';
    if($('connectedCount'))$('connectedCount').textContent=roots.length;
    document.querySelectorAll('[data-root]').forEach(b=>b.onclick=()=>{showPage('explorer');window.atlasExplorer?.navigate(b.dataset.root);});
  }
  function renderHome(){
    void window.workDashboard?.reloadTasks();
  }
  function itemIcon(path,isFolder=false) { if(isFolder)return '<i class="file-glyph folder-glyph" aria-label="Pasta"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5A2.5 2.5 0 0 1 5.5 4H10l2 2h6.5A2.5 2.5 0 0 1 21 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/></svg></i>';const ext=String(path).split('.').pop().toLowerCase();const map={pdf:['PDF','pdf'],xlsx:['XLS','excel'],xls:['XLS','excel'],xlsm:['XLS','excel'],xlsb:['XLS','excel'],csv:['CSV','excel'],tsv:['CSV','excel'],ods:['ODS','excel'],doc:['DOC','word'],docx:['DOC','word'],rtf:['DOC','word'],ppt:['PPT','slides'],pptx:['PPT','slides'],jpg:['IMG','image'],jpeg:['IMG','image'],png:['IMG','image'],gif:['IMG','image'],bmp:['IMG','image'],webp:['IMG','image'],svg:['SVG','image'],zip:['ZIP','archive'],rar:['RAR','archive'],'7z':['7Z','archive'],txt:['TXT','text'],md:['MD','text'],log:['LOG','text'],json:['{}','code'],xml:['XML','code'],html:['HTML','code'],htm:['HTML','code'],css:['CSS','code'],js:['JS','code'],py:['PY','code'],exe:['EXE','app'],msi:['APP','app'],mp3:['♫','audio'],wav:['♫','audio'],mp4:['▶','video'],mov:['▶','video'],avi:['▶','video']};const [label,tone]=map[ext]||['FILE','generic'];return `<i class="file-glyph file-glyph-${tone}" aria-label="Arquivo ${escape(ext||'sem extensão')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2.8h8l5 5v13.4H6z"/><path class="file-fold" d="M14 2.8v5h5"/></svg><b>${label}</b></i>`; }
  function workspaceItemIsFolder(path){for(const w of model.workspaces){const item=(w.items||[]).find(x=>(typeof x==='string'?x:x.path)===path);if(item)return typeof item==='string'||item.kind==='folder'}const entry=model.entries.find(x=>x.path===path);return entry?.isDirectory??false}
  function workspaceCard(w,compact=false) { const items=w.items||w.folders||[];const priority=w.priority||'normal';return `<article class="workspace-card ${compact?'compact':''} priority-${escape(priority)}"><div class="workspace-card-top"><span class="workspace-mark">▦</span><span class="priority-tag ${escape(priority)}">${escape((priority==='normal'?'Normal':priority).toLocaleUpperCase('pt-BR'))}</span><button class="more-button" data-workspace-menu="${escape(w.id)}" title="Remover área">···</button></div><button class="workspace-card-main" data-open-workspace="${escape(w.id)}"><b>${escape(w.name)}</b><span>${escape(w.description||'Área de trabalho')}${w.category?` · ${escape(w.category)}`:''}</span><small>${items.length} item(ns) · ordem ${Number(w.order)||0}</small></button><div class="workspace-folder-list">${items.slice(0,3).map(item=>{const itemPath=typeof item==='string'?item:item.path;const isFolder=typeof item==='string'||item.kind==='folder';return `<span>${itemIcon(itemPath,isFolder)} ${escape(rootLabel(itemPath))}</span>`}).join('')}</div>${compact?'':`<div class="workspace-actions"><button data-config-viewer="${escape(w.id)}">Selecionar planilha da consulta</button><button data-start-viewer="${escape(w.id)}" ${w.accountViewer?'':'disabled'}>Abrir consulta</button></div>`}<div class="workspace-actions"><button data-edit-workspace="${escape(w.id)}">Editar área</button><button data-add-workspace-items="${escape(w.id)}">＋ Escolher arquivos e pastas</button></div></article>`; }
  function renderWorkspaces() { const rank={urgente:0,alta:1,normal:2,baixa:3};const ordered=[...model.workspaces].sort((a,b)=>(rank[a.priority||'normal']-rank[b.priority||'normal'])||((Number(a.order)||0)-(Number(b.order)||0))||a.name.localeCompare(b.name,'pt-BR'));$('workspaceCards').innerHTML=ordered.map(w=>workspaceCard(w)).join('');$('workspaceEmpty').hidden=!!ordered.length;document.querySelectorAll('[data-open-workspace]').forEach(b=>b.onclick=()=>openWorkspace(b.dataset.openWorkspace));document.querySelectorAll('[data-edit-workspace]').forEach(b=>b.onclick=()=>openWorkspaceForm([],model.workspaces.find(w=>w.id===b.dataset.editWorkspace)));document.querySelectorAll('[data-add-workspace-items]').forEach(b=>b.onclick=()=>beginWorkspacePick(b.dataset.addWorkspaceItems));document.querySelectorAll('[data-config-viewer]').forEach(b=>b.onclick=async()=>{try{const settings=await window.atlas.configureAccountViewer(b.dataset.configViewer);if(settings){model.workspaces=(await window.atlas.getConfig()).workspaces;renderWorkspaces();toast('Consulta de contas configurada.')}}catch(e){toast(e.message,true)}});document.querySelectorAll('[data-start-viewer]').forEach(b=>b.onclick=()=>window.atlas.openAccountViewer(b.dataset.startViewer).catch(e=>toast(e.message,true)));document.querySelectorAll('[data-workspace-menu]').forEach(b=>b.onclick=async()=>{if(confirm('Remover esta área de trabalho? Os arquivos e pastas não serão apagados.')){model.workspaces=await window.atlas.deleteWorkspace(b.dataset.workspaceMenu);renderWorkspaces();renderHome();toast('Área de trabalho removida.')}}); }
  function openWorkspace(id){window.atlasWorkspacePanel?.showArea(id);}
  function openWorkspaceForm(items=[],workspace=null) { const saved=(workspace?.items||workspace?.folders||[]).map(x=>typeof x==='string'?x:x.path);model.pendingWorkspaceItems=[...new Set(items.length?items:saved)];$('workspaceForm').reset();$('workspaceForm').dataset.workspaceId=workspace?.id||'';$('workspaceModalHeading').textContent=workspace?'Editar área de trabalho':'Nova área de trabalho';$('workspaceName').value=workspace?.name||'';$('workspaceDescription').value=workspace?.description||'';$('workspaceCategory').value=workspace?.category||'';$('workspacePriority').value=workspace?.priority||'normal';$('workspaceOrder').value=String(workspace?.order??model.workspaces.length+1);$('workspaceFolderChoices').innerHTML=model.pendingWorkspaceItems.length?model.pendingWorkspaceItems.map(item=>`<label><input type="checkbox" name="workspaceItem" value="${escape(item)}" checked><span>${itemIcon(item,workspaceItemIsFolder(item))} ${escape(item)}</span></label>`).join(''):'<span class="selection-empty">A área ficará vazia. Use “Escolher arquivos e pastas” no cartão para selecionar itens pelo Explorador.</span>';showModal('workspaceModal');$('workspaceName').focus(); }
  async function saveWorkspaceForm(event) { event.preventDefault();const selected=[...document.querySelectorAll('[name="workspaceItem"]:checked')].map(x=>x.value);try{const item=await window.atlas.saveWorkspace({id:$('workspaceForm').dataset.workspaceId||undefined,name:$('workspaceName').value,description:$('workspaceDescription').value,items:selected,category:$('workspaceCategory').value,priority:$('workspacePriority').value,order:$('workspaceOrder').value});model.workspaces=model.workspaces.filter(x=>x.id!==item.id);model.workspaces.push(item);hideModal('workspaceModal');model.pendingWorkspaceItems=[];renderHome();renderWorkspaces();toast('Área de trabalho salva.')}catch(e){toast(e.message||'Não foi possível salvar a área.',true)} }
  function beginWorkspacePick(id){void window.atlasWorkspacePanel?.addToArea(id);}
  async function connectFolder() { try{model.folders=await window.atlas.getRoots(true);renderRoots();if(!model.currentFolder)model.currentFolder=model.profile?.home||model.folders[0];if($('page-explorer').classList.contains('active'))renderExplorer();toast(`Locais atualizados: ${model.folders.length} unidades e pastas acessíveis.`)}catch(e){toast(e.message||'Não foi possível atualizar os locais.',true)} }
  function pathKey(value){return String(value||'').replace(/\\/g,'/').replace(/\/+$/,'').toLocaleLowerCase('pt-BR')}
  function pathIsWithin(target,root){const item=pathKey(target),base=pathKey(root);return !!base&&(item===base||item.startsWith(base+'/'))}
  function bestRoot(target){return model.folders.filter(root=>pathIsWithin(target,root)).sort((a,b)=>b.length-a.length)[0]||model.folders[0]}
  function renderExplorer() { renderRoots();if(!model.folders.length){model.entries=[];$('currentPath').textContent='';$('fileRows').innerHTML='';$('explorerEmpty').hidden=false;$('folderSummary').textContent='Nenhum local acessível foi encontrado.';return}if(!model.currentFolder||!bestRoot(model.currentFolder))model.currentFolder=model.profile?.home||model.folders[0];$('rootSelect').value=bestRoot(model.currentFolder);loadDirectory(model.currentFolder); }
  async function loadDirectory(folder) { if(!folder)return;try{model.entries=await window.atlas.listDirectory(folder);model.currentFolder=folder;$('currentPath').textContent=folder;$('fileSearch').value='';drawDirectory();}catch(e){toast(e.message||'Esta pasta está indisponível ou não pode ser lida pelo perfil atual.',true)} }
  function drawDirectory() { const query=$('fileSearch').value.trim().toLocaleLowerCase('pt-BR');const entries=model.entries.filter(x=>!query||x.name.toLocaleLowerCase('pt-BR').includes(query));$('fileRows').innerHTML=entries.map(f=>{const fav=model.favorites.includes(f.path),meta=model.itemMeta[f.path]||{};const sep=f.path.includes('\\')?'\\':'/';const editable=!!model.cloneRoot&&f.path!==model.cloneRoot&&(f.path===model.cloneRoot||f.path.startsWith(model.cloneRoot+(model.cloneRoot.endsWith(sep)?'':sep)));return `<tr class="file-row ${f.isDirectory?'directory-row':''} ${model.selectedPaths.has(f.path)?'selected-row':''}" data-path="${escape(f.path)}" data-directory="${f.isDirectory}"><td><input type="checkbox" class="item-select" data-select-path="${escape(f.path)}" ${model.selectedPaths.has(f.path)?'checked':''} aria-label="Selecionar ${escape(f.name)}"></td><td><span class="file-name">${itemIcon(f.path,f.isDirectory)}<span title="${escape(meta.note||'')}">${escape(f.name)}${meta.category?`<small class="file-category">${escape(meta.category)}</small>`:''}${meta.note?'<small class="file-note">✎ Nota</small>':''}</span></span></td><td>${f.isDirectory?'Pasta':escape(f.type.toUpperCase())}</td><td>${f.modified?new Date(f.modified).toLocaleString('pt-BR'):'—'}</td><td>${f.isDirectory?'—':formatBytes(f.size)}</td><td><span class="file-actions-inline"><button class="favorite-button ${fav?'is-favorite':''}" data-favorite="${escape(f.path)}" title="${fav?'Remover dos favoritos':'Adicionar aos favoritos'}">${fav?'★':'☆'}</button>${editable?`<button class="item-action" data-rename-path="${escape(f.path)}" data-item-name="${escape(f.name)}" title="Renomear esta cópia">✎</button><button class="item-action item-delete" data-trash-path="${escape(f.path)}" title="Mover esta cópia para a Lixeira">⌫</button>`:''}</span></td></tr>`}).join('');$('explorerEmpty').hidden=entries.length>0;$('folderSummary').textContent=`${entries.length} item${entries.length===1?'':'s'} · ${model.selectedPaths.size} selecionado(s)${model.favorites.length?` · ${model.favorites.length} favorito(s)`:''}`;$('selectAllItems').checked=entries.length>0&&entries.every(x=>model.selectedPaths.has(x.path));$('fileRows').querySelectorAll('[data-path]').forEach(row=>{row.ondblclick=e=>{if(e.target.closest('button,input'))return;row.dataset.directory==='true'?loadDirectory(row.dataset.path):window.atlas.openFile(row.dataset.path).catch(err=>toast(err.message,true))};row.oncontextmenu=e=>{e.preventDefault();openContext(row.dataset.path)} });$('fileRows').querySelectorAll('[data-select-path]').forEach(box=>box.onchange=()=>{box.checked?model.selectedPaths.add(box.dataset.selectPath):model.selectedPaths.delete(box.dataset.selectPath);drawDirectory()});$('fileRows').querySelectorAll('[data-favorite]').forEach(b=>b.onclick=async()=>{try{const result=await window.atlas.toggleFavorite(b.dataset.favorite);model.favorites=result.favorites;drawDirectory()}catch(e){toast(e.message,true)}});$('fileRows').querySelectorAll('[data-rename-path]').forEach(b=>b.onclick=async()=>{const name=prompt('Novo nome para esta cópia:',b.dataset.itemName);if(name===null||!name.trim())return;try{const renamed=await window.atlas.renameItem({path:b.dataset.renamePath,name});model.selectedPaths=new Set([...model.selectedPaths].map(x=>x===b.dataset.renamePath?renamed:x));await loadDirectory(model.currentFolder);toast('Cópia renomeada; a origem está preservada.')}catch(e){toast(e.message,true)}});$('fileRows').querySelectorAll('[data-trash-path]').forEach(b=>b.onclick=async()=>{if(!confirm('Mover esta cópia para a Lixeira? A pasta original não será alterada.'))return;try{await window.atlas.trashItem(b.dataset.trashPath);model.selectedPaths.delete(b.dataset.trashPath);await loadDirectory(model.currentFolder);toast('Cópia removida.')}catch(e){toast(e.message,true)}});$('newFolder').disabled=!(model.cloneRoot&&(model.currentFolder===model.cloneRoot||model.currentFolder.startsWith(model.cloneRoot+(model.cloneRoot.endsWith('\\')?'':'\\')))); }
  function parentFolder(path) { const sep=path.includes('\\')?'\\':'/';const trimmed=path.replace(/[\\/]+$/,'');const idx=trimmed.lastIndexOf(sep);if(idx<0)return trimmed;if(sep==='\\'&&idx===2&&/^[a-z]:/i.test(trimmed))return trimmed.slice(0,3);if(sep==='\\'&&trimmed.startsWith('\\\\')&&trimmed.slice(2).split('\\').filter(Boolean).length<=2)return trimmed;if(sep==='/'&&trimmed.startsWith('//')&&trimmed.slice(2).split('/').filter(Boolean).length<=2)return trimmed;return trimmed.slice(0,idx)||sep; }
  function navigateParent(){const current=model.currentFolder,root=bestRoot(current);if(!current||!root||pathKey(current)===pathKey(root))return;let parent=parentFolder(current);if(!pathIsWithin(parent,root))parent=root;if(pathKey(parent)!==pathKey(current))loadDirectory(parent);}
  function rebasePath(value,oldPath,newPath) { const sep=oldPath.includes('\\')?'\\':'/';return value===oldPath?newPath:value.startsWith(oldPath+sep)?newPath+value.slice(oldPath.length):value; }
  function selectedItems(){return model.selectedPaths.size?[...model.selectedPaths]:model.contextPath?[model.contextPath]:[]}
  function openContext(path){if(!model.selectedPaths.has(path)){model.selectedPaths=new Set([path]);drawDirectory()}model.contextPath=path;const picked=selectedItems();$('contextTitle').textContent=picked.length>1?`${picked.length} itens selecionados`:rootLabel(path);$('contextPath').textContent=picked.length>1?'Seleção atual':path;$('contextSelectionHint').textContent=`${picked.length} item(ns) · ações não alteram os arquivos originais, exceto quando você abre a cópia criada.`;$('contextBackdrop').hidden=false}
  function closeContext(){ $('contextBackdrop').hidden=true }
  async function contextAction(action){const items=selectedItems();if(!items.length)return;try{if(action==='categorize'){const category=prompt('Categoria para os itens selecionados:','DETRAN');if(category===null)return;for(const item of items)await window.atlas.saveItemMetadata({path:item,category});model.itemMeta=await getItemMeta();drawDirectory();toast('Categoria salva no perfil do Atlas.')}else if(action==='note'){const note=prompt('Nota de modificação para os itens selecionados:');if(note===null||!note.trim())return;for(const item of items)await window.atlas.saveItemMetadata({path:item,note});model.itemMeta=await getItemMeta();drawDirectory();toast('Nota registrada sem modificar os arquivos.')}else if(action==='clone'){if(items.some(item=>model.entries.find(x=>x.path===item)?.isDirectory)&&!confirm('A cópia incluirá todos os arquivos desta pasta e pode ocupar bastante espaço local. Deseja continuar?'))return;let first=null;for(const item of items){const cloned=await window.atlas.cloneItem(item);first=first||cloned}model.folders=await window.atlas.getRoots();renderRoots();if(first){const isFile=model.entries.find(x=>x.path===items[0])?.isDirectory===false;model.currentFolder=isFile?parentFolder(first.path):first.path;await loadDirectory(model.currentFolder)}closeContext();toast(`${items.length} cópia(s) de trabalho criadas no espaço local do Atlas.`)}else if(action==='backup'){const paths=[];for(const item of items)paths.push(await window.atlas.backupItem(item));closeContext();toast(`Backup local criado: ${paths[0]}`)}else if(action==='workspace'){if(!model.workspaces.length){closeContext();openWorkspaceForm(items);showPage('workspaces');toast('Crie a área de trabalho com os itens selecionados.');return}$('workspaceTarget').innerHTML=model.workspaces.map(w=>`<option value="${escape(w.id)}">${escape(w.name)}</option>`).join('');$('workspaceItemSummary').textContent=`${items.length} item(ns) serão adicionados à área escolhida.`;showModal('workspaceItemModal')}else if(action==='automate'){const item=items[0],isFile=model.entries.find(x=>x.path===item)?.isDirectory===false,folder=isFile?parentFolder(item):item;model.flow={id:`flow-${Date.now()}`,name:'Automação do explorador',description:`Rotina iniciada em ${rootLabel(item)}`,nodes:[makeNode('source-folder',{folder}),...(isFile?[makeNode('filter-type',{extensions:pathExtension(item)})]:[]),makeNode('write-report',{folder})]};closeContext();showPage('automations');openFlow();if(items.length>1)toast('O primeiro item foi usado como origem inicial; ajuste a automação para incluir outros itens.')}}catch(e){toast(e.message||'Não foi possível concluir esta ação.',true)}}
  function pathExtension(value){return String(value).split('.').pop().toLowerCase()}
  async function getItemMeta(){return (await window.atlas.getConfig()).itemMeta||{}}
  function openNoteForm(note=null){$('noteForm').reset();$('noteModalTitle').textContent=note?'Editar nota':'Nova nota';$('noteForm').dataset.noteId=note?.id||'';$('noteTitle').value=note?.title||'';$('noteText').value=note?.text||'';$('notePriority').value=note?.priority||'normal';$('noteNotifyAt').value=note?.notifyAt?new Date(new Date(note.notifyAt).getTime()-new Date(note.notifyAt).getTimezoneOffset()*60000).toISOString().slice(0,16):'';showModal('noteModal')}
  function renderNotes(){const rank={urgente:0,alta:1,normal:2,baixa:3};const notes=[...model.notes].sort((a,b)=>(rank[a.priority||'normal']-rank[b.priority||'normal'])||String(a.title).localeCompare(String(b.title),'pt-BR'));$('noteCount').textContent=`${notes.length} nota(s)`;$('notesEmpty').hidden=!!notes.length;$('notesGrid').innerHTML=notes.map(n=>`<article class="note-card priority-${escape(n.priority||'normal')}"><div class="note-card-top"><span class="priority-tag ${escape(n.priority||'normal')}">${escape((n.priority||'normal').toUpperCase())}</span><div><button class="icon-button" data-edit-note="${escape(n.id)}" aria-label="Editar nota">✎</button><button class="icon-button" data-delete-note="${escape(n.id)}" aria-label="Excluir nota">×</button></div></div><h2>${escape(n.title)}</h2><p>${escape(n.text)}</p><small>${n.notifyAt?`Lembrete: ${new Date(n.notifyAt).toLocaleString('pt-BR')}`:'Sem notificação'}${n.notified?' · notificado':''}</small></article>`).join('');document.querySelectorAll('[data-edit-note]').forEach(b=>b.onclick=()=>openNoteForm(notes.find(n=>n.id===b.dataset.editNote)));document.querySelectorAll('[data-delete-note]').forEach(b=>b.onclick=async()=>{if(confirm('Excluir esta nota?')){model.notes=await window.atlas.deleteNote(b.dataset.deleteNote);renderNotes();toast('Nota excluída.')}})}
  async function saveNoteForm(event){event.preventDefault();const previous=model.notes.find(n=>n.id===$('noteForm').dataset.noteId);const notifyAt=$('noteNotifyAt').value?new Date($('noteNotifyAt').value).toISOString():null;try{const note=await window.atlas.saveNote({id:$('noteForm').dataset.noteId||undefined,title:$('noteTitle').value,text:$('noteText').value,priority:$('notePriority').value,notifyAt,notified:previous?.notifyAt===notifyAt?previous.notified:false});model.notes=model.notes.filter(n=>n.id!==note.id);model.notes.unshift(note);hideModal('noteModal');renderNotes();toast('Nota salva.')}catch(e){toast(e.message||'Não foi possível salvar a nota.',true)}}
  function createTemplate(type) { model.flowPreview=null;const id=`flow-${Date.now()}`;let nodes=[];let name='';let description='';if(type==='notification'){name='Aviso personalizado';description='Notificação local agendada para este perfil.';nodes=[makeNode('notification',{title:'Lembrete do Atlas Hub',text:'',priority:'normal',notifyAt:''})]}else if(type==='inventory'){name='Inventário de arquivos';description='Gera um relatório local dos arquivos encontrados.';nodes=[makeNode('source-folder'),makeNode('write-report')]}else if(type==='copy-pdfs'){name='Separar PDFs em uma pasta';description='Encontra PDFs e copia para um local escolhido.';nodes=[makeNode('source-folder'),makeNode('filter-type',{extensions:'pdf'}),makeNode('copy-files')]}else if(type==='spreadsheets'){name='Consolidar planilhas';description='Lê planilhas, aplica os tratamentos escolhidos e gera um novo arquivo.';nodes=[makeNode('source-folder'),makeNode('filter-type',{extensions:'xlsx,xlsm,xls,csv'}),makeNode('extract-data',{headerRows:2,skipTotals:'yes'}),makeNode('write-workbook',{fileName:'Atlas_Consolidado'})]}else{name='Nova automação de planilhas';description='Configure uma rotina reutilizável para arquivos do seu trabalho.';nodes=[makeNode('source-folder'),makeNode('filter-type',{extensions:'xlsx,xlsm,xls,csv'}),makeNode('extract-data',{headerRows:2,skipTotals:'yes'}),makeNode('write-workbook',{fileName:'Atlas_Consolidado'})]}model.flow={id,name,description,nodes};openFlow(); }
  function makeNode(type,config={}) { const folder=model.currentFolder||model.profile?.home||model.folders[0]||'';const defaults=type==='source-folder'||type==='write-report'?{folder}:type==='source-workspace'?{workspaceId:model.workspaces[0]?.id||''}:type==='notification'?{title:'Lembrete do Atlas Hub',text:'',priority:'normal',notifyAt:''}:type==='copy-files'?{destination:model.folders[0]||''}:type==='filter-type'?{extensions:'xlsx,xlsm,xls,csv'}:type==='extract-data'?{headerRows:1,skipTotals:'no'}:type==='filter-rows'?{column:'',operator:'equals',value:''}:type==='join-by-key'?{keyColumn:''}:type==='split-scenarios'?{column:''}:type==='write-workbook'?{folder,fileName:'Atlas_Consolidado'}:{};return {id:`node-${Date.now()}-${Math.random().toString(16).slice(2,7)}`,type,config:{...defaults,...config}}; }
  function renderAutomations(){const label=f=>f.nodes?.some(n=>n.type==='notification')?'Aviso agendado':f.nodes?.some(n=>n.type==='extract-data')?'Planilhas':f.nodes?.some(n=>n.type==='copy-files')?'Cópia de arquivos':'Inventário';$('automationCards').innerHTML=model.automations.map(f=>'<article class="saved-flow"><span class="saved-flow-mark">⌘</span><div class="saved-flow-copy"><b>'+escape(f.name)+'</b><small>'+escape(f.description||label(f))+' · '+label(f)+'</small></div><span class="flow-date">'+(f.updatedAt?new Date(f.updatedAt).toLocaleDateString('pt-BR'):'')+'</span><button class="button button-secondary small-button" data-edit-flow="'+escape(f.id)+'">Editar</button><button class="icon-button" data-delete-flow="'+escape(f.id)+'" title="Remover">×</button></article>').join('');$('automationEmpty').hidden=!!model.automations.length;$('automationHistory').innerHTML=model.history.length?model.history.slice(0,8).map(r=>'<article class="history-row"><span class="history-check">✓</span><span class="history-copy"><b>'+escape(r.name)+'</b><small>'+escape(r.log?.join(' · ')||((r.items||0)+' item(ns) processados'))+'</small></span><time>'+new Date(r.ranAt).toLocaleString('pt-BR')+'</time></article>').join(''):'<div class="history-empty">As execuções concluídas aparecerão aqui.</div>';document.querySelectorAll('[data-edit-flow]').forEach(b=>b.onclick=()=>{const f=model.automations.find(x=>x.id===b.dataset.editFlow);if(f){model.flow=JSON.parse(JSON.stringify(f));openFlow()}});document.querySelectorAll('[data-delete-flow]').forEach(b=>b.onclick=async()=>{if(confirm('Remover esta automação salva?')){model.automations=await window.atlas.deleteAutomation(b.dataset.deleteFlow);renderAutomations();renderHome();toast('Automação removida.')}});}
  function flowNode(type){return model.flow?.nodes?.find(n=>n.type===type)}
  function flowMode(){const ns=model.flow?.nodes||[];return ns.length&&ns.every(n=>n.type==='notification')?'notification':ns.some(n=>n.type==='copy-files')?'copy':ns.some(n=>n.type==='extract-data'||n.type==='write-workbook')?'spreadsheet':'inventory'}
  function flowNodeOrder(type){return ({'source-folder':0,'source-workspace':0,'filter-type':1,'extract-data':2,'join-by-key':3,'filter-rows':4,'split-scenarios':5,'write-workbook':9,'write-report':9,'copy-files':9,notification:0})[type]??8}
  function sortFlowNodes(){model.flow.nodes.sort((a,b)=>flowNodeOrder(a.type)-flowNodeOrder(b.type))}
  function ensureFlowNode(type){let n=flowNode(type);if(!n){n=makeNode(type);model.flow.nodes.push(n);sortFlowNodes()}return n}
  function removeFlowNode(type){model.flow.nodes=model.flow.nodes.filter(n=>n.type!==type)}
  function setFlowSource(kind){const prior=flowNode(kind==='folder'?'source-folder':'source-workspace');model.flow.nodes=model.flow.nodes.filter(n=>!['source-folder','source-workspace'].includes(n.type));const type=kind==='folder'?'source-folder':'source-workspace';model.flow.nodes.unshift(prior||makeNode(type));}
  function setFlowOutput(type){const prior=flowNode(type);model.flow.nodes=model.flow.nodes.filter(n=>!['write-workbook','write-report','copy-files'].includes(n.type));model.flow.nodes.push(prior||makeNode(type));}
  function setFlowMode(mode){if(mode===flowMode())return;model.flowPreview=null;const id=model.flow.id;let name=model.flow.name,description=model.flow.description;const folder=model.currentFolder||model.profile?.home||model.folders[0]||'';const src=makeNode('source-folder',{folder});let nodes=[];if(mode==='spreadsheet')nodes=[src,makeNode('filter-type',{extensions:'xlsx,xlsm,xls,csv'}),makeNode('extract-data',{headerRows:2,skipTotals:'yes'}),makeNode('write-workbook',{folder,fileName:'Atlas_Consolidado'})];if(mode==='inventory')nodes=[src,makeNode('write-report',{folder})];if(mode==='copy')nodes=[src,makeNode('filter-type',{extensions:'pdf'}),makeNode('copy-files',{destination:folder})];if(mode==='notification')nodes=[makeNode('notification',{title:'Lembrete do Atlas Hub',text:'',priority:'normal',notifyAt:''})];if(!name||['Nova automação de planilhas','Consolidar planilhas','Inventário de arquivos','Separar arquivos','Aviso personalizado'].includes(name))name=mode==='spreadsheet'?'Consolidar planilhas':mode==='inventory'?'Inventário de arquivos':mode==='copy'?'Separar arquivos':'Aviso personalizado';if(!description)description='Rotina local configurada para este perfil.';model.flow={id,name,description,nodes};renderFlowWizard()}
  function optionsMarkup(items,value,placeholder){return (placeholder?'<option value="">'+escape(placeholder)+'</option>':'')+items.map(x=>'<option value="'+escape(x.value)+'" '+(String(x.value)===String(value??'')?'selected':'')+'>'+escape(x.label)+'</option>').join('')}
  function flowTextField(label,type,node,key,value,placeholder,help){return '<label class="builder-field">'+label+'<input type="'+type+'" data-node="'+node+'" data-key="'+key+'" value="'+escape(value??'')+'" placeholder="'+escape(placeholder||'')+'">'+(help?'<small>'+help+'</small>':'')+'</label>'}
  function flowModeCard(mode,title,desc,icon){return '<button type="button" class="builder-mode-card '+(flowMode()===mode?'selected':'')+'" data-flow-mode="'+mode+'"><span class="builder-mode-icon">'+icon+'</span><span><b>'+title+'</b><small>'+desc+'</small></span><i>'+(flowMode()===mode?'✓':'')+'</i></button>'}
  function renderFlowWizard(){if(!model.flow)return;const mode=flowMode(),sourceFolder=flowNode('source-folder'),sourceWorkspace=flowNode('source-workspace'),source=sourceFolder?'folder':'workspace',filter=flowNode('filter-type'),extract=flowNode('extract-data'),filterRows=flowNode('filter-rows'),join=flowNode('join-by-key'),split=flowNode('split-scenarios'),output=flowNode('write-workbook')?'write-workbook':flowNode('copy-files')?'copy-files':'write-report',out=flowNode(output);let html='';
    html+='<div class="builder-card"><div class="builder-card-heading"><span class="builder-step-number">01</span><div><h3>Objetivo</h3><p>Escolha a tarefa que o Atlas vai executar.</p></div></div><div class="builder-mode-grid">'+flowModeCard('spreadsheet','Automatizar planilhas','Ler, filtrar, cruzar e exportar dados.','▦')+flowModeCard('inventory','Inventariar arquivos','Criar um relatório CSV com os arquivos encontrados.','▤')+flowModeCard('copy','Copiar arquivos','Filtrar tipos de arquivo e copiar para outro local.','⇢')+flowModeCard('notification','Agendar aviso','Exibir uma notificação no horário escolhido.','◷')+'</div></div>';
    if(mode==='notification'){const n=flowNode('notification')||ensureFlowNode('notification');html+='<div class="builder-card"><div class="builder-card-heading"><span class="builder-step-number">02</span><div><h3>Notificação</h3><p>Defina o conteúdo, horário e importância do aviso.</p></div></div>'+flowTextField('Título','text','notification','title',n.config.title,'Ex.: Fechar relatório mensal')+'<label class="builder-field">Mensagem<textarea data-node="notification" data-key="text" rows="4" placeholder="Escreva o texto que aparecerá no aviso">'+escape(n.config.text||'')+'</textarea></label>'+flowTextField('Data e horário','datetime-local','notification','notifyAt',n.config.notifyAt?new Date(new Date(n.config.notifyAt).getTime()-new Date(n.config.notifyAt).getTimezoneOffset()*60000).toISOString().slice(0,16):'','','')+'<label class="builder-field">Prioridade<select data-node="notification" data-key="priority">'+optionsMarkup(['baixa','normal','alta','urgente'].map(x=>({value:x,label:x[0].toUpperCase()+x.slice(1)})),n.config.priority||'normal')+'</select></label></div>';}
    else{
      html+='<div class="builder-card"><div class="builder-card-heading"><span class="builder-step-number">02</span><div><h3>Origem dos arquivos</h3><p>Escolha uma pasta ou uma área de trabalho com vários locais.</p></div></div><div class="builder-field-grid"><label class="builder-field">Origem<select data-source-kind>'+optionsMarkup([{value:'folder',label:'Uma pasta acessível'},{value:'workspace',label:'Área de trabalho'}],source)+'</select></label>'+(source==='folder'?'<label class="builder-field">Pasta<select data-source-value>'+optionsMarkup(model.folders.map(f=>({value:f,label:f})),sourceFolder?.config?.folder,'Escolha uma pasta')+'</select></label>':'<label class="builder-field">Área de trabalho<select data-source-value>'+optionsMarkup(model.workspaces.map(w=>({value:w.id,label:w.name+' · '+((w.items||w.folders||[]).length)+' item(ns)'})),sourceWorkspace?.config?.workspaceId,'Escolha uma área')+'</select></label>')+'</div><div class="builder-inline-tip">Para processar várias planilhas de uma vez, selecione uma pasta que contenha os arquivos ou uma área de trabalho com os itens relevantes.</div></div>';
      html+='<div class="builder-card"><div class="builder-card-heading"><span class="builder-step-number">03</span><div><h3>'+(mode==='spreadsheet'?'Leitura das planilhas':'Seleção de arquivos')+'</h3><p>Informe o que deve entrar nesta rotina.</p></div></div><label class="builder-field">'+(mode==='spreadsheet'?'Extensões de planilha':'Extensões para filtrar')+'<input data-extension value="'+escape(filter?.config?.extensions||(mode==='spreadsheet'?'xlsx,xlsm,xls,csv':''))+'" placeholder="Ex.: xlsx, xlsm, csv"><small>Separe por vírgula. A leitura percorre a pasta e as subpastas.</small></label>'+(mode==='spreadsheet'?'<div class="builder-field-grid"><label class="builder-field">Linhas de cabeçalho<select data-node="extract-data" data-key="headerRows">'+optionsMarkup([1,2,3,4,5].map(n=>({value:n,label:n+' '+(n===1?'linha':'linhas')})),extract?.config?.headerRows||2)+'</select></label><label class="builder-field">Linhas de totais<select data-node="extract-data" data-key="skipTotals">'+optionsMarkup([{value:'yes',label:'Ignorar Total e Subtotal'},{value:'no',label:'Manter todas as linhas'}],extract?.config?.skipTotals==='no'?'no':'yes')+'</select></label></div><div class="builder-inline-tip"><b>Exemplo de coluna:</b> duas linhas “Período” e “Exercício” formam o nome <code>Período · Exercício</code>.</div>':'')+'</div>';
      if(mode==='spreadsheet')html+='<div class="builder-card"><div class="builder-card-heading"><span class="builder-step-number">04</span><div><h3>Tratamento dos dados</h3><p>Ative as regras necessárias; o Atlas as aplica na ordem correta.</p></div></div><div class="builder-feature-list">'+featureCard('filter-rows','Filtrar linhas','Manter somente os registros que atendem a uma condição.',!!filterRows,'⌕')+(filterRows?'<div class="builder-feature-config">'+flowTextField('Coluna exata do cabeçalho','text','filter-rows','column',filterRows.config.column,'Ex.: Controle · Situação','')+'<div class="builder-field-grid"><label class="builder-field">Condição<select data-node="filter-rows" data-key="operator">'+optionsMarkup([['equals','Igual a'],['not-equals','Diferente de'],['contains','Contém'],['starts','Começa com'],['ends','Termina com'],['greater','Maior que'],['greater-equal','Maior ou igual'],['less','Menor que'],['less-equal','Menor ou igual'],['empty','Está vazio'],['not-empty','Não está vazio']].map(x=>({value:x[0],label:x[1]})),filterRows.config.operator||'equals')+'</select></label>'+(['empty','not-empty'].includes(filterRows.config.operator)?'':flowTextField('Valor esperado','text','filter-rows','value',filterRows.config.value,'Ex.: Pendente',''))+'</div></div>':'')+featureCard('join-by-key','Cruzar várias planilhas','Combinar linhas que compartilham uma chave.',!!join,'⋈')+(join?'<div class="builder-feature-config">'+flowTextField('Coluna-chave comum','text','join-by-key','keyColumn',join.config.keyColumn,'Ex.: Protocolo','Os nomes da coluna precisam existir em todos os arquivos incluídos.')+'</div>':'')+featureCard('split-scenarios','Separar em abas por cenário','Criar uma aba para cada valor encontrado.',!!split,'⑂')+(split?'<div class="builder-feature-config">'+flowTextField('Coluna de cenário','text','split-scenarios','column',split.config.column,'Ex.: Período · Exercício','O Atlas cria até 30 abas no novo arquivo.')+'</div>':'')+'</div><div class="builder-inline-tip">Os arquivos originais são somente leitura; os tratamentos e saídas ficam em um novo arquivo.</div></div>';
      const outputOptions=mode==='spreadsheet'?[{value:'write-workbook',label:'Pasta de trabalho Excel (.xlsx)'},{value:'write-report',label:'Relatório CSV'}]:[{value:'write-report',label:'Relatório CSV'},{value:'copy-files',label:'Copiar arquivos'}];
      html+='<div class="builder-card"><div class="builder-card-heading"><span class="builder-step-number">'+(mode==='spreadsheet'?'05':'04')+'</span><div><h3>Resultado</h3><p>Escolha o formato e o local onde o novo resultado será criado.</p></div></div><div class="builder-field-grid"><label class="builder-field">Tipo de saída<select data-output-kind>'+optionsMarkup(outputOptions,output)+'</select></label><label class="builder-field">'+(output==='copy-files'?'Copiar para':'Salvar em')+'<select data-output-folder>'+optionsMarkup(model.folders.map(f=>({value:f,label:f})),out?.config?.folder||out?.config?.destination,'Escolha uma pasta')+'</select></label></div>'+(output==='write-workbook'?flowTextField('Nome do arquivo Excel','text','write-workbook','fileName',out?.config?.fileName||'Atlas_Consolidado','Ex.: Receitas_por_exercicio','A extensão .xlsx será incluída automaticamente.'):'')+'<div class="builder-output-note"><b>Saída controlada</b><span>O resultado será gravado em <code>Atlas_Hub_Resultados</code> dentro da pasta escolhida. Os arquivos de origem permanecem preservados.</span></div></div>';
    }
    $('flowEditor').innerHTML=html;$('flowSummary').innerHTML=flowSummaryMarkup();$('previewFlow').hidden=mode==='notification';
  }
  function featureCard(type,title,description,checked,icon){return '<label class="builder-feature '+(checked?'active':'')+'"><input type="checkbox" data-feature="'+type+'" '+(checked?'checked':'')+'><span class="builder-feature-icon">'+icon+'</span><span><b>'+title+'</b><small>'+description+'</small></span><i class="builder-toggle"></i></label>'}
  function flowSummaryMarkup(){const mode=flowMode(),src=flowNode('source-folder')?.config?.folder||model.workspaces.find(w=>w.id===flowNode('source-workspace')?.config?.workspaceId)?.name||'Origem a escolher';const output=flowNode('write-workbook')?'Excel novo':flowNode('copy-files')?'Cópia local':flowNode('write-report')?'Relatório CSV':mode==='notification'?'Aviso agendado':'Saída';const ops=[];if(flowNode('filter-rows'))ops.push('Filtro de linhas');if(flowNode('join-by-key'))ops.push('Cruzar planilhas');if(flowNode('split-scenarios'))ops.push('Aba por cenário');const preview=model.flowPreview;const previewMarkup=preview?'<div class="builder-preview-card"><b>Entrada analisada</b><strong>'+preview.fileCount+' arquivo(s) · '+(mode==='spreadsheet'?preview.rowCount+' linha(s)':'pronto para copiar')+'</strong>'+(preview.sheetCount?'<small>'+preview.sheetCount+' aba(s) lidas</small>':'')+(preview.fileNames.length?'<small>'+escape(preview.fileNames.join(' · '))+(preview.moreFiles?' · +'+preview.moreFiles:'')+'</small>':'')+(preview.columns.length?'<div class="builder-column-chips">'+preview.columns.slice(0,10).map(x=>'<span>'+escape(x)+'</span>').join('')+(preview.moreColumns?'<span>+'+preview.moreColumns+'</span>':'')+'</div>':'')+'</div>':'';return '<aside class="builder-summary-card"><span class="builder-summary-kicker">VISÃO DA AUTOMAÇÃO</span><h4>'+escape($('flowName')?.value||model.flow.name||'Nova automação')+'</h4><div class="builder-summary-row"><i>1</i><span><small>ORIGEM</small><b title="'+escape(src)+'">'+escape(rootLabel(src))+'</b></span></div><div class="builder-summary-row"><i>2</i><span><small>ENTRADA</small><b>'+escape(flowNode('filter-type')?.config?.extensions||'Todos os tipos')+'</b></span></div>'+(mode==='spreadsheet'?'<div class="builder-summary-row"><i>3</i><span><small>LEITURA</small><b>'+Number(flowNode('extract-data')?.config?.headerRows||2)+' linha(s) de cabeçalho</b></span></div>':'')+(ops.length?'<div class="builder-summary-row"><i>4</i><span><small>TRATAMENTO</small><b>'+escape(ops.join(' · '))+'</b></span></div>':'')+'<div class="builder-summary-row"><i>↳</i><span><small>SAÍDA</small><b>'+output+'</b></span></div><div class="builder-summary-foot"><span class="state-dot"></span>Processamento local</div>'+previewMarkup+'<div class="builder-summary-help"><b>Analisar antes de executar</b><span>A análise lê a origem e verifica os cabeçalhos sem criar arquivos ou modificar a planilha.</span></div></aside>'}
  function openFlow(){model.flowPreview=null;model.flowMode=flowMode();$('flowName').value=model.flow.name||'';$('flowDescription').value=model.flow.description||'';$('flowTitle').textContent=model.automations.some(x=>x.id===model.flow.id)?'Editar automação':'Nova automação';renderFlowWizard();showModal('flowModal')}
  function syncFlowEditor(e){model.flowPreview=null;const t=e.target;if(t.matches('[data-flow-mode]')){setFlowMode(t.dataset.flowMode);return}if(t.matches('[data-source-kind]')){setFlowSource(t.value);renderFlowWizard();return}if(t.matches('[data-source-value]')){const n=flowNode(flowNode('source-folder')?'source-folder':'source-workspace');if(n)n.config[flowNode('source-folder')?'folder':'workspaceId']=t.value;renderFlowWizard();return}if(t.matches('[data-extension]')){if(t.value.trim())ensureFlowNode('filter-type').config.extensions=t.value.trim();else removeFlowNode('filter-type');renderFlowWizard();return}if(t.matches('[data-feature]')){if(t.checked)ensureFlowNode(t.dataset.feature);else removeFlowNode(t.dataset.feature);renderFlowWizard();return}if(t.matches('[data-output-kind]')){setFlowOutput(t.value);renderFlowWizard();return}if(t.matches('[data-output-folder]')){const n=flowNode('write-workbook')||flowNode('write-report')||flowNode('copy-files');if(n)n.config[n.type==='copy-files'?'destination':'folder']=t.value;renderFlowWizard();return}if(t.matches('[data-node][data-key]')){const n=ensureFlowNode(t.dataset.node),key=t.dataset.key;let value=t.value;if(t.dataset.node==='extract-data'&&key==='headerRows')value=Number(value);if(t.dataset.node==='notification'&&key==='notifyAt'){value=value?new Date(value).toISOString():'';n.config.notified=false}n.config[key]=value;renderFlowWizard();return}}
  function syncFlowLive(e){const t=e.target;if(t.matches('[data-node][data-key]')){model.flowPreview=null;const n=ensureFlowNode(t.dataset.node);n.config[t.dataset.key]=t.value}if(t.matches('[data-extension]'))model.flowPreview=null;if($('flowSummary'))$('flowSummary').innerHTML=flowSummaryMarkup()}
  function flowValidation(){const mode=flowMode();if(!$('flowName').value.trim())return 'Dê um nome para a automação.';if(mode==='notification'){const n=flowNode('notification');if(!n?.config?.notifyAt||!n.config.title?.trim()||!n.config.text?.trim())return 'Preencha título, mensagem e horário do aviso.';if(new Date(n.config.notifyAt)<=new Date())return 'Escolha um horário futuro para o aviso.';return ''}if(!flowNode('source-folder')?.config?.folder&&!flowNode('source-workspace')?.config?.workspaceId)return 'Escolha uma origem acessível.';if(mode==='spreadsheet'){if(!flowNode('filter-type')?.config?.extensions?.trim())return 'Informe as extensões das planilhas.';const rows=Number(flowNode('extract-data')?.config?.headerRows);if(!Number.isInteger(rows)||rows<1||rows>5)return 'Informe de 1 a 5 linhas de cabeçalho.';const f=flowNode('filter-rows');if(f&&(!f.config.column?.trim()||(!['empty','not-empty'].includes(f.config.operator)&&!String(f.config.value||'').trim())))return 'Complete os dados do filtro de linhas.';if(flowNode('join-by-key')&&!flowNode('join-by-key').config.keyColumn?.trim())return 'Informe a coluna-chave do cruzamento.';if(flowNode('split-scenarios')&&!flowNode('split-scenarios').config.column?.trim())return 'Informe a coluna de cenário.'}const out=flowNode('write-workbook')||flowNode('write-report')||flowNode('copy-files');if(!out)return 'Escolha uma saída.';if(!out.config.folder&&!out.config.destination)return 'Escolha uma pasta de destino.';if(out.type==='write-workbook'&&!out.config.fileName?.trim())return 'Informe o nome da planilha de saída.';return ''}
  async function previewFlow(){sortFlowNodes();model.flow.name=$('flowName').value.trim();model.flow.description=$('flowDescription').value.trim();const issue=flowValidation();if(issue){toast(issue,true);return}const button=$('previewFlow');button.disabled=true;button.textContent='Analisando…';try{model.flowPreview=await window.atlas.previewVisualAutomation(model.flow);$('flowSummary').innerHTML=flowSummaryMarkup();toast('Entrada analisada sem alterar os arquivos.')}catch(e){model.flowPreview=null;$('flowSummary').innerHTML=flowSummaryMarkup();toast(e.message||'Não foi possível analisar a origem.',true)}finally{button.disabled=false;button.textContent='⌕ Analisar entrada'}}
  async function saveFlow(){sortFlowNodes();model.flow.name=$('flowName').value.trim();model.flow.description=$('flowDescription').value.trim();const issue=flowValidation();if(issue){toast(issue,true);return false}try{const saved=await window.atlas.saveAutomation(model.flow);model.flow=saved;model.automations=model.automations.filter(x=>x.id!==saved.id);model.automations.push(saved);renderAutomations();renderHome();toast('Automação salva neste perfil.');$('flowStatus').textContent='Configuração salva. Você pode executá-la quando quiser.';return true}catch(e){toast(e.message||'Não foi possível salvar a automação.',true);return false}}
  async function runFlow(){sortFlowNodes();model.flow.name=$('flowName').value.trim();model.flow.description=$('flowDescription').value.trim();const issue=flowValidation();if(issue){toast(issue,true);return}const mode=flowMode();if(mode==='notification'){if(!confirm('Agendar o aviso “'+flowNode('notification').config.title+'” para '+new Date(flowNode('notification').config.notifyAt).toLocaleString('pt-BR')+'?'))return;if(!await saveFlow())return;hideModal('flowModal');toast('Aviso agendado. O Atlas o exibirá enquanto estiver aberto.');return}const out=flowNode('write-workbook')||flowNode('write-report')||flowNode('copy-files');if(!confirm('Executar “'+model.flow.name+'”? O Atlas criará o resultado em '+(out.config.folder||out.config.destination)+'. Os arquivos de origem serão preservados.'))return;const btn=$('runFlow');btn.disabled=true;btn.textContent='Executando…';try{const result=await window.atlas.runVisualAutomation(model.flow);if(result.history)model.history=[result.history,...model.history].slice(0,100);const saved=await window.atlas.saveAutomation(model.flow);model.flow=saved;model.automations=model.automations.filter(x=>x.id!==saved.id);model.automations.push(saved);renderAutomations();renderHome();hideModal('flowModal');toast('Automação concluída: '+result.items+' item(ns). '+result.log.join(' · '))}catch(e){toast(e.message||'Falha ao executar a automação.',true)}finally{btn.disabled=false;btn.textContent='▶ Executar automação'}}
  function bankOpen(mode){
    stopMergePreview();dailySourceDate='';$('bankComparison').hidden=true;
    model.bankMode=mode;model.bankPaths=[];model.bankWorkbook='';model.bankOutputPath='';
    model.bankSession=null;model.bankIndex=0;model.bankOutput=null;model.bankDecisions={};
    const now=new Date();$('bankDate').value=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
    $('bankPdfSummary').textContent='Nenhum extrato selecionado';
    $('bankWorkbookSummary').textContent='Nenhuma pasta de trabalho selecionada';
    $('bankPdfOutputInfo').hidden=mode!=='merge';$('bankPdfOutputSummary').textContent='Escolha o nome e local de saída';
    $('pickBankPdfOutput').textContent='Escolher nome e local';
    $('bankDateField').hidden=mode==='merge';$('bankDateField').querySelector('input').required=mode!=='merge';
    $('bankCustomOrderOption').hidden=mode!=='merge';$('useCustomBankOrder').checked=false;
    $('pickBankWorkbook').hidden=mode==='merge';
    const titles={
      merge:['1. Unificar PDFs por conta','Selecione os extratos e o destino do PDF.','Ordem padrão das 17 contas do modelo. Dentro de cada par, corrente vem antes de aplicação.'],
      basic:['2. Preencher dados básicos','Usa somente os extratos de conta corrente para sugerir os lançamentos básicos da planilha.','Selecione os PDFs de conta corrente e a pasta de trabalho mensal.'],
      advanced:['3. Rendimentos avançados','Extrai o rendimento bruto do demonstrativo de aplicação. Confira o valor antes de preencher cada aba.','Selecione os PDFs de aplicação e a planilha de destino.']
    };
    const meta=titles[mode]||titles.merge;
    $('bankTitle').textContent=meta[0];$('bankDescription').textContent=meta[1];
    $('bankSetupTitle').textContent=mode==='merge'?'Selecione todos os PDFs':'Escolha os arquivos desta etapa';
    $('bankSetupDescription').textContent=meta[2];
    $('bankSetupHint').textContent=mode==='merge'?'Selecione os PDFs e o destino. A ordem padrão é aplicada automaticamente.':'A pasta de trabalho selecionada não será alterada; o Atlas cria uma nova cópia depois das confirmações.';
    $('pickBankPdfs').querySelector('b').textContent=mode==='merge'?'Selecionar todos os PDFs':'Selecionar PDFs';
    $('pickBankWorkbook').querySelector('b').textContent=mode==='merge'?'Planilha mãe · ordem personalizada':mode==='advanced'?'Selecionar cópia da etapa básica':'Selecionar planilha mensal';
    $('bankModal').classList.toggle('mode-merge',mode==='merge');
    $('bankSetup').hidden=false;$('bankSetupFooter').hidden=false;$('bankReview').hidden=true;$('bankComplete').hidden=true;
    updateBankExecuteButton();showModal('bankModal');
  }

  function startDailyBank(batch){
    if(!$('bankModal').hidden){queuedDailyBatch=batch;toast('Há uma unificação diária aguardando o fechamento da rotina atual.');return;}
    bankOpen('merge');model.bankPaths=batch.files;model.bankOutputPath=batch.output;
    dailySourceDate=batch.date;$('bankDate').value=batch.date;$('bankPdfSummary').textContent=batch.files.length+' PDF(s) identificados';
    showBankPdfOutput(batch.output);void analyzeBankBatch();
  }
  function dailyStatus(state){
    const labels={checking:'Verificando pasta…',starting:'Verificando pasta…',watching:'Aguardando novos extratos',waiting:'Aguardando arquivos estáveis e pares completos',ready:'Lote identificado',unavailable:'Pasta indisponível. Verifique a unidade de rede ou altere a pasta.',disabled:'Detecção desativada'};
    $('dailyBankStatus').textContent=state?.message||labels[state?.state]||'Aguardando verificação';
    if(typeof state?.enabled==='boolean')$('dailyBankEnabled').checked=state.enabled;
    const detail=$('dailyBankDiagnostics');
    if(detail){
      const nodes=[],add=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;nodes.push(n);};
      if(state?.root)add('p','Pasta monitorada: '+state.root);
      for(const folder of state?.diagnostics?.folders||[])if(folder!==state.root)add('p','Pasta encontrada: '+folder);
      for(const group of state?.diagnostics?.groups||[]){
        const date=group.date?bankDateLabel(group.date):'Sem data confirmada';
        const label=group.state==='ready'?'pronto para unificar':group.state==='pending'?'pendente':'sem associação';
        add('p',date+' · '+group.files+' PDF(s) · '+label+(group.issues?.length?' · '+group.issues.join('; '):''));
      }
      if(state?.diagnostics?.unreadable)add('p','Falhas de leitura: '+state.diagnostics.unreadable);
      if(state?.checkedAt)add('small','Última verificação: '+new Date(state.checkedAt).toLocaleString('pt-BR'));
      if(!nodes.length)add('p',state?.message||'Aguardando verificação.');
      detail.replaceChildren(...nodes);
    }
  }
  window.atlas.onDailyBankStart(startDailyBank);
  window.atlas.onDailyBankStatus(dailyStatus);
  function bankDateLabel(value){if(!value)return '';const [y,m,d]=String(value).split('-');return `${d}/${m}/${y}`}
  function bankAmount(value){return value===null||value===undefined?'Não identificado':Number(value).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
  function bankShowReview(){
    const r=model.bankSession;if(!r)return;const sheets=r.sheets||[],active=sheets[model.bankIndex],mergeMode=r.mode==='merge',basicMode=r.mode==='basic';
    $('bankSetup').hidden=true;$('bankSetupFooter').hidden=true;$('bankComplete').hidden=true;$('bankReview').hidden=false;
    const summaryLine=mergeMode?`${r.pairedCount} pares completos · ${r.fileCount} PDFs selecionados`: `${r.matchedCount} abas associadas · ${basicMode?'extratos correntes':'extratos de aplicação'} · ${bankDateLabel(r.date)}`;
    $('bankReviewSummary').innerHTML=`<b>${sheets.length} ${mergeMode?'pares e contas':'contas para revisar'}</b><small>${summaryLine}</small><div class="bank-progress"><i style="width:${sheets.length?Math.round(model.bankIndex/sheets.length*100):0}%"></i></div><small>Etapa ${Math.min(model.bankIndex+1,sheets.length)} de ${sheets.length}</small>`;
    $('bankReviewList').innerHTML=sheets.map((x,i)=>{const decision=model.bankDecisions[x.id],title=x.worksheet||(mergeMode?`Conta ${x.accountKey||'não identificada'}`:'Aba sem correspondência'),sourceStatus=mergeMode?(x.paired?'Par localizado':x.currentFile?'Somente corrente':'Sem PDF corrente'):x.files.length?(basicMode?'Extrato corrente':'Extrato de aplicação'):'Sem PDF neste lote';return `<button class="bank-review-item ${i===model.bankIndex?'active':''} ${decision?'done':''}" data-bank-index="${i}"><span>${decision==='confirm'?'✓':decision==='skip'?'–':String(i+1).padStart(2,'0')}</span><div><b>${escape(title)}</b><small>${decision==='confirm'?'Confirmada':decision==='skip'?'Pulada':sourceStatus}</small></div></button>`}).join('');
    if(model.bankIndex>=sheets.length){$('bankSheetReview').innerHTML=`<div class="bank-all-reviewed"><span class="bank-success-mark">✓</span><span class="eyebrow">ETAPA REVISADA</span><h3>${mergeMode?'Pares prontos para unificação':'Abas prontas para gravação'}</h3><p>${mergeMode?'Os pares que você confirmou serão reunidos no PDF. Os pares pulados ficarão fora.':'As abas confirmadas serão aplicadas em uma cópia da planilha; as puladas ficam sem alteração.'}</p></div>`;$('bankReviewActions').innerHTML=`<div class="bank-review-finished"><b>Revisão finalizada</b><span>${sheets.length} itens revisados · ${bankDateLabel(r.date)}</span><button class="button button-primary" id="finalizeBankBatch">${mergeMode?'＋ Gerar PDF unificado':'＋ Criar cópia da planilha'}</button></div>`;$('finalizeBankBatch').onclick=finalizeBankBatch;return}
    const title=mergeMode?`Conta ${active.accountKey||'não identificada'}`:active.worksheet||'Conta sem aba associada';
    const subtitle=mergeMode?`${active.paired?'Par completo':'Somente conta corrente'} · ${active.files.join(' · ')}`:`Conta ${active.accountKey||'não identificada'} · ${active.files.join(' · ')}`;
    const sourceBlock=active.files.map(f=>`<span>▧ ${escape(f)}</span>`).join('');
    const existingPanel=active.existingRows?.length?`<section class="bank-existing-panel"><b>Já lançado nesta data · confira antes de continuar</b>${active.existingRows.map(row=>{const value=row.entry?bankAmount(row.entry):row.exit?bankAmount(row.exit):row.yield?bankAmount(row.yield):row.opening?bankAmount(row.opening):'—';return `<div><span>Linha ${row.row} · ${escape(row.history||'Sem histórico')}</span><small>${escape(row.document||'Sem documento')} · ${value}</small></div>`}).join('')}</section>`:'';
    const facts=mergeMode?`<div class="bank-facts"><article><small>Arquivos do par</small><b>${active.files.length}</b></article><article><small>Conta corrente</small><b>${active.currentFile?'Localizada':'Ausente'}</b></article><article><small>Aplicação</small><b>${active.investmentFile?'Localizada':'Ausente'}</b></article><article><small>Ordem de saída</small><b>Corrente → aplicação</b></article></div>`:basicMode?`<div class="bank-facts"><article><small>Movimentos lidos</small><b>${active.movementCount}</b></article><article><small>Saldo anterior</small><b>${bankAmount(active.openingBalance)}</b></article><article><small>Data já existente</small><b>${active.existingCount} linha(s)</b></article><article><small>Repetições prováveis</small><b>${active.duplicateCount}</b></article></div>`:`<div class="bank-facts"><article><small>Rendimento bruto extraído</small><input class="bank-edit-input" data-bank-gross type="number" min="0" step="0.01" value="${active.grossYield??''}" placeholder="Não identificado"></article><article><small>Data já existente</small><b>${active.existingCount} linha(s)</b></article><article><small>Repetições prováveis</small><b>${active.duplicateCount}</b></article><article><small>Origem desta etapa</small><b>Extrato de aplicação</b></article></div>`;
    const pairPreview=`<div class="bank-pair-visual"><article><span>01 · CONTA CORRENTE</span><b>${escape(active.currentFile||'PDF não localizado')}</b></article><i>＋</i><article><span>02 · APLICAÇÃO</span><b>${escape(active.investmentFile||'PDF não localizado')}</b></article></div>`;
    const movementTable=active.movements.length?`<div class="bank-table-wrap"><table class="bank-movement-table"><thead><tr><th>Data</th><th>Histórico editável</th><th>Documento</th><th>Natureza</th><th>Valor</th><th>Saldo</th><th>Fonte</th></tr></thead><tbody>${active.movements.map((m,i)=>`<tr><td>${bankDateLabel(m.date)}</td><td><input class="bank-edit-input" data-bank-row="${i}" data-bank-field="history" maxlength="150" value="${escape(m.history)}" placeholder="Informe o histórico"></td><td><input class="bank-edit-input bank-doc-input" data-bank-row="${i}" data-bank-field="document" maxlength="80" value="${escape(m.document)}" placeholder="Documento"></td><td><select class="bank-edit-input" data-bank-row="${i}" data-bank-field="direction"><option value="entrada" ${m.direction==='entrada'?'selected':''}>Entrada</option><option value="saída" ${m.direction==='saída'?'selected':''}>Saída</option></select></td><td><input class="bank-edit-input bank-number-input" data-bank-row="${i}" data-bank-field="amount" type="number" min="0" step="0.01" value="${m.amount}" aria-label="Valor"></td><td><input class="bank-edit-input bank-number-input" data-bank-row="${i}" data-bank-field="balance" type="number" step="0.01" value="${m.balance??''}" placeholder="—" aria-label="Saldo"></td><td>${escape(m.sourceFile)} · p. ${m.sourcePage}</td></tr>`).join('')}</tbody></table></div>`:`<div class="bank-no-rows bank-empty-preview">${basicMode?'Nenhum movimento corrente foi identificado para a data escolhida. Confira o extrato antes de pular esta aba.':'O extrato de aplicação não trouxe um valor “Rendimento Bruto (+)” legível. Confira o PDF antes de pular esta aba.'}</div>`;
    const writeRule=mergeMode?'Saída desta automação: somente um PDF unificado. Cada conta corrente será seguida pelo extrato de aplicação, quando disponível.':basicMode?'Esta etapa grava somente dados básicos do extrato corrente: saldo anterior, histórico, documento, entrada, saída e saldo.':'Esta etapa propõe o rendimento bruto revisado na coluna de rendimento da aba correspondente. Aplicações, resgates, IR e IOF ainda dependem de regras próprias.';
    $('bankSheetReview').innerHTML=`<div class="bank-sheet-head"><div><span class="eyebrow">${mergeMode?'REVISÃO DO PAR':basicMode?'PREENCHIMENTO BÁSICO · ABA':'RENDIMENTOS AVANÇADOS · ABA'} ${model.bankIndex+1} DE ${sheets.length}</span><h3>${escape(title)}</h3><p>${escape(subtitle)}</p></div><span class="bank-review-badge ${active.warnings.length?'warning':''}">${active.warnings.length?'Precisa de atenção':'Pronta para conferência'}</span></div>${active.warnings.length?`<div class="bank-warnings">${active.warnings.map(x=>`<p><b>!</b>${escape(x)}</p>`).join('')}</div>`:''}${facts}<div class="bank-source-list">${sourceBlock}</div>${existingPanel}${mergeMode?pairPreview:movementTable}<div class="bank-write-rule"><b>${mergeMode?'Resultado desta automação': 'Prévia desta automação'}</b><span>${writeRule}${!mergeMode?' A planilha original não será alterada.':''}</span></div>`;
    const disabled=mergeMode?(!active.currentFile):(!active.worksheet||!active.files.length);
    $('bankReviewActions').innerHTML=`<button class="button button-secondary" id="skipBankSheet">${mergeMode?'Pular este par':'Pular esta aba'}</button><button class="button button-primary" id="confirmBankSheet" ${disabled?'disabled':''}>✓ ${mergeMode?'Incluir este par':'Está correto · confirmar aba'}</button>`;
    document.querySelectorAll('[data-bank-index]').forEach(b=>b.onclick=()=>{const i=Number(b.dataset.bankIndex);if(i<model.bankIndex){model.bankIndex=i;bankShowReview()}});
    $('skipBankSheet').onclick=()=>bankReviewDecision('skip');$('confirmBankSheet').onclick=()=>bankReviewDecision('confirm');
  }
  async function bankReviewDecision(decision){const sheet=model.bankSession.sheets[model.bankIndex],isMerge=model.bankMode==='merge';if(decision==='confirm'&&!confirm(isMerge?`Confirma que os PDFs deste par pertencem à conta “${sheet.accountKey||'não identificada'}” e estão na ordem exibida?`:`Confirma que os dados e a aba “${sheet.worksheet}” estão corretos?`))return;try{const edits={};if(decision==='confirm'){edits.movements=sheet.movements.map((m,i)=>{const read=field=>document.querySelector(`[data-bank-row="${i}"][data-bank-field="${field}"]`)?.value??'';return {...m,history:read('history'),document:read('document'),direction:read('direction'),amount:read('amount'),balance:read('balance')}});if(model.bankMode==='advanced')edits.grossYield=$('[data-bank-gross]')?.value??''}await window.atlas.approveDailyBankSheet(model.bankSession.sessionId,sheet.id,decision,edits);model.bankDecisions[sheet.id]=decision;model.bankIndex++;bankShowReview()}catch(e){toast(e.message||'Não foi possível registrar a revisão.',true)}}
  async function finalizeBankBatch(automatic=false){const button=$('finalizeBankBatch'),isMerge=model.bankMode==='merge';if(button){button.disabled=true;button.textContent=isMerge?'Unificando PDFs…':'Gerando cópia…'}try{model.bankOutput=await (automatic?window.atlas.runDailyMergeBatch(model.bankSession.sessionId):window.atlas.finalizeDailyBankBatch(model.bankSession.sessionId));if(model.bankOutput.rememberWarning)toast(model.bankOutput.rememberWarning,true);if(automatic&&isMerge){await showMergeComparison(model.bankOutput);return} $('bankSetup').hidden=true;$('bankSetupFooter').hidden=true;$('bankReview').hidden=true;$('bankComplete').hidden=false;if(isMerge){const opened=!model.bankOutput.openError;$('bankComplete').innerHTML=`<div class="bank-success-mark">✓</div><span class="eyebrow">ETAPA 1 CONCLUÍDA</span><h3>PDF unificado pronto</h3><p>${model.bankOutput.accepted.length} par(es) incluídos e ${model.bankOutput.skipped.length} pulado(s). ${opened?'O PDF foi aberto para conferência.':`Não foi possível abrir automaticamente: ${escape(model.bankOutput.openError)}`}</p><div class="bank-output-path"><small>PDF salvo no local escolhido</small><b>${escape(model.bankOutput.mergedPdf)}</b></div><div class="bank-complete-actions"><button class="button button-secondary" id="closeBankDone">Fechar</button><button class="button button-primary" id="openBankPdf">Abrir PDF novamente</button></div>`;$('openBankPdf').onclick=async()=>{try{await window.atlas.openGeneratedPdf(model.bankOutput.mergedPdf)}catch(e){toast(e.message,true)}}}else{$('bankComplete').innerHTML=`<div class="bank-success-mark">✓</div><span class="eyebrow">ETAPA ${model.bankMode==='basic'?'2':'3'} CONCLUÍDA</span><h3>Cópia da planilha pronta</h3><p>${model.bankOutput.accepted.length} aba(s) confirmada(s) e ${model.bankOutput.skipped.length} pulada(s). A pasta de trabalho original permanece intacta.</p><div class="bank-output-path"><small>Arquivo da etapa ${model.bankMode==='basic'?'básica':'avançada'}</small><b>${escape(model.bankOutput.path)}</b></div><div class="bank-complete-actions"><button class="button button-secondary" id="closeBankDone">Fechar</button><button class="button button-primary" id="openBankOutput">Abrir planilha</button></div>`;$('openBankOutput').onclick=async()=>{try{await window.atlas.openFile(model.bankOutput.path)}catch(e){toast(e.message,true)}}}$('closeBankDone').onclick=()=>hideModal('bankModal')}catch(e){if(automatic)throw e;toast(e.message||'Não foi possível concluir esta etapa.',true);if(button){button.disabled=false;button.textContent=isMerge?'＋ Gerar PDF unificado':'＋ Criar cópia da planilha'}}}
  function showBankPdfOutput(file){model.bankOutputPath=file||'';$('bankPdfOutputInfo').hidden=model.bankMode!=='merge';$('bankPdfOutputSummary').textContent=model.bankOutputPath||'Escolha o nome e local de saída';$('pickBankPdfOutput').textContent=model.bankOutputPath?'Trocar nome e local':'Escolher nome e local';$('bankSetupHint').textContent=model.bankOutputPath?'Destino definido. Clique em “Executar unificação” para unir os pares na ordem escolhida.':'Selecione os PDFs e escolha onde salvar o arquivo unificado.';updateBankExecuteButton()}
  function updateBankExecuteButton(){const button=$('analyzeBankBatch');if(!button)return;const merge=model.bankMode==='merge';button.disabled=merge?!(model.bankPaths.length&&model.bankOutputPath&&(!$('useCustomBankOrder').checked||model.bankWorkbook)):!(model.bankPaths.length&&model.bankWorkbook);button.textContent=merge?'Executar unificação →': 'Analisar abas →'}
  function defaultBankPdfOutput(){const first=model.bankPaths[0]||'';const slash=Math.max(first.lastIndexOf('/'),first.lastIndexOf('\\'));return first?`${first.slice(0,slash+1)}Extratos_Unificados.pdf`:'Extratos_Unificados.pdf'}
  async function chooseBankPdfOutput(){try{const file=await window.atlas.pickBankPdfOutput(model.bankOutputPath||defaultBankPdfOutput(),!model.bankOutputPath);if(file)showBankPdfOutput(file);else if(!model.bankOutputPath)showBankPdfOutput('')}catch(e){toast(e.message||'Não foi possível escolher o destino do PDF.',true)}}
  async function showMergeComparison(result){
    const frame=$('bankComparisonFrame'),status=$('bankComparisonStatus'),open=$('openMergedResult');
    $('bankSetup').hidden=true;$('bankSetupFooter').hidden=true;$('bankReview').hidden=true;$('bankComplete').hidden=true;$('bankComparison').hidden=false;
    const currentOnly=result.accepted.filter(item=>item.files.length===1).length;
    const completePairs=result.accepted.filter(item=>item.files.length===2).length;
    $('bankComparisonSummary').textContent=`${completePairs} pares · ${currentOnly} somente corrente · ${result.skipped.length} pulados · ${result.mergedPdf}`;
    const archive=result.archive;
    const archiveNote=archive?(archive.moved?` · ${archive.moved} original(is) movido(s) para ${archive.destination}.`:
      archive.failed?.length?' · Os originais não foram movidos para RASCUNHO.':' · Nenhum original precisava ser movido.'):'';
    status.textContent='Preparando a comparação dos extratos…'+archiveNote;
    let active=true,opened=false,bytes=null,timer;
    const openResult=async()=>{try{await window.atlas.openMergePreview(result.previewId)}catch(e){toast(e.message||'Não foi possível abrir o PDF.',true)}};
    open.onclick=openResult;
    const openOnce=()=>{
      if(!active||opened)return;opened=true;void openResult();
    };
    let cleanupAsked=false;
    const offerArchive=()=>{if(result.archiveToken)void window.atlas.archiveDailyBank(result.archiveToken).then(report=>{
        if(report.cancelled)return;
        const failed=report.failed||[];
        toast(`${report.moved} PDF(s) movidos para ${report.destination}.`+(failed.length?` ${failed.length} não movido(s): ${failed.map(x=>x.name+' · '+x.error).join('; ')}`:''),Boolean(failed.length));
      }).catch(error=>toast('PDF salvo. Arquivamento: '+error.message,true));
      else if(result.archiveWarning)toast(result.archiveWarning,true);
    };
    const offerEmptyFolderCleanup=()=>{
      if(cleanupAsked||!archive?.cleanupToken)return;
      cleanupAsked=true;
      void window.confirmEmptyDailyFolders(archive.cleanupToken).then(report=>{
        if(report.deleted?.length)toast(report.deleted.length+' pasta(s) de origem vazia(s) removida(s).');
        else if(report.kept?.length)toast(report.kept.length+' pasta(s) vazia(s) mantida(s).');
        if(report.failed?.length)toast('Algumas pastas não puderam ser removidas. Confira o acesso e se continuam vazias.',true);
      }).catch(error=>toast('Os PDFs foram movidos. Não foi possível confirmar as pastas vazias: '+error.message,true));
    };
    const failed=()=>{if(!active)return;clearTimeout(timer);status.textContent='PDF gerado. A prévia não pôde ser carregada. Use o botão para abrir o arquivo novamente.'+archiveNote;openOnce();offerEmptyFolderCleanup()};
    const receive=event=>{
      if(!active||event.source!==frame.contentWindow)return;
      if(event.data?.type==='atlas-preview-ready'&&bytes){frame.contentWindow.postMessage({type:'atlas-preview-init',bytes,pairs:result.previewPairs},'*',[bytes]);bytes=null;}
      if(event.data?.type==='atlas-preview-rendered'){
        clearTimeout(timer);
        status.textContent='PDF conferido. Compare os extratos lado a lado.'+archiveNote+
          (archive?.failed?.length?' Não movidos: '+archive.failed.map(item=>item.name+' ('+item.error+')').join('; '):'');
        openOnce();offerEmptyFolderCleanup();
      }
      if(event.data?.type==='atlas-preview-error')failed();
    };
    window.addEventListener('message',receive);
    stopMergePreview=()=>{active=false;clearTimeout(timer);window.removeEventListener('message',receive);frame.src='about:blank';window.atlas.releaseMergePreview(result.previewId);stopMergePreview=()=>{}};
    if(!result.archive)offerArchive();
    try{
      const data=await window.atlas.readMergePreview(result.previewId);if(!active)return;
      bytes=data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength);
      timer=setTimeout(failed,20000);frame.src='atlas-pdf://viewer/preview.html?mode=merge';
    }catch{failed()}
  }
  function showMergeIssues(issues){
    $('bankSetup').hidden=true;$('bankSetupFooter').hidden=true;$('bankComplete').hidden=true;$('bankReview').hidden=false;
    $('bankReviewSummary').innerHTML='<b>Unificação pausada</b><small>Confira as pendências do lote.</small>';
    $('bankReviewList').innerHTML='';
    $('bankSheetReview').innerHTML=`<div class="bank-sheet-head"><div><span class="eyebrow">CONFERÊNCIA DO LOTE</span><h3>Há pendências nas contas ou na ordem</h3><p>Nenhum PDF foi criado. Corrija a seleção e execute novamente.</p></div></div><div class="bank-warnings">${issues.map(x=>`<p><b>!</b><span>Conta ${escape(x.accountKey||'não identificada')} · ${escape(x.files.join(' · '))}<br>${escape(x.problems.join(' '))}</span></p>`).join('')}</div>`;
    $('bankReviewActions').innerHTML='<button class="button button-primary" id="returnBankSetup">Voltar à seleção</button>';
    $('returnBankSetup').onclick=async()=>{if(model.bankSession)await window.atlas.cancelDailyBankBatch(model.bankSession.sessionId);model.bankSession=null;$('bankReview').hidden=true;$('bankSetup').hidden=false;$('bankSetupFooter').hidden=false;updateBankExecuteButton()};
  }
  async function analyzeBankBatch(){
    const button=$('analyzeBankBatch'),merge=model.bankMode==='merge';
    if(!model.bankPaths.length){toast('Selecione os PDFs desta etapa.',true);return}
    if(merge&&!model.bankOutputPath){toast('Escolha o nome e o local para salvar o PDF unificado.',true);return}
    if((!merge||$('useCustomBankOrder').checked)&&!model.bankWorkbook){toast('Selecione a planilha de trabalho.',true);return}
    button.disabled=true;$('closeBankModal').disabled=true;
    button.textContent=merge?'Identificando contas…':'Lendo extratos…';
    try{
      model.bankSession=await window.atlas.analyzeDailyBankBatch({mode:model.bankMode,pdfPaths:model.bankPaths,workbookPath:model.bankWorkbook,date:merge?dailySourceDate:$('bankDate').value,outputPath:model.bankOutputPath});
      model.bankIndex=0;
      if(merge){
        if(model.bankSession.mergeIssues.length){showMergeIssues(model.bankSession.mergeIssues);return}
        button.textContent='Unificando e abrindo PDF…';$('bankSetupHint').textContent='Pares identificados. Gerando o PDF completo.';
        await finalizeBankBatch(true);
      }else bankShowReview();
    }catch(e){toast(e.message||'Não foi possível analisar o lote.',true)}
    finally{$('closeBankModal').disabled=false;updateBankExecuteButton()}
  }
  function bindEvents() {
    document.querySelectorAll('.nav-item:not(:disabled)').forEach(b=>b.onclick=()=>showPage(b.dataset.page));document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>showPage(b.dataset.go));
    $('newNote').onclick=()=>openNoteForm();document.querySelector('[data-create-note]').onclick=()=>openNoteForm();$('noteForm').onsubmit=saveNoteForm;
    $('newWorkspace').onclick=()=>openWorkspaceForm([...model.selectedPaths]);$('emptyCreateWorkspace').onclick=()=>openWorkspaceForm([...model.selectedPaths]);$('workspaceForm').onsubmit=saveWorkspaceForm;$('workspaceItemForm').onsubmit=async e=>{e.preventDefault();const id=$('workspaceTarget').value;for(const item of selectedItems())await window.atlas.addItemToWorkspace({workspaceId:id,path:item});const c=await window.atlas.getConfig();model.workspaces=c.workspaces||[];hideModal('workspaceItemModal');closeContext();renderWorkspaces();renderHome();toast('Itens incluídos na área de trabalho.')};
    document.querySelectorAll('[data-close-modal]').forEach(b=>b.onclick=()=>hideModal(b.dataset.closeModal));document.querySelectorAll('.modal-backdrop').forEach(m=>m.onclick=e=>{if(e.target===m&&m.id!=='bankModal')hideModal(m.id)});
    $('configureAutomaticFilter').onclick=async()=>{try{await window.atlas.configureAutomaticFilter()}catch(e){toast(e.message,true)}};$('openBankMergeAutomation').onclick=()=>bankOpen('merge');$('openBankBasicAutomation').onclick=()=>bankOpen('basic');$('openBankAdvancedAutomation').onclick=()=>bankOpen('advanced');$('closeBankModal').onclick=async()=>{stopMergePreview();if(model.bankSession)await window.atlas.cancelDailyBankBatch(model.bankSession.sessionId);hideModal('bankModal')};$('pickBankPdfs').onclick=async()=>{try{const files=await window.atlas.pickBankPdfs();if(!files.length)return;model.bankPaths=files;$('bankPdfSummary').textContent=`${model.bankPaths.length} arquivo(s) selecionado(s)`;if(model.bankMode==='merge'){showBankPdfOutput('');await chooseBankPdfOutput()}else updateBankExecuteButton()}catch(e){toast(e.message||'Não foi possível selecionar os PDFs.',true)}};$('useCustomBankOrder').onchange=()=>{const custom=$('useCustomBankOrder').checked;$('pickBankWorkbook').hidden=!custom;if(!custom){model.bankWorkbook='';$('bankWorkbookSummary').textContent='Nenhuma pasta de trabalho selecionada'}updateBankExecuteButton()};$('pickBankPdfOutput').onclick=chooseBankPdfOutput;$('pickBankWorkbook').onclick=async()=>{try{const picked=await window.atlas.pickBankWorkbook();if(!picked)return;model.bankWorkbook=picked;$('bankWorkbookSummary').textContent=model.bankWorkbook.split(/[\\/]/).pop()||'Nenhuma pasta de trabalho selecionada';updateBankExecuteButton()}catch(e){toast(e.message,true)}};$('analyzeBankBatch').onclick=analyzeBankBatch;

    $('checkDailyBank').onclick=async()=>{const b=$('checkDailyBank');b.disabled=true;try{dailyStatus(await window.atlas.checkDailyBank());}catch(e){toast(e.message,true);}finally{b.disabled=false;}};
    $('dailyBankEnabled').onchange=async e=>{try{dailyStatus(await window.atlas.setDailyBankEnabled(e.target.checked));}catch(error){toast(error.message,true);e.target.checked=!e.target.checked;}};
    $('excelDiagnostics').onclick=async()=>{try{await window.atlas.excelDiagnostics()}catch(e){toast(e.message,true)}};
    $('newAutomation').onclick=()=>createTemplate('custom');$('scheduleNotice').onclick=()=>createTemplate('notification');document.querySelectorAll('[data-context-action]').forEach(b=>b.onclick=()=>contextAction(b.dataset.contextAction));$('closeContext').onclick=closeContext;$('contextBackdrop').onclick=e=>{if(e.target.id==='contextBackdrop')closeContext()};document.querySelectorAll('[data-template]').forEach(b=>b.onclick=()=>createTemplate(b.dataset.template));$('automationGuide').onclick=()=>toast('Escolha um modelo ou crie uma automação. No editor, defina origem, arquivos de entrada, tratamentos e destino; o resumo à direita acompanha a configuração.');$('flowEditor').addEventListener('change',syncFlowEditor);$('flowEditor').addEventListener('click',e=>{const mode=e.target.closest('[data-flow-mode]');if(mode)setFlowMode(mode.dataset.flowMode)});$('flowEditor').addEventListener('input',syncFlowLive);$('flowName').oninput=()=>{$('flowSummary').innerHTML=flowSummaryMarkup()};$('previewFlow').onclick=previewFlow;$('saveFlow').onclick=saveFlow;$('runFlow').onclick=runFlow;
    document.querySelector('[data-open-assistant]').onclick=()=>{$('legacyAssistant').hidden=false;$('assistantClose').focus()};$('assistantClose').onclick=()=>$('legacyAssistant').hidden=true;
  }
  async function init() {
    model.profile={name:'Usuário',displayName:'Usuário',home:''};renderIdentity();
    bindEvents();
    animateHomeEntry();
    // Resolve local profile metadata independently from network-drive discovery.
    void Promise.resolve().then(()=>window.atlas.getUserProfile()).then(profile=>{
      if(profile&&typeof profile==='object')model.profile={...model.profile,...profile,
        displayName:String(profile.displayName||profile.name||'Usuário'),home:String(profile.home||'')};
      renderIdentity();
      if(!model.currentFolder&&model.profile.home)model.currentFolder=model.profile.home;
    }).catch(()=>toast('O perfil local não respondeu. O Atlas continuará carregando os arquivos.',true));
    setInterval(renderIdentity,60000);
    let c={};
    try{c=await window.atlas.getConfig()||{};}catch(e){toast(e.message||'Não foi possível carregar as configurações locais.',true)}
    const [rootsResult,cloneResult]=await Promise.allSettled([window.atlas.getRoots(),window.atlas.getManagedCopyRoot()]);
    const roots=rootsResult.status==='fulfilled'&&Array.isArray(rootsResult.value)?rootsResult.value:[];
    model.folders=[...new Set([...roots,...(c.folders||[])])];
    model.cloneRoot=cloneResult.status==='fulfilled'?cloneResult.value:null;
    model.workspaces=c.workspaces||[];model.automations=c.automations||[];model.history=c.history||[];
    model.favorites=c.favorites||[];model.notes=c.notes||[];model.tasks=c.tasks||[];model.itemMeta=c.itemMeta||{};
    model.currentFolder=model.profile.home||model.folders[0]||'';
    state.folders=(c.folders||[]).length?c.folders:[model.profile.home].filter(Boolean);state.learned=c.learned||{};
    renderRoots();renderHome();renderAutomations();renderNotes();
  }
  window.atlasWorkspaceRefresh=async()=>{const c=await window.atlas.getConfig();model.workspaces=c.workspaces||[];model.notes=c.notes||[];model.favorites=c.favorites||[];model.automations=c.automations||[];model.tasks=c.tasks||[];renderWorkspaces();renderNotes();renderHome();};
  window.atlas.dailyBankStatus().then(dailyStatus).catch(()=>{});
  init();
  // Preload both libraries once, in the background, for the lifetime of this window.
  setTimeout(()=>{void loadFinanceiro();void loadArrecadacao();},1500);
})();
