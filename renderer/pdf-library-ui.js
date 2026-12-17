import * as pdfjs from './pdf.mjs';
pdfjs.GlobalWorkerOptions.workerSrc=new URL('./pdf.worker.mjs',location.href).href;
const files=document.getElementById('files'),status=document.getElementById('status'),search=document.getElementById('search');
let items=[],mode='cards',generation=0,available=true,observer,queue=[],running=0;
const ask=(type,name)=>new Promise(resolve=>{
  const id=crypto.randomUUID();
  function reply(event){if(event.source!==parent||event.data?.type!=='atlas-library-response'||event.data.id!==id)return;
    window.removeEventListener('message',reply);resolve(event.data);}
  window.addEventListener('message',reply);parent.postMessage({type,id,name},'*');
});
async function thumbnail(card,box,name,version){
  let doc,task;
  try{
    const result=await ask('atlas-library-read',name);
    if(result.error)throw new Error(result.error);
    if(version!==generation)return;
    task=pdfjs.getDocument({data:new Uint8Array(result.bytes),standardFontDataUrl:new URL('./standard_fonts/',location.href).href,cMapUrl:new URL('./cmaps/',location.href).href,cMapPacked:true});
    doc=await task.promise;
    const page=await doc.getPage(1),base=page.getViewport({scale:1});
    if(version!==generation)return;
    const viewport=page.getViewport({scale:Math.min(280/base.width,340/base.height)});
    const canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
    if(version===generation)box.replaceChildren(canvas);
  }catch{if(version===generation)box.textContent='Prévia indisponível';}
  finally{if(task)try{await task.destroy()}catch{}}
}
function pump(){
  while(running<3&&queue.length){const job=queue.shift();running++;thumbnail(...job).finally(()=>{running--;pump()});}
}
function render(){
  generation++;queue=[];observer?.disconnect();files.replaceChildren();files.className=mode;
  const query=search.value.trim().toLocaleLowerCase('pt-BR');
  const visible=items.filter(x=>x.name.toLocaleLowerCase('pt-BR').includes(query));
  status.textContent=!available?'Pasta de extratos indisponível. Verifique a unidade de rede.':visible.length+' PDF(s)'+(query?' encontrado(s)':' na pasta');
  if(!visible.length){const empty=document.createElement('p');empty.className='empty';empty.textContent=available?'Nenhum PDF encontrado.':'Não foi possível acessar a pasta de extratos.';files.append(empty);return;}
  const version=generation;
  observer=new IntersectionObserver(entries=>{for(const e of entries)if(e.isIntersecting){observer.unobserve(e.target);const job=e.target._job;if(job)queue.push(job);}pump();},{rootMargin:'150px'});
  for(const item of visible){
    const card=document.createElement('button');card.className='file';
    const box=document.createElement('div');box.className='thumbnail';box.textContent='Carregando prévia…';
    const info=document.createElement('div');info.className='file-info';
    const name=document.createElement('b');name.textContent=item.name;
    const meta=document.createElement('small');meta.textContent=(item.date?item.date+' · ':'')+'Abrir consulta →';
    info.append(name,meta);card.append(box,info);files.append(card);
    card.onclick=async()=>{card.disabled=true;status.textContent='Vinculando '+item.name+'…';try{const r=await ask('atlas-library-open',item.name);status.textContent=r.error||'Consulta aberta.';}finally{card.disabled=false;}};
    box._job=[card,box,item.name,version];observer.observe(box);
  }
}
function setMode(next){mode=next;document.getElementById('cards').setAttribute('aria-pressed',String(next==='cards'));document.getElementById('list').setAttribute('aria-pressed',String(next==='list'));render();}
document.getElementById('cards').onclick=()=>setMode('cards');document.getElementById('list').onclick=()=>setMode('list');search.oninput=render;
async function refresh(){
  status.textContent='Consultando a pasta…';
  const r=await ask('atlas-library-list');
  if(r.error){status.textContent=r.error;return;}
  items=r.list.files;available=r.list.available;document.getElementById('folder').textContent=r.list.folder;render();
}
document.getElementById('refresh').onclick=refresh;refresh();
