import * as pdfjs from './pdf.mjs';
pdfjs.GlobalWorkerOptions.workerSrc=new URL('./pdf.worker.mjs',location.href).href;
const $=id=>document.getElementById(id),files=$('files'),status=$('status');
const compact=new URLSearchParams(location.search).get('context')==='automation';
const production=new URLSearchParams(location.search).get('context')==='production';
if(compact)document.body.classList.add('compact');
if(production)document.body.classList.add('production');
let items=[],revision=0,available=false,mode='cards',generation=0,observer=null,queue=[],running=0,details={},selected='',disabled=false,signature='',filter='all';
const thumbnails=new Map(),requests=new Map();
function ask(type,name,rev){
  const id=crypto.randomUUID();
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{requests.delete(id);reject(new Error('Tempo de leitura excedido.'));},45000);
    requests.set(id,{resolve,reject,timer});
    parent.postMessage({type,name,revision:rev,id},'*');
  });
}
window.addEventListener('message',event=>{
  if(event.source!==parent||!event.data)return;
  const data=event.data;
  if(data.type==='arrec-cards-response'){
    const request=requests.get(data.id);if(!request)return;
    requests.delete(data.id);clearTimeout(request.timer);
    if(data.error)request.reject(new Error(data.error));else request.resolve(data);
  }else if(data.type==='arrec-cards-ping')parent.postMessage({type:'arrec-cards-ready'},'*');
  else if(data.type==='arrec-cards-list'){
    if(revision!==data.revision){thumbnails.clear();revision=data.revision;}
    items=Array.isArray(data.files)?data.files:[];available=!!data.available;
    details=data.details||{};selected=data.selected||'';disabled=!!data.disabled;
    const next=JSON.stringify([revision,items,available,details]);
    if(next!==signature){signature=next;render();}
    updateSelection();
  }
});
async function thumbnail(box,name,rev,version){
  let task;
  try{
    let image=thumbnails.get(name);
    if(!image){
      const result=await ask('arrec-cards-read',name,rev);
      if(rev!==revision)return;
      task=pdfjs.getDocument({data:new Uint8Array(result.bytes),isEvalSupported:false,
        standardFontDataUrl:new URL('./standard_fonts/',location.href).href,
        cMapUrl:new URL('./cmaps/',location.href).href,cMapPacked:true});
      const doc=await task.promise,page=await doc.getPage(1),base=page.getViewport({scale:1});
      const viewport=page.getViewport({scale:Math.min(300/base.width,360/base.height)});
      image=document.createElement('canvas');image.width=Math.ceil(viewport.width);image.height=Math.ceil(viewport.height);
      await page.render({canvasContext:image.getContext('2d'),viewport}).promise;
      if(rev!==revision)return;
      thumbnails.set(name,image);
    }
    if(version===generation){
      // Keep the cached canvas available when switching between cards and list.
      const copy=document.createElement('canvas');copy.width=image.width;copy.height=image.height;
      copy.getContext('2d').drawImage(image,0,0);box.replaceChildren(copy);
    }
  }catch{if(version===generation)box.textContent='Prévia indisponível';}
  finally{if(task)try{await task.destroy();}catch{}}
}
function pump(){
  while(running<3&&queue.length){
    const job=queue.shift();running++;
    thumbnail(...job).finally(()=>{running--;pump();});
  }
}
const cardStates={
  filled:{label:'Preenchido',icon:'✓'},
  pending:{label:'Pendente',icon:'!'},
  different:{label:'Divergente',icon:'≠'},
  review:{label:'Revisar',icon:'!'},
  'no-book':{label:'Sem planilha',icon:'–'}
};
function metadata(name){
  const value=details[name];
  return value&&typeof value==='object'?value:{state:'no-book',description:typeof value==='string'?value:''};
}
function matchesFilter(name){
  const state=metadata(name).state;
  return filter==='all'||state===filter||(filter==='attention'&&['different','review','no-book'].includes(state));
}
function makeBadge(state){
  const info=cardStates[state]||cardStates['no-book'];
  const badge=document.createElement('span');badge.className='card-badge '+(cardStates[state]?state:'no-book');
  const icon=document.createElement('span');icon.className='badge-icon';icon.textContent=info.icon;icon.setAttribute('aria-hidden','true');
  badge.append(icon,document.createTextNode(production&&state==='filled'?'Conferido':info.label));return badge;
}
function render(){
  const version=++generation,rev=revision;queue=[];observer?.disconnect();
  files.replaceChildren();files.className=mode;
  const query=$('search').value.trim().toLocaleLowerCase('pt-BR');
  const visible=items.filter(name=>name.toLocaleLowerCase('pt-BR').includes(query)&&matchesFilter(name));
  for(const button of document.querySelectorAll('[data-filter]')){
    const key=button.dataset.filter;
    const count=items.filter(n=>key==='all'||metadata(n).state===key||(key==='attention'&&['different','review','no-book'].includes(metadata(n).state))).length;
    const label={all:'Todos',pending:'Pendentes',filled:'Preenchidos',attention:'Atenção'}[key];
    button.textContent=label+' '+count;button.setAttribute('aria-pressed',String(key===filter));
  }
  status.textContent=!available?'Pasta indisponível ou ainda não consultada.':visible.length+' PDF(s)'+(query?' encontrado(s)':' na pasta');
  if(!visible.length){
    const empty=document.createElement('p');empty.className='empty';
    empty.textContent=!available?'Verifique a pasta de produção.':query||filter!=='all'?'Nenhum PDF corresponde ao filtro.':'Nenhum PDF encontrado neste mês.';
    files.append(empty);return;
  }
  observer=new IntersectionObserver(entries=>{
    for(const e of entries)if(e.isIntersecting){observer.unobserve(e.target);queue.push(e.target._job);}
    pump();
  },{rootMargin:'150px'});
  for(const name of visible){
    const card=document.createElement('button');card.className='file';
    const meta=metadata(name),wrap=document.createElement('div');wrap.className='thumb-wrap';
    const box=document.createElement('div');box.className='thumbnail';box.textContent='Carregando prévia…';
    wrap.append(box);
    if(compact||production||details[name])wrap.append(makeBadge(meta.state));
    if(production){const action=document.createElement('span');action.className='card-action';action.textContent='Abrir e comparar →';wrap.append(action);}
    const info=document.createElement('div');info.className='file-info';
    const title=document.createElement('b'),sub=document.createElement('small');
    title.textContent=name;sub.textContent=meta.date?'Crédito em '+meta.date:(meta.description||'Abrir e comparar →');
    if(meta.description)card.title=meta.description;
    info.append(title,sub);
    card.dataset.name=name;
    card.append(wrap,info);files.append(card);
    card.onclick=async()=>{
      card.disabled=true;
      try{await ask('arrec-cards-open',name,rev);}
      catch(e){status.textContent=e.message;}
      finally{card.disabled=disabled;}
    };
    box._job=[box,name,rev,version];observer.observe(box);
  }
  updateSelection();
}
function updateSelection(){
  for(const card of files.querySelectorAll('button.file')){
    card.setAttribute('aria-pressed',String(card.dataset.name===selected));
    card.disabled=disabled;
  }
}
function setMode(next){
  mode=next;$('cards').setAttribute('aria-pressed',String(next==='cards'));
  $('list').setAttribute('aria-pressed',String(next==='list'));render();
}
for(const button of document.querySelectorAll('[data-filter]'))button.onclick=()=>{filter=button.dataset.filter;render();};
$('cards').onclick=()=>setMode('cards');$('list').onclick=()=>setMode('list');$('search').oninput=render;
parent.postMessage({type:'arrec-cards-ready'},'*');
