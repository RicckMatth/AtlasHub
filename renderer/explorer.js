(()=>{
  const $=id=>document.getElementById(id),api=window.atlasExplorerApi,atlas=window.atlas;
  if(!api||!$('page-explorer'))return;
  const state={roots:[],locations:[],favorites:[],notes:[],folder:'',items:[],selected:new Set(),focus:'',mode:'list',request:0,detail:0,started:false,reminder:null};
  let initialization=null;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const key=p=>String(p||'').replace(/\\/g,'/').replace(/\/$/,'').toLocaleLowerCase('pt-BR');
  const within=(p,r)=>key(p)===key(r)||key(p).startsWith(key(r)+'/');
  const base=p=>String(p||'').split(/[\\/]/).filter(Boolean).at(-1)||p;
  function parent(p){
    const clean=String(p||'').replace(/[\\/]+$/,''),i=Math.max(clean.lastIndexOf('\\'),clean.lastIndexOf('/'));
    if(i<0)return '';if(i===2&&/^[a-z]:/i.test(clean))return clean.slice(0,3);
    if(/^\\\\[^\\]+\\[^\\]+$/.test(clean))return clean;
    return clean.slice(0,i)||'/';
  }
  const rootFor=p=>state.roots.filter(r=>within(p,r)).sort((a,b)=>b.length-a.length)[0]||'';
  const bytes=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(1)+' MB';
  const date=n=>n?new Date(n).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'}):'—';
  const typeNames={folder:'Pasta',pdf:'Documento PDF',sheet:'Planilha',word:'Documento Word',image:'Imagem',text:'Texto',other:'Arquivo'};
  const statuses={filled:['Conferido','good'],different:['Divergente','bad'],review:['Revisar','bad'],pending:['Pendente','pending'],'no-book':['Sem planilha','pending']};
  const iconColors={folder:['#f7c65e','#d99a27',''],pdf:['#ffe1dc','#c74637','PDF'],sheet:['#d6f0df','#24814c','XLS'],word:['#dceaff','#3265ad','DOC'],image:['#dceaff','#4476ba','IMG'],text:['#e8e6fa','#6757a7','TXT'],other:['#e2e9ed','#627783','FILE']};
  function favoriteKind(p){
    const ext=(base(p).match(/\.([a-z0-9]+)$/i)?.[1]||'').toLowerCase();
    if(ext==='pdf')return 'pdf';if(['xls','xlsx','xlsm','xlsb','ods','csv','tsv'].includes(ext))return 'sheet';
    if(ext==='docx')return 'word';if(['png','jpg','jpeg','gif','webp','bmp'].includes(ext))return 'image';
    if(['txt','md','log','json','xml','js','css','html','ps1','py'].includes(ext))return 'text';return 'folder';
  }
  function glyph(kind){
    const [fill,stroke,label]=iconColors[kind]||iconColors.other;
    const shape=kind==='folder'?'<path d="M2 8a2 2 0 0 1 2-2h7l3 3h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z"/>':
      '<path d="M6 2h13l7 7v17H6z"/><path d="M19 2v8h7" fill="none"/>';
    return '<span class="ex-file-icon ex-icon-'+kind+'" aria-hidden="true"><svg viewBox="0 0 28 28" fill="'+fill+'" stroke="'+stroke+'" stroke-width="1.2" stroke-linejoin="round">'+shape+'</svg>'+(label?'<b style="color:'+stroke+'">'+label+'</b>':'')+'</span>';
  }
  function feedback(message,bad=false){const el=$('ex-feedback');el.textContent=message;el.classList.toggle('error',bad);el.classList.add('visible');clearTimeout(feedback.timer);feedback.timer=setTimeout(()=>el.classList.remove('visible'),4500);}
  const fail=e=>feedback(e?.message||'Não foi possível concluir a operação.',true);
  async function syncConfig(){
    const c=await atlas.getConfig();state.favorites=c.favorites||[];state.notes=c.notes||[];renderSide();
  }
  function sideButton(label,sub,kind,action,value){
    return '<button class="ex-side-item" title="'+esc(value)+'" data-side-action="'+action+'" data-value="'+esc(value)+'">'+(quickGlyph(label)||glyph(kind))+'<span><b>'+esc(label)+'</b>'+(sub?'<small>'+esc(sub)+'</small>':'')+'</span></button>';
  }
  function quickGlyph(label){
    const icons={
      'Área de Trabalho':['#3d78b8','<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>'],
      'Downloads':['#279375','<path d="M12 3v13m-5-5 5 5 5-5M4 20h16"/>'],
      'Documentos':['#617f9d','<path d="M6 3h9l4 4v14H6zM9 11h7m-7 4h7m-7 3h5"/>'],
      'Imagens':['#4389c5','<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m4 17 5-6 4 4 3-3 5 5"/><circle cx="16" cy="9" r="1"/>'],
      'Músicas':['#a45f9e','<path d="M9 18V6l11-3v12M9 18a3 3 0 1 1-3-3c1 0 2 .3 3 1m11-1a3 3 0 1 1-3-3c1 0 2 .3 3 1"/>'],
      'Vídeos':['#8566ba','<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m10 8 6 4-6 4z"/>']};
    const icon=icons[label];return icon?'<span class="ex-quick-icon" aria-hidden="true" style="color:'+icon[0]+'"><svg viewBox="0 0 24 24">'+icon[1]+'</svg></span>':'';
  }
  function renderSide(){
    const favorites=state.favorites;
    $('ex-favorites').innerHTML=favorites.length?favorites.map(p=>'<div class="ex-favorite-row">'+sideButton(base(p),p,favoriteKind(p),'reveal',p)+'<button class="ex-remove-favorite" data-remove-favorite="'+esc(p)+'" title="Remover favorito" aria-label="Remover favorito">×</button></div>').join(''):'<p class="ex-side-empty">Use a estrela de uma pasta ou arquivo para adicioná-lo.</p>';
    const groupNames={quick:'Pastas pessoais',main:'Locais principais',network:'Rede'};
    $('ex-roots').innerHTML=Object.entries(groupNames).map(([group,label])=>{
      const locations=state.locations.filter(l=>l.group===group);
      return locations.length?'<div class="ex-location-group">'+esc(label)+'</div>'+locations.map(l=>sideButton(l.label,l.group==='network'?(l.detail||l.path):'','folder','navigate',l.path)).join(''):'';
    }).join('')||'<p class="ex-side-empty">Nenhum local disponível.</p>';
    const notes=state.notes.filter(n=>n.filePath).sort((a,b)=>String(a.notifyAt).localeCompare(String(b.notifyAt)));
    $('ex-reminders').innerHTML=notes.map(n=>sideButton(base(n.filePath),date(n.notifyAt), 'text','reminder',n.id)).join('')||'<p class="ex-side-empty">Nenhum lembrete vinculado.</p>';
  }
  function crumbs(){
    const root=rootFor(state.folder);
    if(!root){$('ex-crumbs').textContent=state.folder||'Selecione um local';return;}
    const parts=[root];let p=state.folder;
    while(key(p)!==key(root)){const up=parent(p);if(!up||key(up)===key(p)||!within(up,root))break;parts.unshift(p);p=up;}
    parts[0]=root;
    $('ex-crumbs').innerHTML=parts.map((p,i)=>(i?'<span class="ex-crumb-sep">›</span>':'')+'<button data-crumb="'+esc(p)+'" title="'+esc(p)+'">'+esc(base(p))+'</button>').join('');
    $('ex-up').disabled=key(state.folder)===key(root);
    $('ex-new-folder').disabled=$('ex-import').disabled=!state.folder;
    updateFolderFavorite();
  }
  function updateFolderFavorite(){
    const active=state.favorites.includes(state.folder),button=$('ex-favorite-folder');
    button.disabled=!state.folder;button.textContent=active?'★ Pasta favoritada':'☆ Favoritar pasta atual';
    button.setAttribute('aria-pressed',String(active));
  }
  async function navigate(folder,select=''){
    if(!folder)return;
    const request=++state.request;state.detail++;state.selected.clear();state.focus='';
    $('ex-items').scrollTop=0;
    $('ex-count').textContent='Carregando pasta…';$('ex-items').replaceChildren();$('ex-empty').hidden=true;
    try{
      const items=await api.list(folder);if(request!==state.request)return;
      state.folder=folder;state.items=items;$('ex-search').value='';$('ex-filter').value='all';
      crumbs();renderItems();renderDetail(null);
      if(select){const found=items.find(x=>key(x.path)===key(select));if(found)selectItem(found,false);}
    }catch(e){if(request===state.request){$('ex-count').textContent='Pasta indisponível';fail(e);renderItems();}}
  }
  async function reveal(file){
    const root=rootFor(file);
    if(!root){try{state.roots=await atlas.getRoots(true);}catch{}}
    if(!rootFor(file)){feedback('O local deste item está indisponível. Conecte a pasta novamente.',true);return;}
    if(state.roots.some(r=>key(r)===key(file))){await navigate(file);return;}
    await navigate(parent(file),file);
  }
  function visible(){
    const q=$('ex-search').value.trim().toLocaleLowerCase('pt-BR'),filter=$('ex-filter').value;
    return state.items.filter(f=>(!q||f.name.toLocaleLowerCase('pt-BR').includes(q))&&(filter==='all'||f.kind===filter||(filter==='other'&&['other','image','text','word'].includes(f.kind))));
  }
  function statusTag(f){
    const s=statuses[f.status];return s?'<span class="ex-status '+s[1]+'"><i></i>'+s[0]+'</span>':
      f.category?'<span class="ex-status neutral">'+esc(f.category)+'</span>':'<span class="ex-dash">—</span>';
  }
  function renderItems(){
    const items=visible(),root=$('ex-items');root.className='ex-items '+(state.mode==='grid'?'ex-grid':'ex-list');
    $('ex-list-header').hidden=state.mode==='grid';
    root.innerHTML=items.map((f,i)=>'<div class="ex-item" role="button" tabindex="0" data-index="'+i+'" aria-label="'+esc(f.name)+'" aria-selected="'+state.selected.has(f.path)+'">'+
      '<div class="ex-item-name">'+glyph(f.kind)+'<span><b>'+esc(f.name)+'</b><small>'+esc(typeNames[f.kind])+'</small></span></div>'+
      '<span class="ex-cell-type">'+esc(typeNames[f.kind])+'</span><span class="ex-cell-date">'+esc(date(f.modified))+'</span>'+
      '<span class="ex-cell-size">'+(f.isDirectory?'—':bytes(f.size))+'</span><span class="ex-cell-status">'+statusTag(f)+'</span>'+
      '<button class="ex-star '+(state.favorites.includes(f.path)?'active':'')+'" data-star="'+i+'" title="Alternar favorito" aria-label="Alternar favorito">'+(state.favorites.includes(f.path)?'★':'☆')+'</button></div>').join('');
    root._items=items;$('ex-empty').hidden=items.length>0;
    $('ex-count').textContent=items.length+' de '+state.items.length+' item(ns)';
    updateSelection();
  }
  function updateSelection(){
    const items=$('ex-items');
    for(const row of items.querySelectorAll('.ex-item')){
      const f=items._items[+row.dataset.index];row.classList.toggle('selected',state.selected.has(f.path));
      row.setAttribute('aria-selected',String(state.selected.has(f.path)));
    }
    $('ex-selection').hidden=!state.selected.size;$('ex-selection-count').textContent=state.selected.size+' selecionado(s)';
  }
  function selectItem(f,multi){
    if(!multi)state.selected.clear();
    if(multi&&state.selected.has(f.path)){state.selected.delete(f.path);if(state.focus===f.path)state.focus='';}
    else{state.selected.add(f.path);state.focus=f.path;}
    updateSelection();renderDetail(state.focus?f:null);
  }
  async function toggleStar(f){
    const result=await atlas.toggleFavorite(f.path);state.favorites=result.favorites;renderSide();renderItems();updateFolderFavorite();
    if(state.focus===f.path)renderDetail(f);feedback(result.added?'Adicionado aos favoritos.':'Removido dos favoritos.');
  }
  function detailHeader(f){
    const notes=state.notes.filter(n=>n.filePath===f.path);
    return '<div class="ex-detail-title">'+glyph(f.kind)+'<div><b>'+esc(f.name)+'</b><small>'+esc(typeNames[f.kind])+'</small></div></div>'+
      '<div class="ex-detail-meta"><span>Local</span><p title="'+esc(f.path)+'">'+esc(f.path)+'</p>'+
      (f.modified?'<span>Modificado</span><p>'+esc(date(f.modified))+'</p>':'')+
      (!f.isDirectory&&f.size!==undefined?'<span>Tamanho</span><p>'+bytes(f.size)+'</p>':'')+
      (f.status?statusTag(f):'')+'</div>'+
      '<div class="ex-detail-actions"><button class="ex-btn ex-primary" data-detail-action="open">'+(f.isDirectory?'Abrir pasta':'Abrir documento')+' ↗</button>'+
      '<button class="ex-btn ex-secondary" data-detail-action="star">'+(state.favorites.includes(f.path)?'★ Remover favorito':'☆ Adicionar favorito')+'</button>'+
      '<button class="ex-btn ex-secondary" data-detail-action="remind">◷ Criar lembrete</button>'+
      (f.kind==='pdf'&&f.status?'<button class="ex-btn ex-secondary" data-detail-action="compare">⇄ Conferir com planilha</button>':'')+'</div>'+
      notes.map(n=>'<div class="ex-note"><b>◷ '+esc(date(n.notifyAt))+'</b><p>'+esc(n.text)+'</p><button class="ex-link" data-edit-note="'+esc(n.id)+'">Editar</button> <button class="ex-link" data-delete-note="'+esc(n.id)+'">Excluir</button></div>').join('');
  }
  function renderDetail(f,sheet){
    const id=++state.detail,detail=$('ex-detail');detail._item=f;
    if(!f){detail.innerHTML='<div class="ex-detail-empty">'+glyph('folder')+'<b>Detalhes do item</b><p>Selecione um documento ou pasta para ver a prévia.</p></div>';return;}
    detail.innerHTML='<div class="ex-preview-box"><div class="ex-preview-label">'+(f.isDirectory?'Estrutura da pasta':'Prévia do documento')+'</div><div id="ex-preview-content" class="ex-preview-content">Carregando…</div></div>'+detailHeader(f);
    if(f.isDirectory){renderFolderPreview(f,id);return;}
    api.preview(f.path,{sheet}).then(data=>{
      if(id!==state.detail)return;
      const box=$('ex-preview-content');box.replaceChildren();
      if(data.kind==='pdf'){
        const frame=document.createElement('iframe');frame.title='Prévia do PDF';frame.src='atlas-pdf://viewer/explorer-preview.html';
        frame.onload=()=>frame.contentWindow?.postMessage({type:'explorer-pdf',bytes:data.bytes},'*');box.append(frame);
      }else if(data.kind==='image'){
        const image=document.createElement('img'),mime={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.bmp':'image/bmp'}[data.extension];
        const blob=new Blob([new Uint8Array(data.bytes)],{type:mime});const url=URL.createObjectURL(blob);image.src=url;image.alt=f.name;
        image.onload=()=>URL.revokeObjectURL(url);image.onerror=()=>URL.revokeObjectURL(url);box.append(image);
      }else if(data.kind==='text'||data.kind==='word'){
        const pre=document.createElement('pre');pre.textContent=data.text+(data.truncated?'\n…':'');box.append(pre);
      }else if(data.kind==='sheet'){
        const select=sheetSelect(data);
        select.onchange=()=>renderDetail(f,select.value);box.append(select);
        const expand=document.createElement('button');expand.className='ex-sheet-expand';expand.textContent='↗ Ampliar prévia';
        expand.onclick=()=>openSheetPreview(f,data);box.append(expand);
        drawSheet(box,data);
      }else box.textContent='Prévia indisponível para este tipo. Use Abrir documento.';
    }).catch(e=>{if(id===state.detail)$('ex-preview-content').textContent=e.message||'Prévia indisponível.';});
  }
  function sheetSelect(data){
    const select=document.createElement('select');select.setAttribute('aria-label','Aba da planilha');
    for(const name of data.sheetNames)select.add(new Option(name,name));select.value=data.sheet;return select;
  }
  function columnName(n){
    let s='';for(n++;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;
  }
  function drawSheet(container,data){
    const formatting=data.formatting||{},scroll=document.createElement('div'),table=document.createElement('table');
    scroll.className='ex-sheet-scroll';table.className='ex-sheet';
    const count=data.rows[0]?.length||0,cols=document.createElement('colgroup');
    table.style.width=(32+Array.from({length:count},(_,c)=>formatting.widths?.[c]||90).reduce((a,b)=>a+b,0))+'px';
    const indexCol=document.createElement('col');indexCol.style.width='32px';cols.append(indexCol);
    for(let c=0;c<count;c++){const col=document.createElement('col');col.style.width=(formatting.widths?.[c]||90)+'px';cols.append(col);}
    table.append(cols);
    const head=table.createTHead().insertRow(),corner=document.createElement('th');corner.textContent='';head.append(corner);
    for(let c=0;c<count;c++){const th=document.createElement('th');th.textContent=columnName(c+(data.columnOffset||0));head.append(th);}
    const body=table.createTBody(),starts=new Map(),covered=new Set();
    for(const m of formatting.merges||[]){
      starts.set(m.r+','+m.c,m);
      for(let r=m.r;r<m.r+m.rows;r++)for(let c=m.c;c<m.c+m.columns;c++)if(r!==m.r||c!==m.c)covered.add(r+','+c);
    }
    data.rows.forEach((row,r)=>{
      const tr=body.insertRow();if(formatting.heights?.[r])tr.style.height=formatting.heights[r]+'px';
      const label=document.createElement('th');label.textContent=String(r+(data.offset||0)+1);tr.append(label);
      for(let c=0;c<count;c++){
        const key=r+','+c;if(covered.has(key))continue;
        const td=tr.insertCell(),merge=starts.get(key),style=formatting.styles?.[r]?.[c]||{};
        td.textContent=row[c]??'';if(merge){td.rowSpan=merge.rows;td.colSpan=merge.columns;}
        if(style.background)td.style.backgroundColor=style.background;
        if(style.color)td.style.color=style.color;
        if(style.bold)td.style.fontWeight='700';
        if(style.italic)td.style.fontStyle='italic';
        if(style.underline||style.strike)td.style.textDecoration=[style.underline?'underline':'',style.strike?'line-through':''].filter(Boolean).join(' ');
        if(style.fontSize)td.style.fontSize=style.fontSize+'pt';
        td.style.textAlign=style.align|| (style.numeric?'right':'left');
        if(style.vertical)td.style.verticalAlign=style.vertical==='center'?'middle':style.vertical;
        if(style.wrap)td.classList.add('ex-cell-wrap');
        for(const [side,border] of Object.entries(style.borders||{})){
          if(!['left','right','top','bottom'].includes(side))continue;
          const line=String(border.style||''),kind=/dash/i.test(line)?'dashed':/dot/i.test(line)?'dotted':line==='double'?'double':'solid';
          const width=/thick|double/i.test(line)?3:/medium/i.test(line)?2:1;
          td.style.setProperty('border-'+side,width+'px '+kind+' '+(border.color||'#777777'));
        }
      }
    });
    scroll.append(table);container.append(scroll);
    if(data.totalRows>data.rows.length||data.totalColumns>count){
      const note=document.createElement('small');note.className='ex-sheet-note';
      note.textContent='Prévia parcial. Amplie para navegar pelas linhas e colunas.';container.append(note);
    }
  }
  function openSheetPreview(file,data){
    const dialog=document.createElement('dialog');dialog.className='ex-sheet-dialog';
    const header=document.createElement('header'),title=document.createElement('b'),close=document.createElement('button');
    title.textContent=file.name;close.textContent='Fechar';close.className='ex-btn ex-secondary';close.onclick=()=>dialog.close();
    header.append(title,close);dialog.append(header);
    const select=sheetSelect(data),content=document.createElement('div');content.className='ex-sheet-dialog-content';
    const pager=document.createElement('nav');pager.className='ex-sheet-pager';pager.setAttribute('aria-label','Navegação da planilha');
    const buttons={},status=document.createElement('span');let current=data,request=0;
    for(const [key,label] of [['up','↑ Linhas anteriores'],['down','↓ Próximas linhas'],['left','← Colunas anteriores'],['right','→ Próximas colunas']]){
      const button=document.createElement('button');button.className='ex-btn ex-secondary';button.textContent=label;
      buttons[key]=button;pager.append(button);
      button.onclick=()=>{
        const r=current.offset||0,c=current.columnOffset||0;
        load(Math.max(0,r+(key==='down'?current.limit:key==='up'?-current.limit:0)),
          Math.max(0,c+(key==='right'?current.columns:key==='left'?-current.columns:0)));
      };
    }
    pager.prepend(status);dialog.append(select,pager,content);
    function display(){
      content.replaceChildren();drawSheet(content,current);
      const r=current.offset||0,c=current.columnOffset||0;
      status.textContent='Linhas '+(r+1)+'–'+Math.min(current.totalRows,r+current.limit)+' · Colunas '+columnName(c)+'–'+columnName(Math.max(c,Math.min(current.totalColumns-1,c+current.columns-1)));
      buttons.up.disabled=r===0;buttons.left.disabled=c===0;
      buttons.down.disabled=r+current.limit>=current.totalRows;buttons.right.disabled=c+current.columns>=current.totalColumns;
    }
    async function load(offset,columnOffset){
      const version=++request;content.textContent='Carregando…';
      for(const button of Object.values(buttons))button.disabled=true;
      try{const next=await api.preview(file.path,{sheet:select.value,offset,columnOffset});
        if(!dialog.isConnected||version!==request)return;current=next;display();
      }catch(e){if(version===request){display();content.prepend(document.createTextNode(e.message||'Prévia indisponível.'));}}
    }
    select.onchange=()=>load(0,0);
    display();
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});document.body.append(dialog);dialog.showModal();
  }
  function treeList(container,items,depth=0){
    const list=document.createElement('div');list.className='ex-tree-list';
    for(const f of items){
      if(f.isDirectory){
        const details=document.createElement('details'),summary=document.createElement('summary'),children=document.createElement('div');
        summary.innerHTML=glyph('folder')+'<span>'+esc(f.name)+'</span>';details.append(summary,children);
        let loaded=false;details.ontoggle=async()=>{
          if(!details.open||loaded)return;loaded=true;children.textContent='Carregando…';
          try{const next=await api.list(f.path);children.replaceChildren();treeList(children,next,depth+1);if(!next.length)children.textContent='Pasta vazia';}
          catch(e){children.textContent=e.message;loaded=false;}
        };list.append(details);
      }else{
        const button=document.createElement('button');button.className='ex-tree-file';button.innerHTML=glyph(f.kind)+'<span>'+esc(f.name)+'</span>';
        button.onclick=()=>void reveal(f.path);list.append(button);
      }
    }container.append(list);
  }
  function renderFolderPreview(f,id){
    const box=$('ex-preview-content');box.innerHTML='<form class="ex-tree-search"><input placeholder="Buscar nome nesta pasta e subpastas" aria-label="Buscar dentro da pasta" required><button>Buscar</button></form><div class="ex-tree-content">Carregando estrutura…</div>';
    const area=box.querySelector('.ex-tree-content'),form=box.querySelector('form');
    api.list(f.path).then(items=>{if(id!==state.detail)return;area.replaceChildren();treeList(area,items);if(!items.length)area.textContent='Pasta vazia.';}).catch(e=>{if(id===state.detail)area.textContent=e.message;});
    form.onsubmit=async e=>{
      e.preventDefault();const query=form.querySelector('input').value.trim();if(!query)return;
      area.textContent='Pesquisando nas subpastas…';
      try{
        const result=await api.search(f.path,query);if(id!==state.detail)return;area.replaceChildren();
        const caption=document.createElement('p');caption.textContent=result.matches.length+' resultado(s)'+(result.truncated?' · busca limitada':'');area.append(caption);
        for(const item of result.matches){
          const btn=document.createElement('button');btn.className='ex-tree-result';btn.innerHTML=glyph(item.kind)+'<span><b>'+esc(item.name)+'</b><small>'+esc(item.path)+'</small></span>';
          btn.onclick=()=>void reveal(item.path);area.append(btn);
        }
      }catch(e){if(id===state.detail)area.textContent=e.message;}
    };
  }
  async function openItem(f){
    if(f.isDirectory){await navigate(f.path);return;}
    await atlas.openFile(f.path);
  }
  function localInput(value){
    const d=value?new Date(value):new Date(Date.now()+3600000);
    return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
  }
  function reminder(f,n=null){
    state.reminder={file:f,n};$('ex-reminder-title').textContent=n?'Editar lembrete':'Criar lembrete';
    $('ex-reminder-file').textContent=f;$('ex-reminder-text').value=n?.text||'';$('ex-reminder-error').textContent='';
    $('ex-reminder-at').min=localInput(new Date().toISOString());$('ex-reminder-at').value=localInput(n?.notifyAt);
    $('ex-reminder-dialog').showModal();$('ex-reminder-text').focus();
  }
  async function activate(){
    if(initialization)return initialization;
    if(state.started){await syncConfig();updateFolderFavorite();return;}
    state.started=true;
    initialization=(async()=>{try{
      const [locations,c,profile]=await Promise.all([api.locations(),atlas.getConfig(),atlas.getUserProfile()]);
      const roots=await atlas.getRoots();
      state.locations=locations;state.roots=roots;state.favorites=c.favorites||[];state.notes=c.notes||[];renderSide();
      const initial=c.financialRoot&&rootFor(c.financialRoot)?c.financialRoot:locations[0]?.path||profile.home;
      if(initial)await navigate(initial);else feedback('Conecte uma pasta para começar.');
    }catch(e){state.started=false;fail(e);}finally{initialization=null;}})();
    return initialization;
  }
  window.atlasExplorer={activate,navigate:p=>void navigate(p),reveal:async p=>{await activate();await reveal(p);}};
  $('ex-items').addEventListener('click',e=>{
    const row=e.target.closest('.ex-item');if(!row)return;
    const f=$('ex-items')._items[+row.dataset.index];if(!f)return;
    if(e.target.closest('[data-star]')){void toggleStar(f).catch(fail);return;}
    selectItem(f,e.ctrlKey||e.metaKey);
  });
  $('ex-items').addEventListener('dblclick',e=>{
    if(e.target.closest('[data-star]'))return;
    const row=e.target.closest('.ex-item'),f=row&&$('ex-items')._items[+row.dataset.index];if(f)void openItem(f).catch(fail);
  });
  $('ex-items').addEventListener('keydown',e=>{
    if(!['Enter',' '].includes(e.key)||e.target.closest('button'))return;
    const row=e.target.closest('.ex-item'),f=row&&$('ex-items')._items[+row.dataset.index];if(!f)return;
    e.preventDefault();if(e.key==='Enter')void openItem(f).catch(fail);else selectItem(f,e.ctrlKey||e.metaKey);
  });
  $('ex-detail').addEventListener('click',async e=>{
    const f=$('ex-detail')._item,action=e.target.closest('[data-detail-action]')?.dataset.detailAction;
    try{
      if(action==='open'&&f)await openItem(f);
      if(action==='star'&&f)await toggleStar(f);
      if(action==='remind'&&f)reminder(f.path);
      if(action==='compare'&&f){const m=base(parent(f.path)).match(/^(0[1-9]|1[0-2]) - /);if(m)window.arrecReview?.open({month:+m[1],pdf:f.name});}
      const edit=e.target.closest('[data-edit-note]')?.dataset.editNote,del=e.target.closest('[data-delete-note]')?.dataset.deleteNote;
      if(edit){const n=state.notes.find(n=>n.id===edit);if(n)reminder(n.filePath,n);}
      if(del&&confirm('Excluir este lembrete?')){
        await api.deleteReminder(del);await syncConfig();renderDetail(f);feedback('Lembrete excluído.');
      }
    }catch(err){fail(err);}
  });
  document.querySelectorAll('.ex-sidebar').forEach(side=>side.addEventListener('click',e=>{
    const remove=e.target.closest('[data-remove-favorite]');
    if(remove){void api.removeFavorite(remove.dataset.removeFavorite).then(f=>{state.favorites=f;renderSide();renderItems();updateFolderFavorite();feedback('Favorito removido.');}).catch(fail);return;}
    const b=e.target.closest('[data-side-action]');if(!b)return;
    if(b.dataset.sideAction==='navigate')void navigate(b.dataset.value);
    else if(b.dataset.sideAction==='reminder'){const n=state.notes.find(n=>n.id===b.dataset.value);if(n)reminder(n.filePath,n);}
    else if(state.roots.some(r=>key(r)===key(b.dataset.value)))void navigate(b.dataset.value);
    else void reveal(b.dataset.value);
  }));
  $('ex-crumbs')?.addEventListener('click',e=>{const b=e.target.closest('[data-crumb]');if(b)void navigate(b.dataset.crumb);});
  $('ex-search').oninput=$('ex-filter').onchange=renderItems;
  $('ex-list').onclick=()=>{state.mode='list';$('ex-list').setAttribute('aria-pressed','true');$('ex-grid').setAttribute('aria-pressed','false');renderItems();};
  $('ex-grid').onclick=()=>{state.mode='grid';$('ex-list').setAttribute('aria-pressed','false');$('ex-grid').setAttribute('aria-pressed','true');renderItems();};
  $('ex-up').onclick=()=>{const p=parent(state.folder);if(p&&rootFor(p))void navigate(p);};
  $('ex-favorite-folder').onclick=()=>{if(state.folder)void toggleStar({path:state.folder}).catch(fail);};
  $('ex-refresh').onclick=async()=>{try{state.locations=await api.locations(true);state.roots=await atlas.getRoots();await syncConfig();if(state.folder)await navigate(state.folder);else if(state.locations[0])await navigate(state.locations[0].path);}catch(e){fail(e);}};
  $('ex-connect').onclick=async()=>{try{const p=await api.connect();if(!p)return;state.roots=await atlas.getRoots(true);await syncConfig();await navigate(p);feedback('Pasta conectada. Use a estrela para fixá-la nos favoritos.');}catch(e){fail(e);}};
  $('ex-import').onclick=async()=>{try{const results=await api.importFiles(state.folder);if(!results.length)return;
    await navigate(state.folder);const errors=results.filter(r=>!r.ok);feedback((results.length-errors.length)+' arquivo(s) copiado(s).'+(errors.length?' '+errors.map(r=>r.name+': '+r.error).join(' · '):''),!!errors.length);
  }catch(e){fail(e);}};
  $('ex-new-folder').onclick=()=>{if(!state.folder)return;$('ex-folder-location').textContent=state.folder;$('ex-folder-name').value='';$('ex-folder-error').textContent='';$('ex-folder-dialog').showModal();$('ex-folder-name').focus();};
  for(const id of ['ex-folder-close','ex-folder-cancel'])$(id).onclick=()=>$('ex-folder-dialog').close();
  $('ex-folder-form').onsubmit=async e=>{e.preventDefault();try{await api.createFolder(state.folder,$('ex-folder-name').value);$('ex-folder-dialog').close();await navigate(state.folder);feedback('Pasta criada.');}catch(err){$('ex-folder-error').textContent=err.message;}};
  for(const id of ['ex-reminder-close','ex-reminder-cancel'])$(id).onclick=()=>$('ex-reminder-dialog').close();
  $('ex-reminder-form').onsubmit=async e=>{e.preventDefault();if(!state.reminder)return;
    try{await api.saveReminder({path:state.reminder.file,id:state.reminder.n?.id,text:$('ex-reminder-text').value,notifyAt:$('ex-reminder-at').value});
      $('ex-reminder-dialog').close();await syncConfig();renderDetail($('ex-detail')._item);feedback('Lembrete agendado.');
    }catch(err){$('ex-reminder-error').textContent=err.message;}
  };
  $('ex-favorite-selected').onclick=async()=>{try{
    for(const p of state.selected)if(!state.favorites.includes(p)){const r=await atlas.toggleFavorite(p);state.favorites=r.favorites;}
    renderSide();renderItems();feedback('Favoritos atualizados.');
  }catch(e){fail(e);}};
  $('ex-clear').onclick=()=>{state.selected.clear();state.focus='';updateSelection();renderDetail(null);};
  document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&$('page-explorer').classList.contains('active')){e.preventDefault();$('ex-search').focus();}});
  api.onReveal(async file=>{document.querySelector('.nav-item[data-page="explorer"]')?.click();await activate();await reveal(file);});
})();
