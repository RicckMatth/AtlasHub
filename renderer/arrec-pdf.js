import * as pdfjs from './pdf.mjs';
pdfjs.GlobalWorkerOptions.workerSrc=new URL('./pdf.worker.mjs',location.href).href;
const $=id=>document.getElementById(id), view=$('view'),canvas=$('canvas');
let doc=null,page=1,loadId=0,renderId=0,task=null,loading=null,timer;
function controls(){
  $('page').textContent=doc?'Página '+page+' de '+doc.numPages:'PDF';
  $('prev').disabled=!doc||page<=1;$('next').disabled=!doc||page>=doc.numPages;
}
async function render(){
  if(!doc)return;
  const id=++renderId, current=doc;
  if(task){task.cancel();task=null;}
  try{
    const p=await current.getPage(page);if(id!==renderId)return;
    const base=p.getViewport({scale:1}),scale=Math.max(.1,(view.clientWidth-20)/base.width);
    const viewport=p.getViewport({scale}),ratio=Math.min(devicePixelRatio||1,2);
    // Render to a separate canvas so canceled renders cannot affect the visible page.
    const buffer=document.createElement('canvas');buffer.width=Math.ceil(viewport.width*ratio);buffer.height=Math.ceil(viewport.height*ratio);
    task=p.render({canvasContext:buffer.getContext('2d'),viewport,transform:ratio===1?null:[ratio,0,0,ratio,0,0]});
    await task.promise;if(id!==renderId)return;
    canvas.width=buffer.width;canvas.height=buffer.height;canvas.style.width=viewport.width+'px';canvas.style.height=viewport.height+'px';
    canvas.getContext('2d').drawImage(buffer,0,0);canvas.hidden=false;$('status').hidden=true;
  }catch(e){if(id===renderId&&e.name!=='RenderingCancelledException'){$('status').textContent='Não foi possível exibir o PDF.';$('status').hidden=false;}}
}
async function clear(){
  ++loadId;++renderId;if(task){task.cancel();task=null;}
  const old=loading;loading=null;doc=null;page=1;canvas.hidden=true;$('status').hidden=false;$('status').textContent='Selecione um resumo.';controls();
  if(old)try{await old.destroy();}catch{}
}
window.addEventListener('message',async e=>{
  if(e.source!==parent||!e.data)return;
  if(e.data.type==='arrec-pdf-clear'){await clear();return;}
  if(e.data.type==='arrec-pdf-ping'){parent.postMessage({type:'arrec-pdf-ready'},'*');return;}
  if(e.data.type!=='arrec-pdf-data')return;
  await clear();const id=loadId;
  $('status').textContent='Carregando PDF…';
  try{
    loading=pdfjs.getDocument({data:new Uint8Array(e.data.bytes),isEvalSupported:false,standardFontDataUrl:new URL('./standard_fonts/',location.href).href});
    const result=await loading.promise;if(id!==loadId){await result.destroy();return;}
    doc=result;controls();view.scrollTop=0;await render();
  }catch{if(id===loadId)$('status').textContent='Não foi possível abrir o PDF.';}
});
$('prev').onclick=()=>{if(doc&&page>1){page--;controls();view.scrollTop=0;render();}};
$('next').onclick=()=>{if(doc&&page<doc.numPages){page++;controls();view.scrollTop=0;render();}};
new ResizeObserver(()=>{clearTimeout(timer);timer=setTimeout(render,120);}).observe(view);
parent.postMessage({type:'arrec-pdf-ready'},'*');
