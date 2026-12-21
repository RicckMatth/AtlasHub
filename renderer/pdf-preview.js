import * as pdfjs from './pdf.mjs';

pdfjs.GlobalWorkerOptions.workerSrc=new URL('./pdf.worker.mjs',location.href).href;
const $=id=>document.getElementById(id);
const sides=[...document.querySelectorAll('.document')];
const mergeReview=new URLSearchParams(location.search).get('mode')==='merge';
document.body.classList.toggle('merge-review',mergeReview);
let generic=false;
let controlsPinned=false,copyTimer,pendingCopy=null,drawnIndex=-1,drawnPages=[],lastDrawnFocus=null,manualFocus=null;
let pdf=null,pairs=[],index=0,pendingIndex=0,pages=[1,1],tasks=[null,null],textLayers=[null,null],revision=0,resizeTimer,initialized=false,lastSize='',guide=null,focusEnabled=true;
const notify=(type,detail={})=>parent.postMessage({type,...detail},'*');
function updateControls(){
  document.body.classList.toggle('current-only',!generic&&pairs[index].documents.length===1);
  $('pair').value=String(index);$('previous').disabled=index===0;$('next').disabled=index>=pairs.length-1;
  $('position').textContent=`Par ${index+1} de ${pairs.length}`;
  sides.forEach((side,i)=>{const doc=pairs[index].documents[i];if(!doc)return;side.querySelector('.filename').textContent=doc.name;
    side.querySelector('.page-label').textContent=`Página ${pages[i]} de ${doc.pageCount}`;
    side.querySelector('.prev-page').disabled=pages[i]<=1;side.querySelector('.next-page').disabled=pages[i]>=doc.pageCount;});
}
function clearHighlight(){
  sides.forEach(side=>side.querySelectorAll('.pdf-value-highlight,.balance-mark,.balance-value,.copy-bubble').forEach(node=>node.remove()));
}
function headerFraction(content,viewport){
  const labels=content.items.filter(item=>/^\s*conta(?:\s+corrente)?\s*:?\s*$/i.test(item.str||''));
  const positions=labels.map(item=>viewport.convertToViewportPoint(item.transform[4],item.transform[5])[1])
    .filter(y=>y>0&&y<viewport.height*.4);
  if(!positions.length)return .30;
  return Math.min(.40,Math.max(.18,(Math.max(...positions)+viewport.height*.035)/viewport.height));
}
function valueRect(side,kind,raw){
  const layer=side.querySelector('.textLayer');
  const items=[...layer.querySelectorAll('span')].filter(el=>el.firstChild?.nodeType===Node.TEXT_NODE&&el.textContent.trim())
    .map(el=>({el,rect:el.getBoundingClientRect(),text:el.textContent}));
  const pattern=kind==='gross'?/rendimento\s*bruto/i:kind==='saldo-atual'?/saldo\s+atual/i:/dispon[ií]vel\s*p\s*\/\s*resg/i;
  const matches=[];
  for(const anchor of items.filter(item=>/saldo|atual|dispon|resg/i.test(item.text))){
    const row=items.filter(item=>Math.abs(item.rect.top-anchor.rect.top)<Math.max(3,anchor.rect.height*.55)).sort((a,b)=>a.rect.left-b.rect.left);
    if(!pattern.test(row.map(item=>item.text.trim()).join(' ')))continue;
    const candidate=row.find(item=>item.text.includes(raw));if(!candidate)continue;
    const start=candidate.text.indexOf(raw),range=document.createRange();
    range.setStart(candidate.el.firstChild,start);range.setEnd(candidate.el.firstChild,start+raw.length);
    const rect=range.getBoundingClientRect();
    if(rect.width&&rect.height&&!matches.some(r=>Math.abs(r.top-rect.top)<2&&Math.abs(r.left-rect.left)<2))matches.push(rect);
  }
  return matches.length===1?matches[0]:null;
}
function markBalances(){
  if(mergeReview||!guide?.balance||guide.index!==index)return;
  const side=sides[1],surface=side.querySelector('.page-surface'),base=surface.getBoundingClientRect();
  for(const balance of guide.balances||[]){
    if(pages[1]!==balance.pageOffset+1)continue;
    const rect=valueRect(side,balance.kind,balance.raw);if(!rect)continue;
    if(typeof balance.matches!=='boolean')continue;
    const equal=balance.matches;
    const area=document.createElement('div');area.className='balance-value '+(equal?'balance-match':'balance-different');
    Object.assign(area.style,{left:(rect.left-base.left-2)+'px',top:(rect.top-base.top-2)+'px',width:(rect.width+4)+'px',height:(rect.height+4)+'px'});surface.append(area);
    const mark=document.createElement('span');mark.className='balance-mark '+(equal?'balance-ok':'balance-warning');
    mark.textContent=equal?'✓':'!';mark.title=`${equal?'Saldo dentro da tolerância de R$ 0,10':'Saldo fora da tolerância de R$ 0,10'} em relação a ${guide.balance.address||'saldo da planilha'}`;
    mark.setAttribute('aria-label',mark.title);
    Object.assign(mark.style,{left:Math.min(base.width-22,rect.right-base.left+5)+'px',top:Math.max(0,rect.top-base.top-3)+'px'});
    surface.append(mark);
  }
}
function copiedFeedback(result){
  if(!result||result.index!==index||!guide?.highlight)return;
  const surface=sides[1].querySelector('.page-surface'),mark=surface.querySelector('.pdf-value-highlight');if(!mark||drawnIndex!==index||drawnPages[1]!==pages[1]){pendingCopy=result;return;}
  pendingCopy=null;
  surface.querySelectorAll('.copy-bubble').forEach(n=>n.remove());
  const bubble=document.createElement('span');bubble.className='copy-bubble'+(result.error?' copy-error':'');
  bubble.setAttribute('role','status');bubble.textContent=result.label;
  surface.append(bubble);
  const left=parseFloat(mark.style.left),top=parseFloat(mark.style.top),width=parseFloat(mark.style.width);
  bubble.style.left=Math.max(0,Math.min(surface.clientWidth-bubble.offsetWidth,left+width+8))+'px';
  bubble.style.top=Math.max(0,Math.min(surface.clientHeight-bubble.offsetHeight,top-4))+'px';
  clearTimeout(copyTimer);copyTimer=setTimeout(()=>bubble.remove(),3500);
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
function effectiveFocus(){
  if(!focusEnabled||manualFocus==='both')return null;
  const focus=manualFocus||guide?.focus||null;
  return focus==='investment'&&pairs[index]?.documents.length===1?'current':focus;
}
function applyFocus(){
  const docs=document.querySelector('.documents');
  const focus=effectiveFocus();
  notify('atlas-preview-focus',{focus});
  docs.classList.toggle('focus-investment',focus==='investment');
  docs.classList.toggle('focus-current',focus==='current');
  sides.forEach((side,i)=>side.classList.toggle('focused',focus===(i===0?'current':'investment')));
  const compact=!mergeReview&&Boolean(focus)&&!controlsPinned;
  document.body.classList.toggle('compact',compact);
  $('show-controls').setAttribute('aria-expanded',String(!compact));
  $('compact-position').textContent=$('position').textContent||'Extratos da conta';
}
function annotate(scroll=false){highlightGross(scroll);markBalances();}
function applyGuide(next){
  const previous=guide;guide=next;
  if(previous?.index!==guide?.index||JSON.stringify(previous?.focusContext)!==JSON.stringify(guide?.focusContext)||previous?.focus!==guide?.focus)manualFocus=null;
  applyFocus();
  const hint=$('guide-status');
  hint.hidden=!(guide?.target&&!guide.gross);
  hint.textContent=hint.hidden?'':'Rendimento bruto não identificado de forma única neste extrato. Confira o PDF antes de copiar.';
  if(!guide||guide.index!==index){clearHighlight();return;}
  if(previous&&previous.index===guide.index&&previous.highlight===guide.highlight&&
    JSON.stringify([previous.gross,previous.balance,previous.balances])===JSON.stringify([guide.gross,guide.balance,guide.balances]))return;
  const changed=JSON.stringify(previous?.gross)!==JSON.stringify(guide.gross)||previous?.highlight!==guide.highlight||previous?.index!==guide.index;
  if(guide.highlight&&guide.gross){
    const page=guide.gross.pageOffset+1;
    if(page>=1&&page<=pairs[index].documents[1].pageCount&&pages[1]!==page){pages[1]=page;render();return;}
    if(drawnIndex!==index||drawnPages[1]!==pages[1])return;
    annotate(changed);
  }else if(drawnIndex===index){clearHighlight();markBalances();}
}
$('show-controls').onclick=()=>{controlsPinned=true;applyFocus();};
const hideControls=document.createElement('button');hideControls.type='button';hideControls.textContent='Recolher';hideControls.className='hide-controls';
document.querySelector('.toolbar').append(hideControls);hideControls.onclick=()=>{controlsPinned=false;applyFocus();};
$('focus-mode').onchange=event=>{focusEnabled=event.target.checked;manualFocus=null;applyFocus();};
async function render(){
  if(!pdf||!pairs.length)return;
  const current=++revision;drawnIndex=-1;clearHighlight();tasks.forEach(task=>{if(task)task.cancel()});textLayers.forEach(layer=>{if(layer)layer.cancel()});updateControls();
  try{
    await Promise.all(sides.map(async(side,i)=>{
      if((generic&&i===1)||!pairs[index].documents[i])return;
      const doc=pairs[index].documents[i],page=await pdf.getPage(doc.startPage+pages[i]-1);
      if(current!==revision)return;
      const area=side.querySelector('.paper-area'),canvas=side.querySelector('canvas'),surface=side.querySelector('.page-surface'),text=side.querySelector('.textLayer');
      const original=page.getViewport({scale:1});
      const content=await page.getTextContent();if(current!==revision)return;
      const width=Math.max(100,area.clientWidth-24),height=Math.max(100,area.clientHeight-24);
      const crop=mergeReview?headerFraction(content,original):1;
      const focused=effectiveFocus()===(i===0?'current':'investment');
      const viewport=page.getViewport({scale:Math.min(width/original.width,height*(focused?1.2:1)/(original.height*crop))});
      const ratio=Math.min(window.devicePixelRatio||1,2),buffer=document.createElement('canvas');
      buffer.width=Math.floor(viewport.width*ratio);buffer.height=Math.floor(viewport.height*ratio);
      surface.style.width=`${viewport.width}px`;surface.style.height=`${viewport.height*crop}px`;surface.style.setProperty('--scale-factor',viewport.scale);text.replaceChildren();
      canvas.style.height=`${viewport.height}px`;surface.style.marginTop=`${Math.max(0,(height-viewport.height*crop)/2)}px`;
      const task=page.render({canvasContext:buffer.getContext('2d'),viewport,transform:ratio===1?null:[ratio,0,0,ratio,0,0]});tasks[i]=task;
      const layer=new pdfjs.TextLayer({textContentSource:content,container:text,viewport});textLayers[i]=layer;
      await Promise.all([task.promise,layer.render()]);
      if(current!==revision)return;
      canvas.width=buffer.width;canvas.height=buffer.height;canvas.getContext('2d').drawImage(buffer,0,0);
    }));
    if(current===revision){
      drawnIndex=index;drawnPages=[...pages];$('message').textContent='';annotate(Boolean(guide?.highlight&&guide.index===index));
      const focus=effectiveFocus();
      if(focus&&focus!==lastDrawnFocus){
        const surface=sides[focus==='current'?0:1].querySelector('.page-surface');
        if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
          surface.classList.remove('focus-arrival');void surface.offsetWidth;surface.classList.add('focus-arrival');
          surface.addEventListener('animationend',()=>surface.classList.remove('focus-arrival'),{once:true});
        }
      }
      lastDrawnFocus=focus;if(pendingCopy)copiedFeedback(pendingCopy);notify('atlas-preview-rendered');
    }
  }catch(error){if(error?.name==='RenderingCancelledException'||current!==revision)return;$('message').textContent='Não foi possível exibir a prévia.';notify('atlas-preview-error');}
}
function selectPair(value){
  if(!pairs.length||!Number.isInteger(value))return;
  const next=Math.max(0,Math.min(pairs.length-1,value));
  if(initialized&&next===index)return;
  initialized=true;index=next;pages=[1,1];manualFocus=null;
  if(guide?.index!==index){guide=null;applyFocus();}else if(guide?.highlight&&guide.gross)pages[1]=guide.gross.pageOffset+1;
  sides.forEach(side=>{side.querySelector('.paper-area').scrollTop=0;});
  if(!generic&&!mergeReview)notify('atlas-preview-pair-changed',{accountKey:pairs[index].accountKey});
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
sides.forEach((side,i)=>{
  let pointerStart=null,clickTimer;
  side.addEventListener('pointerdown',event=>{pointerStart={x:event.clientX,y:event.clientY};});
  side.addEventListener('dblclick',()=>clearTimeout(clickTimer));
  side.addEventListener('click',event=>{
    if(mergeReview||generic||!pairs[index]?.documents[i]||!focusEnabled||!pointerStart||event.target.closest('button,select,input,label'))return;
    if(Math.hypot(event.clientX-pointerStart.x,event.clientY-pointerStart.y)>5||window.getSelection()?.toString())return;
    const focus=i===0?'current':'investment';
    if(effectiveFocus()===focus)return;
    clearTimeout(clickTimer);
    clickTimer=setTimeout(()=>{
      if(window.getSelection()?.toString())return;
      manualFocus=focus;side.querySelector('.paper-area').scrollTop=0;applyFocus();
    },220);
  });
  side.querySelector('.prev-page').onclick=()=>{if(pages[i]>1){pages[i]--;side.querySelector('.paper-area').scrollTop=0;render()}};
  side.querySelector('.next-page').onclick=()=>{if(pages[i]<pairs[index].documents[i].pageCount){pages[i]++;side.querySelector('.paper-area').scrollTop=0;render()}};
});
window.addEventListener('message',async event=>{
  if(event.source!==parent)return;
  if(event.data?.type==='atlas-preview-copied'){copiedFeedback(event.data.result);return;}
  if(event.data?.type==='atlas-preview-guide'){applyGuide(event.data.guide);return;}
  if(event.data?.type==='atlas-preview-select'){pendingIndex=event.data.index;if(pdf&&pairs.length)selectPair(pendingIndex);return;}
  if(event.data?.type!=='atlas-preview-init')return;
  try{
    pairs=event.data.pairs;generic=event.data.generic===true;document.body.classList.toggle('generic-pdf',generic);
    if(!generic&&(!Array.isArray(pairs)||!pairs.length))throw new Error('Sem pares');
    const loading=pdfjs.getDocument({data:new Uint8Array(event.data.bytes),isEvalSupported:false,standardFontDataUrl:new URL('./standard_fonts/',location.href).href,cMapUrl:new URL('./cmaps/',location.href).href,cMapPacked:true});
    pdf=await loading.promise;
    if(generic){
      const doc={name:event.data.filename||'PDF',startPage:1,pageCount:pdf.numPages};
      pairs=[{accountKey:'PDF',documents:[doc,doc]}];
      sides[0].querySelector('header span').textContent='DOCUMENTO PDF';
      focusEnabled=false;applyFocus();
    }
    const preferred=pairs.findIndex(pair=>pair.accountKey===event.data.preferredAccount);
    if(preferred>=0)pendingIndex=preferred;
    $('pair').replaceChildren(...pairs.map((pair,i)=>{const option=document.createElement('option');option.value=String(i);option.textContent=`Conta ${pair.accountKey}`;return option;}));
    selectPair(pendingIndex);
  }catch{$('message').textContent='Não foi possível carregar o PDF unificado.';notify('atlas-preview-error');}
});
const previewObserver=new ResizeObserver(()=>{
  const areas=(generic?sides.slice(0,1):sides).map(side=>side.querySelector('.paper-area'));
  if(areas.some(area=>!area.clientWidth||!area.clientHeight))return;
  const size=areas.map(area=>`${area.clientWidth}x${area.clientHeight}`).join('|');
  if(size===lastSize)return;
  lastSize=size;clearTimeout(resizeTimer);
  resizeTimer=setTimeout(()=>{if(pdf&&pairs.length)render()},320);
});
sides.forEach(side=>previewObserver.observe(side.querySelector('.paper-area')));
notify('atlas-preview-ready');
