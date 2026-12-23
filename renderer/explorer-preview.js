import * as pdfjs from './pdf.mjs';
pdfjs.GlobalWorkerOptions.workerSrc=new URL('./pdf.worker.mjs',location.href).href;
const $=id=>document.getElementById(id);
let doc=null,page=1,revision=0,loading=null,rendering=null,resizeTimer;
async function draw(){
  if(!doc)return;
  const version=++revision;
  if(rendering){rendering.cancel();rendering=null;}
  try{
    const pdfPage=await doc.getPage(page);if(version!==revision)return;
    const base=pdfPage.getViewport({scale:1}),width=Math.max(100,document.documentElement.clientWidth-20);
    const viewport=pdfPage.getViewport({scale:Math.min(2,width/base.width)*Math.min(2,window.devicePixelRatio||1)});
    const canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    const task=pdfPage.render({canvasContext:canvas.getContext('2d'),viewport});rendering=task;
    await task.promise;if(version!==revision)return;
    $('surface').replaceChildren(canvas);$('page').textContent=page+' / '+doc.numPages;
    $('prev').disabled=page<=1;$('next').disabled=page>=doc.numPages;
  }catch(e){if(e.name!=='RenderingCancelledException'&&version===revision)$('surface').textContent='Não foi possível renderizar esta página.';}
}
window.addEventListener('message',async e=>{
  if(e.source!==parent||e.data?.type!=='explorer-pdf')return;
  ++revision;if(loading)try{await loading.destroy();}catch{}
  doc=null;page=1;$('surface').textContent='Carregando prévia…';
  try{loading=pdfjs.getDocument({data:new Uint8Array(e.data.bytes),isEvalSupported:false,
    standardFontDataUrl:new URL('./standard_fonts/',location.href).href,cMapUrl:new URL('./cmaps/',location.href).href,cMapPacked:true});
    doc=await loading.promise;await draw();
  }catch{$('surface').textContent='Prévia indisponível. Abra o PDF no aplicativo padrão.';}
});
$('prev').onclick=()=>{if(page>1){page--;void draw();}};
$('next').onclick=()=>{if(doc&&page<doc.numPages){page++;void draw();}};
window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>void draw(),120);});
parent.postMessage({type:'explorer-pdf-ready'},'*');
