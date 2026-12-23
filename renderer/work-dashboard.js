(()=>{
  const $=id=>document.getElementById(id),api=window.atlas;
  if(!api||!$('work-bell'))return;
  const paths={
    task:'<rect x="4" y="5" width="16" height="16" rx="2"/><path d="m8 13 3 3 6-7"/>',
    bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 10h18c0-2-3-3-3-10M10 21h4"/>',
    check:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
    pdf:'<path d="M6 3h8l5 5v13H6zM14 3v6h5M9 14h7m-7 3h5"/>',
    book:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11m6-11v11"/>',
    clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    alert:'<path d="m12 3 10 18H2zM12 9v5m0 3h.01"/>'
  };
  const icon=name=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+(paths[name]||paths.pdf)+'</svg>';
  const navIcons={
    home:'<path d="m3 10 9-7 9 7v10h-6v-6H9v6H3z"/>',
    explorer:'<path d="M3 7h7l2 3h9v10H3zM3 7V5h7l2 2h7v3"/>',
    workspaces:'<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="14" y="3" width="7" height="8" rx="2"/><rect x="3" y="14" width="8" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
    automations:'<path d="m13 2-9 12h7l-1 8 10-13h-7z"/>',
    arrecadacao:'<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 10h18m-13 5h3m4 0h3"/>',
    financeiro:'<path d="m3 9 9-6 9 6H3zm2 3v7m5-7v7m4-7v7m5-7v7M3 21h18"/>',
    pdfs:paths.pdf,notes:'<path d="M5 3h14v18H5zM8 8h8m-8 4h8m-8 4h5"/>'
  };
  document.querySelectorAll('.nav-item[data-page]').forEach(button=>{
    const mark=button.querySelector('.nav-icon'),drawing=navIcons[button.dataset.page];
    if(mark&&drawing)mark.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+drawing+'</svg>';
  });
  document.querySelectorAll('[data-work-icon]').forEach(el=>el.innerHTML=icon(el.dataset.workIcon));
  let activity=null,tasks=[],refreshing=false,daily=null;
  const monthNow=()=>new Date().getMonth()+1;
  const day=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
  const dateLabel=value=>{
    if(!value)return 'Sem data prevista';
    const d=new Date(value.length===10?value+'T12:00:00':value);
    return Number.isNaN(d.getTime())?'—':d.toLocaleDateString('pt-BR');
  };
  const dateTime=value=>value?new Date(value).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):'';
  const monthNames=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  const rec=()=>activity?.available?activity?.reconciliation?.[String(monthNow())]||null:null;
  const unread=()=> (activity?.events||[]).filter(e=>!e.read);
  const problems=()=> (rec()?.pdfs||[]).filter(p=>['different','review'].includes(p.state));
  const pending=()=> (rec()?.pdfs||[]).filter(p=>p.state==='pending');
  const dailyNotice=()=>daily?.enabled!==false&&(daily?.state==='ready'||(daily?.state==='waiting'&&daily?.count>0&&daily?.errors>0))?daily:null;
  const go=page=>document.querySelector('.nav-item[data-page="'+page+'"]:not(:disabled)')?.click();
  function review(pdf,month=monthNow()){
    if(window.arrecReview)window.arrecReview.open({month,pdf});else go('arrecadacao');
  }
  function empty(el,message){const p=document.createElement('div');p.className='work-empty';p.textContent=message;el.append(p);}
  function row(el,{title,subtitle,shape='pdf',tone='blue',tag='',tagTone='',action,actionText='Abrir',check}){
    const item=document.createElement('div');item.className='work-row';
    if(check){const box=document.createElement('input');box.type='checkbox';box.className='work-task-check';box.checked=!!check.done;box.setAttribute('aria-label','Concluir '+title);box.onchange=()=>check.change(box.checked);item.append(box);}
    const mark=document.createElement('span');mark.className='work-row-icon '+tone;mark.innerHTML=icon(shape);
    const copy=document.createElement('div');copy.className='work-row-copy';
    const name=document.createElement('b'),detail=document.createElement('small');name.textContent=title;detail.textContent=subtitle||'';copy.append(name,detail);
    item.append(mark,copy);
    if(tag){const badge=document.createElement('span');badge.className='work-tag '+tagTone;badge.textContent=tag;item.append(badge);}
    if(action){const button=document.createElement('button');button.className='work-row-action';button.textContent=actionText;button.onclick=()=>void Promise.resolve(action()).catch(e=>alert(e.message));item.append(button);}
    el.append(item);
  }
  async function openFile(file,eventId){
    await api.openActivityFile(file.path);
    if(eventId)activity=await api.acknowledgeActivity(eventId);
    render();
  }
  function fileRow(el,file,event){
    const title=file.name,kind=file.kind==='pdf'?'pdf':'book';
    row(el,{title,subtitle:(file.area||'Atlas')+(event?' · '+(event.type==='new'?'Novo arquivo':'Modificado')+' · '+dateTime(event.at):' · '+dateLabel(file.modified||file.lastOpened)),
      shape:kind,tone:kind==='pdf'?'coral':'green',tag:event&&!event.read?'Novo alerta':'',tagTone:'gold',
      action:()=>openFile(file,event?.id)});
  }
  function eventRow(el,event){
    const f=event.file;
    row(el,{title:f.name,subtitle:f.area+' · '+(event.type==='new'?'Arquivo detectado':'Alteração detectada')+' · '+dateLabel(event.at),
      shape:f.kind==='pdf'?'pdf':'book',tone:event.type==='new'?'blue':'gold',tag:event.read?'Lido':event.type==='new'?'Novo':'Alterado',tagTone:event.read?'':'gold',
      action:()=>f.area==='Arrecadação'&&f.kind==='pdf'?(review(f.name,f.month||monthNow()),api.acknowledgeActivity(event.id).then(v=>{activity=v;render();})):openFile(f,event.id),
      actionText:f.area==='Arrecadação'&&f.kind==='pdf'?'Conferir':'Abrir'});
  }
  function problemRow(el,p){
    row(el,{title:p.name,subtitle:'Arrecadação · '+monthNames[monthNow()-1],shape:'alert',tone:'coral',
      tag:p.state==='different'?'Divergente':'Revisar',tagTone:'coral',action:()=>review(p.name),actionText:'Conferir'});
  }
  function renderAlerts(){
    const list=$('work-alert-list'),recent=$('work-recent-list');list.replaceChildren();recent.replaceChildren();
    const alerts=unread(),issues=problems(),bank=dailyNotice();
    if(bank)row(list,{title:'Extratos diários',subtitle:bank.message,shape:'pdf',tone:'gold',tag:bank.state==='ready'?'Lote pronto':'Revisar',tagTone:'gold',action:()=>go('pdfs'),actionText:'Ver extratos'});
    for(const p of issues)problemRow(list,p);
    for(const e of alerts.slice(0,50))eventRow(list,e);
    if(!bank&&!issues.length&&!alerts.length)empty(list,'Nenhum alerta pendente.');
    if(bank)row(recent,{title:'Extratos diários',subtitle:bank.message,shape:'pdf',tone:'gold',tag:'Atenção',tagTone:'gold',action:()=>go('pdfs'),actionText:'Ver extratos'});
    for(const p of issues.slice(0,3))problemRow(recent,p);
    for(const e of (activity?.events||[]).slice(0,Math.max(0,5-issues.length)))eventRow(recent,e);
    if(!recent.children.length)empty(recent,'Novos arquivos e alterações aparecerão aqui após a detecção.');
    const count=alerts.length+issues.length+Number(!!bank);
    $('work-bell-count').hidden=!count;$('work-bell-count').textContent=count>99?'99+':String(count);
    $('work-alert-count').textContent=String(count);
    $('work-alert-caption').textContent=alerts.length+' arquivo(s) não lido(s) · '+(issues.length+Number(!!bank))+' revisão(ões)';
    const notice=$('work-notice');notice.replaceChildren();notice.hidden=!count;
    if(count){
      const mark=document.createElement('span');mark.innerHTML=icon('alert');mark.className='work-row-icon gold';
      const text=document.createElement('span');text.className='notice-copy';
      text.textContent=issues.length?issues.length+' PDF(s) de arrecadação precisam de revisão.':bank?'Extratos diários disponíveis para conferência.':alerts.length+' novo(s) alerta(s) de arquivos monitorados.';
      const btn=document.createElement('button');btn.textContent=issues.length?'Conferir':'Ver alertas';btn.onclick=()=>issues.length?review(issues[0].name):toggleAlerts(true);
      notice.append(mark,text,btn);
    }
  }
  function renderTasks(){
    const list=$('work-task-list');list.replaceChildren();
    const open=tasks.filter(t=>!t.done).sort((a,b)=>Number(b.priority==='urgente')-Number(a.priority==='urgente')||(a.due||'9999').localeCompare(b.due||'9999'));
    const waiting=pending();
    $('work-task-count').textContent=String(open.length+waiting.length);
    $('work-task-caption').textContent=open.length+' tarefa(s) · '+waiting.length+' PDF(s) pendente(s)';
    for(const t of open.slice(0,8)){
      row(list,{title:t.title,subtitle:dateLabel(t.due),shape:'task',tone:t.priority==='urgente'?'coral':'gold',tag:t.priority==='urgente'?'Urgente':t.priority==='alta'?'Alta':'Pendente',tagTone:t.priority==='urgente'?'coral':'gold',
        check:{done:false,change:async done=>{try{tasks=await api.saveWorkTask({...t,done});render();}catch(e){alert(e.message);render();}}}});
    }
    for(const p of waiting.slice(0,Math.max(0,8-open.length))){
      row(list,{title:p.name,subtitle:'Arrecadação · Aguardando preenchimento',shape:'pdf',tone:'gold',tag:'Pendente',tagTone:'gold',action:()=>review(p.name),actionText:'Conferir'});
    }
    if(!open.length&&!waiting.length)empty(list,'Nenhuma tarefa pendente registrada.');
  }
  function render(){
    renderAlerts();renderTasks();
    const data=rec(),pdfs=data?.pdfs||[],filled=pdfs.filter(p=>p.state==='filled').length;
    $('work-processed-count').textContent=data?filled+' / '+pdfs.length:'—';
    $('work-meter-bar').style.width=(pdfs.length?100*filled/pdfs.length:0)+'%';
    $('work-processed-caption').textContent=data?monthNames[monthNow()-1]+' · '+(pdfs.length-filled)+' a revisar ou preencher':'Aguardando conferência do mês';
    $('work-scan-status').textContent=!activity?.lastScan?'Aguardando monitoramento':!activity.available?'Pasta financeira indisponível':
      (activity.partial?'Leitura parcial · ':'Atualizado às ')+dateTime(activity.lastScan);
    const modified=$('work-modified-list'),used=$('work-used-list');modified.replaceChildren();used.replaceChildren();
    for(const f of (activity?.todayModified||[]).slice(0,5))fileRow(modified,f);
    if(!modified.children.length)empty(modified,'Nenhuma modificação de hoje nas pastas monitoradas.');
    for(const f of (activity?.usage||[]).slice(0,5)){
      row(used,{title:f.name,subtitle:(f.area||'Atlas')+' · Último acesso '+dateLabel(f.lastOpened),shape:f.kind==='pdf'?'pdf':'book',
        tone:f.kind==='pdf'?'coral':'green',tag:f.count+'×',tagTone:'green',action:()=>openFile(f)});
    }
    if(!used.children.length)empty(used,'Os arquivos que você abrir pelo Atlas aparecerão aqui.');
  }
  function toggleAlerts(force){
    const panel=$('work-alert-panel'),open=force??panel.hidden;
    panel.hidden=!open;$('work-bell').setAttribute('aria-expanded',String(open));
  }
  async function refresh(){
    if(refreshing)return;refreshing=true;
    $('work-refresh').disabled=true;$('work-scan-status').textContent='Verificando pastas…';
    try{activity=await api.refreshActivity();render();}
    catch(e){$('work-scan-status').textContent='Falha ao verificar · '+e.message;}
    finally{refreshing=false;$('work-refresh').disabled=false;}
  }
  function showTask(){const d=$('work-task-dialog');$('work-task-form').reset();$('work-task-priority').value='normal';d.showModal();$('work-task-title').focus();}
  $('work-bell').onclick=()=>toggleAlerts();
  $('work-show-alerts').onclick=()=>toggleAlerts(true);
  $('work-read-all').onclick=async()=>{try{activity=await api.acknowledgeActivity();render();}catch(e){alert(e.message);}};
  document.addEventListener('click',e=>{if(!$('work-bell').parentElement.contains(e.target)&&e.target!==$('work-show-alerts'))toggleAlerts(false);});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')toggleAlerts(false);});
  $('work-refresh').onclick=()=>void refresh();
  $('work-new-task').onclick=$('work-new-task-hero').onclick=showTask;
  $('work-task-cancel').onclick=()=>$('work-task-dialog').close();
  $('work-task-form').onsubmit=async e=>{
    e.preventDefault();
    try{tasks=await api.saveWorkTask({title:$('work-task-title').value,due:$('work-task-due').value,priority:$('work-task-priority').value});$('work-task-dialog').close();render();window.dispatchEvent(new Event('atlas-tasks-changed'));}
    catch(error){alert(error.message);}
  };
  window.workDashboard={reloadTasks:()=>api.getConfig().then(c=>{tasks=c.tasks||[];render();}).catch(()=>{})};
  api.onActivityChanged(data=>{activity=data;render();});
  api.onDailyBankStatus(data=>{daily=data;render();});
  void api.dailyBankStatus().then(data=>{if(!daily)daily=data;render();}).catch(()=>{});
  void api.workActivity().then(data=>{if(data)activity=data;render();}).catch(()=>{});
  void window.workDashboard.reloadTasks();
  render();
})();
