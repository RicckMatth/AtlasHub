(()=>{
  const $=id=>document.getElementById(id),api=window.atlas;
  if(!api||!$('wd-new-goal'))return;
  const sections={priority:'Prioridades',review:'Conferências',notes:'Lembretes e notas',routines:'Automações e rotinas'};
  const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
  const basename=p=>String(p||'').split(/[\\/]/).filter(Boolean).at(-1)||String(p||'');
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const date=v=>v?new Date(v.length===10?v+'T12:00:00':v).toLocaleDateString('pt-BR'):'Sem data';
  const time=v=>v?new Date(v).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):'';
  const go=page=>document.querySelector('.nav-item[data-page="'+page+'"]:not(:disabled)')?.click();
  const fileType=p=>/\.pdf$/i.test(p)?'pdf':/\.(xls|xlsx|xlsm|xlsb|csv)$/i.test(p)?'sheet':/\.[a-z0-9]{2,5}$/i.test(p)?'file':'folder';
  const marks={pdf:'▤',sheet:'▦',file:'▧',folder:'▰',note:'✎',alert:'△',flow:'⚙',check:'✓'};
  let config={},activity=null,daily=null,loading=0,dialogMode='',draft=null;
  const dialog=document.createElement('dialog');dialog.className='wd-dialog';document.body.append(dialog);
  const toast=document.createElement('div');toast.className='wd-toast';toast.setAttribute('role','status');document.body.append(toast);
  function message(text,bad=false){toast.textContent=text;toast.classList.toggle('bad',bad);toast.classList.add('visible');clearTimeout(message.timer);message.timer=setTimeout(()=>toast.classList.remove('visible'),4200);}
  const fail=e=>message(e?.message||'Não foi possível concluir a ação.',true);
  const safe=fn=>async(...args)=>{try{return await fn(...args);}catch(e){fail(e);}};
  function showDialog(title,body,footer=''){
    dialog.innerHTML='<form id="wd-dialog-form"><header><h2>'+esc(title)+'</h2><button type="button" class="wd-close" aria-label="Fechar">×</button></header><div class="wd-dialog-body">'+body+'</div><p class="wd-error" role="alert"></p><footer>'+footer+'</footer></form>';
    dialog.querySelector('.wd-close').onclick=()=>dialog.close();
    dialog.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>dialog.close());
    if(!dialog.open)dialog.showModal();
  }
  const cancel='<button type="button" class="wd-btn" data-close>Cancelar</button>';
  const save='<button class="wd-btn primary" type="submit">Salvar</button>';
  function onSubmit(fn){dialog.querySelector('form').onsubmit=async e=>{e.preventDefault();const btn=dialog.querySelector('[type=submit]');if(btn)btn.disabled=true;try{await fn();}catch(err){dialog.querySelector('.wd-error').textContent=err.message||'Falha ao salvar.';}finally{if(btn)btn.disabled=false;}};}
  function item(title,sub,kind='file',tone='blue',buttons=[]){
    const el=document.createElement('div');el.className='wd-item';
    const mark=document.createElement('span');mark.className='wd-symbol '+tone;mark.textContent=marks[kind]||'▧';
    const copy=document.createElement('div');copy.className='wd-item-copy';const b=document.createElement('b'),small=document.createElement('small');b.textContent=title;small.textContent=sub||'';copy.append(b,small);el.append(mark,copy);
    if(buttons.length){const actions=document.createElement('div');actions.className='wd-item-actions';for(const [label,fn,aria] of buttons){const btn=document.createElement('button');btn.type='button';btn.textContent=label;btn.title=aria||label;btn.setAttribute('aria-label',aria||label);btn.onclick=safe(fn);actions.append(btn);}el.append(actions);}
    return el;
  }
  function empty(el,text){if(!el.children.length){const p=document.createElement('p');p.className='wd-empty';p.textContent=text;el.append(p);}}
  async function reveal(p){go('explorer');if(window.atlasExplorer?.reveal)await window.atlasExplorer.reveal(p);}
  async function openFile(p,kind){if(kind==='folder')return reveal(p);await api.openFile(p);await refresh();}
  async function refresh(){
    const id=++loading,c=await api.getConfig();if(id!==loading)return;
    config=c;render();
  }
  async function update(action,payload){config.workspacePanel=await api.workspacePanelSave(action,payload);render();}
  async function pick(kind){return api.workspacePick(kind);}
  function pickerChoice(){
    return new Promise(resolve=>{
      let chosen=null;
      showDialog('Adicionar pasta ou arquivo','<p>Escolha o tipo de item no seletor do Windows.</p><div class="wd-choice"><button type="button" class="wd-btn" data-pick="folder">▰ Escolher pasta</button><button type="button" class="wd-btn" data-pick="file">▤ Escolher arquivos</button></div>',cancel);
      const onClose=()=>{dialog.removeEventListener('close',onClose);resolve(chosen||[]);};
      dialog.addEventListener('close',onClose);
      dialog.querySelectorAll('[data-pick]').forEach(b=>b.onclick=async()=>{try{chosen=await pick(b.dataset.pick);dialog.close();}catch(e){dialog.querySelector('.wd-error').textContent=e.message;}});
    });
  }
  function goalDialog(kind='priority',goal=null,paths=[]){
    draft={...goal,kind,paths:[...(goal?.paths||paths)]};dialogMode='goal';
    showDialog(goal?'Editar objetivo':'Novo objetivo',
      '<label>Título<input id="wd-g-title" maxlength="160" required value="'+esc(goal?.title||'')+'" placeholder="Ex. Conferir arrecadação"></label>'+
      '<label>Tipo<select id="wd-g-kind"><option value="priority">Prioridade</option><option value="review">Conferência</option></select></label>'+
      '<label>Data prevista<input id="wd-g-date" type="date" value="'+esc(goal?.date||today())+'"></label>'+
      '<label>Descrição<textarea id="wd-g-desc" maxlength="1000" rows="3" placeholder="Detalhes do objetivo">'+esc(goal?.description||'')+'</textarea></label>'+
      '<div class="wd-attach-list" id="wd-g-paths"></div><button class="wd-btn" type="button" id="wd-g-add">＋ Vincular item</button>',cancel+save);
    $('wd-g-kind').value=kind;
    const pathsRender=()=>{const box=$('wd-g-paths');box.replaceChildren();for(const p of draft.paths)box.append(item(basename(p),p,fileType(p),'blue',[['×',()=>{draft.paths=draft.paths.filter(x=>x!==p);pathsRender();},'Remover vínculo']]));};
    pathsRender();
    $('wd-g-add').onclick=safe(async()=>{
      // Preserve entered fields while the native picker is open.
      const kind=await chooseKind();if(!kind)return;
      const files=await pick(kind);draft.paths=[...new Set([...draft.paths,...files.map(f=>f.path)])];pathsRender();
    });
    if(goal){
      const remove=document.createElement('button');remove.type='button';remove.className='wd-btn danger';remove.textContent='Excluir objetivo';
      remove.onclick=safe(async()=>{if(confirm('Excluir este objetivo? Os arquivos vinculados serão preservados.')){await update('delete',{id:goal.id});dialog.close();message('Objetivo excluído.');}});
      dialog.querySelector('footer').prepend(remove);
    }
    onSubmit(async()=>{await update('save',{id:goal?.id,title:$('wd-g-title').value,kind:$('wd-g-kind').value,date:$('wd-g-date').value,description:$('wd-g-desc').value,paths:draft.paths});dialog.close();message('Objetivo salvo.');});
    $('wd-g-title').focus();
  }
  function chooseKind(){
    return new Promise(resolve=>{
      const choice=document.createElement('dialog');choice.className='wd-dialog';
      choice.innerHTML='<header><h2>Selecionar item</h2></header><div class="wd-dialog-body"><p>Escolha o tipo de item.</p><div class="wd-choice"><button class="wd-btn" data-kind="folder">▰ Pasta</button><button class="wd-btn" data-kind="file">▤ Arquivos</button></div></div><footer><button class="wd-btn" data-cancel>Cancelar</button></footer>';
      document.body.append(choice);let value=null;
      choice.querySelectorAll('[data-kind]').forEach(b=>b.onclick=()=>{value=b.dataset.kind;choice.close();});
      choice.querySelector('[data-cancel]').onclick=()=>choice.close();
      choice.onclose=()=>{choice.remove();resolve(value);};choice.showModal();
    });
  }
  function settings(){
    const active=config.workspacePanel?.sections||{};
    showDialog('Personalizar área',Object.entries(sections).map(([key,label])=>'<label class="wd-check"><input type="checkbox" name="section" value="'+key+'" '+(active[key]!==false?'checked':'')+'> '+label+'</label>').join('')+
      '<p>Os objetivos continuam salvos quando uma seção fica oculta.</p>',cancel+save);
    onSubmit(async()=>{const selected=new Set([...dialog.querySelectorAll('[name=section]:checked')].map(x=>x.value));await update('settings',Object.fromEntries(Object.keys(sections).map(k=>[k,selected.has(k)])));dialog.close();message('Preferências salvas.');});
  }
  function noteDialog(note=null){
    let local='';
    if(note?.notifyAt){const d=new Date(note.notifyAt);local=new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);}
    showDialog(note?'Editar nota':'Nova nota','<label>Título<input id="wd-n-title" required maxlength="90" value="'+esc(note?.title||'')+'"></label>'+
      '<label>Descrição<textarea id="wd-n-text" required maxlength="1400" rows="4">'+esc(note?.text||'')+'</textarea></label>'+
      '<label>Notificar em (opcional)<input id="wd-n-date" type="datetime-local" value="'+esc(local)+'"></label>',cancel+save);
    if(note){
      const remove=document.createElement('button');remove.type='button';remove.className='wd-btn danger';remove.textContent='Excluir lembrete/nota';
      remove.onclick=safe(()=>deleteNote(note));dialog.querySelector('footer').prepend(remove);
    }
    onSubmit(async()=>{const value=$('wd-n-date').value;await api.saveNote({id:note?.id,title:$('wd-n-title').value,text:$('wd-n-text').value,priority:note?.priority||'normal',notifyAt:value?new Date(value).toISOString():null});dialog.close();await refresh();message('Nota salva.');});
  }
  async function deleteNote(note){
    if(!confirm('Excluir este lembrete ou nota? O arquivo vinculado será preservado.'))return;
    await api.deleteNote(note.id);if(dialog.open)dialog.close();await refresh();
    await window.atlasWorkspaceRefresh?.();message('Lembrete/nota excluído.');
  }
  async function removeGoal(goal){
    if(!confirm('Retirar este '+(goal.kind==='priority'?'objetivo da lista de prioridades':'objetivo de conferência')+'? Os arquivos serão preservados.'))return;
    await update('delete',{id:goal.id});message('Objetivo retirado da lista.');
  }
  async function unlinkGoalFile(goal,file){
    if(!confirm('Retirar este documento do objetivo? O arquivo original será preservado.'))return;
    await update('save',{...goal,paths:(goal.paths||[]).filter(p=>p!==file)});message('Documento desvinculado.');
  }
  function render(){
    const panel=config.workspacePanel||{},goals=panel.goals||[],tasks=config.tasks||[],now=today();
    const relevant=goals.filter(g=>!g.date||g.date===now||(!g.done&&g.date<now));
    const dailyTasks=tasks.filter(t=>!t.due||t.due<=now);
    const all=[...relevant,...dailyTasks],done=all.filter(x=>x.done).length,issues=activity?.available?(activity.reconciliation?.[String(new Date().getMonth()+1)]?.pdfs||[]).filter(x=>['different','review'].includes(x.state)):[];
    const pending=all.length-done,percent=all.length?Math.round(done/all.length*100):0;
    $('wd-day-label').textContent=new Date().toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long'});
    $('wd-summary').replaceChildren();
    for(const [value,label,tone,progress] of [[done,'Concluídos','green',percent],[pending,'Pendentes','gold',pending?100:0],[issues.length,'Divergências','coral',issues.length?100:0]]){
      const el=document.createElement('div');el.className='wd-stat';el.innerHTML='<span class="wd-ring '+tone+'" style="--wd-progress:'+progress+'%"><b>'+value+'</b></span><small>'+label+'</small>'; $('wd-summary').append(el);
    }
    const events=$('wd-events');events.replaceChildren();
    for(const e of (activity?.events||[]).filter(e=>e.at?.slice(0,10)===now).slice(0,4)){
      events.append(item(e.file.name,(e.type==='new'?'Detectado':'Modificado')+' · '+time(e.at),'file','blue',[['↗',()=>reveal(e.file.path),'Localizar no Explorador']]));
    }
    empty(events,'Nenhuma alteração monitorada hoje.');
    const used=$('wd-used');used.replaceChildren();
    for(const f of (activity?.usage||[]).slice(0,5))used.append(item(f.name,f.count+' acesso(s) · '+date(f.lastOpened),fileType(f.path),fileType(f.path)==='pdf'?'coral':'green',[['↗',()=>openFile(f.path,fileType(f.path)),'Abrir arquivo']]));
    empty(used,'Os arquivos abertos pelo Atlas aparecerão aqui.');
    const fav=$('wd-favorites');fav.replaceChildren();
    for(const p of (config.favorites||[]).slice(0,8))fav.append(item(basename(p),p,fileType(p),'gold', [['↗',()=>reveal(p),'Localizar favorito'],['☆',async()=>{await api.toggleFavorite(p);await refresh();},'Remover favorito']]));
    empty(fav,'Adicione uma pasta ou arquivo aos favoritos.');
    document.querySelectorAll('[data-wd-section]').forEach(el=>el.hidden=panel.sections?.[el.dataset.wdSection]===false);
    const pri=$('wd-priority'),review=$('wd-review'),notes=$('wd-notes'),routines=$('wd-routines');
    for(const el of [pri,review,notes,routines])el.replaceChildren();
    for(const g of [...relevant,...goals.filter(g=>g.date>now&&!g.done)]){
      const target=g.kind==='review'?review:pri;
      const buttons=[[g.done?'↶':'✓',async()=>update('toggle',{id:g.id,done:!g.done}),g.done?'Reabrir objetivo':'Concluir objetivo'],
        ['✎',()=>goalDialog(g.kind,g),'Editar objetivo'],['×',()=>removeGoal(g),g.kind==='priority'?'Retirar prioridade':'Excluir objetivo']];
      target.append(item(g.title,(g.done?'Concluído':date(g.date))+(g.description?' · '+g.description:''),'check',g.done?'green':g.kind==='review'?'coral':'gold',buttons));
      for(const p of g.paths||[])target.append(item(basename(p),'Item vinculado',fileType(p),'blue',[['↗',()=>reveal(p),'Localizar item'],['×',()=>unlinkGoalFile(g,p),'Retirar documento do objetivo']]));
    }
    for(const p of issues)review.append(item(p.name,p.state==='different'?'Valores divergentes':'Revisão necessária','alert','coral',[['Conferir',()=>window.arrecReview?window.arrecReview.open({month:new Date().getMonth()+1,pdf:p.name}):go('arrecadacao')]]));
    for(const t of dailyTasks.slice(0,6))notes.append(item(t.title,t.done?'Concluída':'Tarefa · '+date(t.due),'check',t.done?'green':'gold',[['✓',async()=>{await api.saveWorkTask({...t,done:!t.done});await refresh();},t.done?'Reabrir tarefa':'Concluir tarefa']]));
    for(const n of (config.notes||[]).slice(0,6))notes.append(item(n.title,n.notifyAt?'Lembrete · '+date(n.notifyAt)+' '+time(n.notifyAt):n.text,'note','gold',[['✎',()=>noteDialog(n),'Editar nota'],['×',()=>deleteNote(n),'Excluir lembrete/nota']]));
    for(const [name,sub,page] of [['Arrecadação','Conferir PDFs e planilhas','arrecadacao'],['Extratos diários',daily?.state==='ready'?'Lote disponível':'Consultar extratos','pdfs']])routines.append(item(name,sub,'flow','blue',[['→',()=>go(page),'Abrir '+name]]));
    for(const f of (config.automations||[]).filter(f=>!f.nodes?.some(n=>n.type==='notification')).slice(0,5))routines.append(item(f.name,'Rotina salva','flow','blue',[['▶',async()=>{if(!confirm('Executar “'+f.name+'”? Os resultados serão gravados no destino configurado.'))return;const result=await api.runVisualAutomation(f);message('Rotina concluída · '+result.items+' item(ns).');},'Executar rotina']]));
    empty(pri,'Nenhuma prioridade para hoje.');empty(review,'Nenhuma divergência conhecida. Consulte Arrecadação para conferir.');empty(notes,'Nenhuma nota ou tarefa registrada.');
    $('wd-progress-text').textContent=done+' de '+all.length+' objetivos e tarefas concluídos · '+percent+'%';$('wd-progress-bar').style.width=percent+'%';
  }
  async function showArea(id){
    const c=await api.getConfig(),area=(c.workspaces||[]).find(w=>w.id===id);if(!area)throw new Error('Área não encontrada.');
    showDialog(area.name,'<p>'+esc(area.description||'Arquivos e pastas desta área')+'</p><div id="wd-area-items" class="wd-list"></div>',cancel);
    const list=$('wd-area-items');
    for(const entry of area.items||area.folders||[]){const p=typeof entry==='string'?entry:entry.path;list.append(item(basename(p),p,fileType(p),'blue',[['Prévia',async()=>{dialog.close();await reveal(p);}],['↗',async()=>{dialog.close();await openFile(p,entry.kind==='folder'||typeof entry==='string'?'folder':'file');},'Abrir item']]));}
    empty(list,'Esta área ainda não tem itens.');
  }
  async function addToArea(id){
    const c=await api.getConfig(),area=(c.workspaces||[]).find(w=>w.id===id);if(!area)throw new Error('Área não encontrada.');
    const picked=await pickerChoice();if(!picked.length)return;
    const items=[...(area.items||area.folders||[])];const seen=new Set(items.map(x=>typeof x==='string'?x:x.path));for(const p of picked)if(!seen.has(p.path)){items.push(p);seen.add(p.path);}
    await api.saveWorkspace({...area,items});await window.atlasWorkspaceRefresh?.();await refresh();message('Itens incluídos na área.');
  }
  window.atlasWorkspacePanel={showArea:safe(showArea),addToArea:safe(addToArea)};
  $('wd-new-goal').onclick=()=>goalDialog();$('wd-customize').onclick=settings;
  document.querySelectorAll('[data-wd-add]').forEach(b=>b.onclick=()=>goalDialog(b.dataset.wdAdd));
  $('wd-new-task').onclick=()=>{$('work-new-task')?.click();}; // use the shared task dialog
  $('wd-attach').onclick=safe(async()=>{const p=await pickerChoice();if(p.length)goalDialog('priority',null,p.map(x=>x.path));});
  const drop=$('wd-drop');drop.onclick=()=>$('wd-attach').click();
  for(const event of ['dragenter','dragover'])drop.addEventListener(event,e=>{e.preventDefault();drop.classList.add('dragging');});
  drop.addEventListener('dragleave',()=>drop.classList.remove('dragging'));
  drop.addEventListener('drop',safe(async e=>{e.preventDefault();drop.classList.remove('dragging');
    const files=await api.workspaceDrop([...e.dataTransfer.files]);if(files.length)goalDialog('priority',null,files.map(f=>f.path));
  }));
  $('wd-add-favorite').onclick=safe(async()=>{const picked=await pickerChoice();for(const f of picked)if(!(config.favorites||[]).includes(f.path))await api.toggleFavorite(f.path);await refresh();if(picked.length)message('Favoritos atualizados.');});
  $('wd-explorer').onclick=()=>go('explorer');$('wd-review-all').onclick=()=>go('arrecadacao');
  $('wd-quick-note').onsubmit=safe(async e=>{e.preventDefault();const text=$('wd-note-text').value.trim();if(!text)return;await api.saveNote({title:text,text,priority:'normal'});$('wd-note-text').value='';await refresh();message('Nota salva.');});
  const noteButton=document.createElement('button');noteButton.className='wd-link';noteButton.textContent='◷ Criar lembrete com horário';noteButton.onclick=()=>noteDialog();$('wd-quick-note').after(noteButton);
  document.querySelector('.nav-item[data-page="workspaces"]')?.addEventListener('click',()=>{void safe(refresh)();});
  window.addEventListener('atlas-tasks-changed',()=>void safe(refresh)());
  api.onActivityChanged(data=>{activity=data;render();});api.onDailyBankStatus(data=>{daily=data;render();});
  void api.workActivity().then(data=>{activity=data;render();}).catch(()=>{});
  void api.dailyBankStatus().then(data=>{daily=data;render();}).catch(()=>{});
  void safe(refresh)();
})();
