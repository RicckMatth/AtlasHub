import * as pdfjs from './pdf.mjs';

pdfjs.GlobalWorkerOptions.workerSrc=new URL('./pdf.worker.mjs',location.href).href;
const $=id=>document.getElementById(id);
const sides=[...document.querySelectorAll('.document')];
let pdf=null,pairs=[],index=0,pendingIndex=0,pages=[1,1],tasks=[null,null],textLayers=[null,null],revision=0,resizeTimer,initialized=false,lastWidth=0;
const notify=(type,detail={})=>parent.postMessage({type,...detail},'*');
function updateControls(){
  $('pair').value=String(index);$('previous').disabled=index===0;$('next').disabled=index>=pairs.length-1;
  $('position').textContent=`Par ${index+1} de ${pairs.length}`;
  sides.forEach((side,i)=>{const doc=pairs[index].documents[i];side.querySelector('.filename').textContent=doc.name;
    side.querySelector('.page-label').textContent=`Página ${pages[i]} de ${doc.pageCount}`;
    side.querySelector('.prev-page').disabled=pages[i]<=1;side.querySelector('.next-page').disabled=pages[i]>=doc.pageCount;});
}
async function render(){
  if(!pdf||!pairs.length)return;
  const current=++revision;tasks.forEach(task=>{if(task)task.cancel()});textLayers.forEach(layer=>{if(layer)layer.cancel()});updateControls();
  try{
    await Promise.all(sides.map(async(side,i)=>{
      const doc=pairs[index].documents[i],page=await pdf.getPage(doc.startPage+pages[i]-1);
      if(current!==revision)return;
      const area=side.querySelector('.paper-area'),canvas=side.querySelector('canvas'),surface=side.querySelector('.page-surface'),text=side.querySelector('.textLayer');
      const original=page.getViewport({scale:1}),width=Math.max(100,area.clientWidth-24);
      const viewport=page.getViewport({scale:width/original.width});
      const ratio=Math.min(window.devicePixelRatio||1,2);canvas.width=Math.floor(viewport.width*ratio);canvas.height=Math.floor(viewport.height*ratio);
      surface.style.width=`${viewport.width}px`;surface.style.height=`${viewport.height}px`;surface.style.setProperty('--scale-factor',viewport.scale);text.replaceChildren();
      const task=page.render({canvasContext:canvas.getContext('2d'),viewport,transform:ratio===1?null:[ratio,0,0,ratio,0,0]});tasks[i]=task;
      const content=await page.getTextContent();if(current!==revision)return;
      const layer=new pdfjs.TextLayer({textContentSource:content,container:text,viewport});textLayers[i]=layer;
      await Promise.all([task.promise,layer.render()]);
    }));
    if(current===revision){$('message').textContent='';notify('atlas-preview-rendered');}
  }catch(error){if(error?.name==='RenderingCancelledException'||current!==revision)return;$('message').textContent='Não foi possível exibir a prévia.';notify('atlas-preview-error');}
}
function selectPair(value){
  if(!pairs.length||!Number.isInteger(value))return;
  const next=Math.max(0,Math.min(pairs.length-1,value));
  if(initialized&&next===index)return;
  initialized=true;index=next;pages=[1,1];
  sides.forEach(side=>{side.querySelector('.paper-area').scrollTop=0;});
  render();
}
$('pair').onchange=event=>selectPair(Number(event.target.value));
$('previous').onclick=()=>selectPair(index-1);$('next').onclick=()=>selectPair(index+1);
document.addEventListener('selectionchange',()=>{$('copy-text').disabled=!window.getSelection()?.toString().trim()});
$('copy-text').addEventListener('mousedown',event=>event.preventDefault());
$('copy-text').onclick=async()=>{
  const text=window.getSelection()?.toString();if(!text)return;
  try{await navigator.clipboard.writeText(text);}catch{document.execCommand('copy');}
};
sides.forEach((side,i)=>{side.querySelector('.prev-page').onclick=()=>{if(pages[i]>1){pages[i]--;side.querySelector('.paper-area').scrollTop=0;render()}};side.querySelector('.next-page').onclick=()=>{if(pages[i]<pairs[index].documents[i].pageCount){pages[i]++;side.querySelector('.paper-area').scrollTop=0;render()}};});
window.addEventListener('message',async event=>{
  if(event.source!==parent)return;
  if(event.data?.type==='atlas-preview-select'){pendingIndex=event.data.index;if(pdf&&pairs.length)selectPair(pendingIndex);return;}
  if(event.data?.type!=='atlas-preview-init')return;
  try{
    pairs=event.data.pairs;if(!Array.isArray(pairs)||!pairs.length)throw new Error('Sem pares');
    const loading=pdfjs.getDocument({data:new Uint8Array(event.data.bytes),isEvalSupported:false,standardFontDataUrl:new URL('./standard_fonts/',location.href).href,cMapUrl:new URL('./cmaps/',location.href).href,cMapPacked:true});
    pdf=await loading.promise;
    $('pair').replaceChildren(...pairs.map((pair,i)=>{const option=document.createElement('option');option.value=String(i);option.textContent=`Conta ${pair.accountKey}`;return option;}));
    selectPair(pendingIndex);
  }catch{$('message').textContent='Não foi possível carregar o PDF unificado.';notify('atlas-preview-error');}
});
new ResizeObserver(()=>{
  const width=sides[0].querySelector('.paper-area').clientWidth;
  if(!width||width===lastWidth)return;
  lastWidth=width;clearTimeout(resizeTimer);
  resizeTimer=setTimeout(()=>{if(pdf&&pairs.length)render()},180);
}).observe(sides[0].querySelector('.paper-area'));
notify('atlas-preview-ready');
