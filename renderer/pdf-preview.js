import * as pdfjs from './pdf.mjs';

pdfjs.GlobalWorkerOptions.workerSrc=new URL('./pdf.worker.mjs',location.href).href;
const $=id=>document.getElementById(id);
const sides=[...document.querySelectorAll('.document')];
let pdf=null,pairs=[],index=0,pendingIndex=0,pages=[1,1],tasks=[null,null],textLayers=[null,null],revision=0,resizeTimer,initialized=false,lastSize='',guide=null,focusEnabled=true;
const notify=(type,detail={})=>parent.postMessage({type,...detail},'*');
function updateControls(){
  $('pair').value=String(index);$('previous').disabled=index===0;$('next').disabled=index>=pairs.length-1;
  $('position').textContent=`Par ${index+1} de ${pairs.length}`;
  sides.forEach((side,i)=>{const doc=pairs[index].documents[i];side.querySelector('.filename').textContent=doc.name;
    side.querySelector('.page-label').textContent=`Página ${pages[i]} de ${doc.pageCount}`;
    side.querySelector('.prev-page').disabled=pages[i]<=1;side.querySelector('.next-page').disabled=pages[i]>=doc.pageCount;});
}
function clearHighlight(){
  sides.forEach(side=>side.querySelectorAll('.pdf-value-highlight').forEach(node=>node.remove()));
}
function highlightGross(scroll=false){
  clearHighlight();
  if(!guide?.highlight||guide.index!==index||!guide.gross||pages[1]!==guide.gross.pageOffset+1)return;
  const side=sides[1],surface=side.querySelector('.page-surface'),layer=side.querySelector('.textLayer');
  const spans=[...layer.querySelectorAll('span')].filter(el=>el.firstChild?.nodeType===Node.TEXT_NODE&&el.textContent.trim());
  const items=spans.map(el=>({el,rect:el.getBoundingClientRect(),text:el.textContent}));
  // PDF text can be split across several spans. Match the label and amount on the same line.
  for(const anchor of items){
    if(!/rendimento|bruto/i.test(anchor.text))continue;
    const row=items.filter(item=>Math.abs(item.rect.top-anchor.rect.top)<Math.max(3,anchor.rect.height*.55))
      .sort((a,b)=>a.rect.left-b.rect.left);
    if(!/rendimento\s*bruto/i.test(row.map(item=>item.text.trim()).join(' ')))continue;
    const candidate=row.find(item=>item.text.includes(guide.gross.raw)&&item.rect.left>=anchor.rect.left-2);
    if(!candidate)continue;
    const start=candidate.text.indexOf(guide.gross.raw),range=document.createRange();
    range.setStart(candidate.el.firstChild,start);range.setEnd(candidate.el.firstChild,start+guide.gross.raw.length);
    const rect=range.getBoundingClientRect(),base=surface.getBoundingClientRect();
    if(!rect.width||!rect.height)continue;
    const mark=document.createElement('div');mark.className='pdf-value-highlight';mark.setAttribute('aria-hidden','true');
    Object.assign(mark.style,{left:(rect.left-base.left-2)+'px',top:(rect.top-base.top-2)+'px',
      width:(rect.width+4)+'px',height:(rect.height+4)+'px'});surface.append(mark);
    if(scroll){
      const area=side.querySelector('.paper-area'),areaRect=area.getBoundingClientRect();
      area.scrollTo({top:area.scrollTop+rect.top-areaRect.top-area.clientHeight/2+rect.height/2,behavior:'auto'});
    }
    return;
  }
}
function applyFocus(){
  const docs=document.querySelector('.documents');
  docs.classList.toggle('focus-investment',focusEnabled&&guide?.focus==='investment');
  docs.classList.toggle('focus-current',focusEnabled&&guide?.focus==='current');
  sides.forEach((side,i)=>side.classList.toggle('focused',focusEnabled&&guide?.focus===(i===0?'current':'investment')));
}
function applyGuide(next){
  const previous=guide;guide=next;applyFocus();
  const hint=$('guide-status');
  hint.hidden=!(guide?.target&&!guide.gross);
  hint.textContent=hint.hidden?'':'Rendimento bruto não identificado de forma única neste extrato. Confira o PDF antes de copiar.';
  if(!guide||guide.index!==index){clearHighlight();return;}
  const changed=JSON.stringify(previous?.gross)!==JSON.stringify(guide.gross)||previous?.highlight!==guide.highlight||previous?.index!==guide.index;
  if(guide.highlight&&guide.gross){
    const page=guide.gross.pageOffset+1;
    if(page>=1&&page<=pairs[index].documents[1].pageCount&&pages[1]!==page){pages[1]=page;render();return;}
    highlightGross(changed);
  }else clearHighlight();
}
$('focus-mode').onchange=event=>{focusEnabled=event.target.checked;applyFocus();};
async function render(){
  if(!pdf||!pairs.length)return;
  const current=++revision;tasks.forEach(task=>{if(task)task.cancel()});textLayers.forEach(layer=>{if(layer)layer.cancel()});updateControls();
  try{
    await Promise.all(sides.map(async(side,i)=>{
      const doc=pairs[index].documents[i],page=await pdf.getPage(doc.startPage+pages[i]-1);
      if(current!==revision)return;
      const area=side.querySelector('.paper-area'),canvas=side.querySelector('canvas'),surface=side.querySelector('.page-surface'),text=side.querySelector('.textLayer');
      const original=page.getViewport({scale:1});
      const width=Math.max(100,area.clientWidth-24),height=Math.max(100,area.clientHeight-24);
      const viewport=page.getViewport({scale:Math.min(width/original.width,height/original.height)});
      const ratio=Math.min(window.devicePixelRatio||1,2);canvas.width=Math.floor(viewport.width*ratio);canvas.height=Math.floor(viewport.height*ratio);
      surface.style.width=`${viewport.width}px`;surface.style.height=`${viewport.height}px`;surface.style.setProperty('--scale-factor',viewport.scale);text.replaceChildren();
      surface.style.marginTop=`${Math.max(0,(height-viewport.height)/2)}px`;
      const task=page.render({canvasContext:canvas.getContext('2d'),viewport,transform:ratio===1?null:[ratio,0,0,ratio,0,0]});tasks[i]=task;
      const content=await page.getTextContent();if(current!==revision)return;
      const layer=new pdfjs.TextLayer({textContentSource:content,container:text,viewport});textLayers[i]=layer;
      await Promise.all([task.promise,layer.render()]);
    }));
    if(current===revision){$('message').textContent='';highlightGross(Boolean(guide?.highlight&&guide.index===index));notify('atlas-preview-rendered');}
  }catch(error){if(error?.name==='RenderingCancelledException'||current!==revision)return;$('message').textContent='Não foi possível exibir a prévia.';notify('atlas-preview-error');}
}
function selectPair(value){
  if(!pairs.length||!Number.isInteger(value))return;
  const next=Math.max(0,Math.min(pairs.length-1,value));
  if(initialized&&next===index)return;
  initialized=true;index=next;pages=[1,1];
  if(guide?.index!==index){guide=null;applyFocus();}else if(guide?.highlight&&guide.gross)pages[1]=guide.gross.pageOffset+1;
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
  if(event.data?.type==='atlas-preview-guide'){applyGuide(event.data.guide);return;}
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
const previewObserver=new ResizeObserver(()=>{
  const areas=sides.map(side=>side.querySelector('.paper-area'));
  if(areas.some(area=>!area.clientWidth||!area.clientHeight))return;
  const size=areas.map(area=>`${area.clientWidth}x${area.clientHeight}`).join('|');
  if(size===lastSize)return;
  lastSize=size;clearTimeout(resizeTimer);
  resizeTimer=setTimeout(()=>{if(pdf&&pairs.length)render()},180);
});
sides.forEach(side=>previewObserver.observe(side.querySelector('.paper-area')));
notify('atlas-preview-ready');
