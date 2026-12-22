import * as pdfjs from './pdf.mjs';
import {locateAmounts} from './arrec-pdf-locator.mjs';
pdfjs.GlobalWorkerOptions.workerSrc=new URL('./pdf.worker.mjs',location.href).href;
const $=id=>document.getElementById(id), view=$('view'),canvas=$('canvas'),surface=$('pageSurface'),marksLayer=$('marks');
const aliases={
  cnt:['CNT - FUNRESTRAN'],lombada:['MULTAS DE LOMBADA FUNRESTRAN'],sul70:['CTB CONVENIO SUL 70%'],
  funrestran:['CTB - FUNRESTRAN'],municipios:['CTB - MUNICIPIOS'],
  servicos:['RECEITAS DE SERVICOS','RECEITAS TAXAS SERVICOS','RECEITAS DE SERVIÇOS','RECEITAS TAXAS SERVIÇOS'],
  convenio:['RECEITA CONVENIO DER - CNT','RECEITA CONVEIO DER - CNT'],
  oe:['CTB - DETRAN OE'],sul30:['CTB - CONVENIO SUL 30%','CTB - CONVEIO SUL 30%'],
  tratamento:['CTB - DETRAN TRATAMENTO A.I.T.','CTB - DETRAN (CUSTOS) TRATAMENTO A.I.T.'],
  arrecait:['CTB - DETRAN ARREC A.I.T.','CTB - DETRAN ARREC. A.I.T.'],
  ressarcimento:['RESSARCIMENTO REPASSE/CONVENIO'],banco:['RESSARCIMENTO DEV. BANCO'],
  taxas:['POCO DE TAXAS','POÇO DE TAXAS'],multas:['POCO DE MULTAS','POÇO DE MULTAS'],
  divida:['ENCARGOS DA DIVIDA ATIVA'],cadin:['MULTA CONTRATUAL - CADIN'],
  credito:['VALOR TOTAL DO CREDITO'],repasses:['VALOR TOTAL DOS REPASSES'],
  receitas:['VALOR TOTAL DAS RECEITAS','VALOR TOTAL DOS RECEITAS'],total:['TOTAL (REPASSES + RECEITAS)']
};
const normalize=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const valueCents=s=>{const m=String(s||'').trim().match(/^(-?)([\d.]+),(\d{2})$/);return m?(Number(m[2].replace(/\./g,''))*100+Number(m[3]))*(m[1]?-1:1):null;};
const trailingCents=s=>{const m=String(s||'').trim().match(/(-?[\d.]+,\d{2})\s*$/);return m?valueCents(m[1]):valueCents(s);};
let doc=null,page=1,loadId=0,renderId=0,task=null,loading=null,timer,marks=new Map(),textByPage=new Map(),pendingMarks=[];
let reviewId='',reviewVersion=0,reviewPositions=null;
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
    const base=p.getViewport({scale:1}),scale=Math.max(.1,(view.clientWidth-56)/base.width);
    const viewport=p.getViewport({scale}),ratio=Math.min(devicePixelRatio||1,2);
    // Render to a separate canvas so canceled renders cannot affect the visible page.
    const buffer=document.createElement('canvas');buffer.width=Math.ceil(viewport.width*ratio);buffer.height=Math.ceil(viewport.height*ratio);
    task=p.render({canvasContext:buffer.getContext('2d'),viewport,transform:ratio===1?null:[ratio,0,0,ratio,0,0]});
    await task.promise;if(id!==renderId)return;
    canvas.width=buffer.width;canvas.height=buffer.height;canvas.style.width=viewport.width+'px';canvas.style.height=viewport.height+'px';
    canvas.getContext('2d').drawImage(buffer,0,0);surface.style.width=(viewport.width+32)+'px';surface.style.height=viewport.height+'px';surface.hidden=false;$('status').hidden=true;
    paintMarks(viewport);
  }catch(e){if(id===renderId&&e.name!=='RenderingCancelledException'){$('status').textContent='Não foi possível exibir o PDF.';$('status').hidden=false;}}
}
function paintMarks(viewport){
  marksLayer.replaceChildren();
  for(const mark of marks.values()){
    if(mark.page!==page)continue;
    const [x,y]=viewport.convertToViewportPoint(mark.x+(mark.width||0),mark.y);
    const chip=document.createElement('span');chip.className='pdf-check '+(mark.state||'');
    chip.textContent=mark.state==='different'?'≠':mark.state==='missing'||mark.state==='invalid'?'!':'✓';
    chip.title=mark.description||(mark.state==='verified'?'Valor confirmado centavo por centavo com o Excel':'Valor copiado para a planilha');
    chip.tabIndex=0;chip.setAttribute('aria-label',chip.title);
    chip.style.left=Math.max(2,Math.min(viewport.width+8,x+5))+'px';
    chip.style.top=Math.max(12,y-Math.max(5,(mark.height||0)*viewport.scale*.45))+'px';marksLayer.append(chip);
  }
}
async function linesFor(pageNumber){
  if(textByPage.has(pageNumber))return textByPage.get(pageNumber);
  const p=await doc.getPage(pageNumber),content=await p.getTextContent(),lines=[];
  for(const item of content.items){
    if(!item.str?.trim())continue;
    const y=Number(item.transform?.[5]||0);
    let line=lines.find(row=>Math.abs(row.y-y)<3);
    if(!line){line={y,items:[]};lines.push(line);}
    line.items.push({str:item.str.trim(),x:Number(item.transform?.[4]||0),y,width:Number(item.width||0),height:Number(item.height||0)});
  }
  textByPage.set(pageNumber,lines);p.cleanup();return lines;
}
async function addMark(data){
  if(!doc||!aliases[data.id])return;
  const names=aliases[data.id].map(normalize);
  for(let p=1;p<=doc.numPages;p++){
    for(const line of await linesFor(p)){
      const text=normalize(line.items.map(i=>i.str).join(' '));
      if(!names.some(name=>text.includes(name)))continue;
      const amount=line.items.filter(i=>trailingCents(i.str)===data.cents).sort((a,b)=>(b.x+b.width)-(a.x+a.width))[0];
      if(!amount)continue;
      marks.set(data.id,{page:p,x:amount.x,y:amount.y,width:amount.width,height:amount.height,state:data.state,description:data.description});
      if(p===page){
        const current=await doc.getPage(p),base=current.getViewport({scale:1});
        paintMarks(current.getViewport({scale:Math.max(.1,(view.clientWidth-56)/base.width)}));
        current.cleanup();
      }
      return;
    }
  }
}
function clear(){
  ++loadId;++renderId;if(task){task.cancel();task=null;}
  const old=loading;loading=null;doc=null;page=1;marks.clear();textByPage.clear();pendingMarks=[];
  reviewId='';++reviewVersion;reviewPositions=null;surface.hidden=true;marksLayer.replaceChildren();$('status').hidden=false;$('status').textContent='Selecione um resumo.';controls();
  if(old)void old.destroy().catch(()=>{});
}
async function showReview(data){
  if(!doc||!reviewId||data.reviewId!==reviewId)return;
  const current=doc,version=++reviewVersion;
  marks.clear();marksLayer.replaceChildren();
  if(!data.items)return;
  const items=data.items;
  if(!reviewPositions){
    reviewPositions=(async()=>{
      const positions=[];
      for(let n=1;n<=current.numPages;n++){
        const p=await current.getPage(n),content=await p.getTextContent();
        positions.push(...locateAmounts(content.items,items).map(v=>({...v,page:n})));
        p.cleanup();
      }
      return positions;
    })();
  }
  try{
    const positions=await reviewPositions;
    if(doc!==current||version!==reviewVersion)return;
    for(const item of items){
      const matches=positions.filter(p=>p.id===item.id&&p.cents===item.expected);
      if(matches.length!==1)continue;
      const pos=matches[0],format=n=>n===null?'sem valor':(n/100).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
      marks.set(item.id,{...pos,state:item.status==='match'?'verified':item.status,
        description:item.label+' · PDF '+format(item.expected)+' · '+(data.source==='saved'?'Planilha salva':'Excel')+' '+format(item.current)});
    }
    parent.postMessage({type:'arrec-pdf-review-located',reviewId,count:marks.size,total:items.length},'*');
    const p=await current.getPage(page),base=p.getViewport({scale:1});
    if(doc===current&&version===reviewVersion)paintMarks(p.getViewport({scale:Math.max(.1,(view.clientWidth-56)/base.width)}));
    p.cleanup();
  }catch{if(doc===current)reviewPositions=null;}
}
window.addEventListener('message',async e=>{
  if(e.source!==parent||!e.data)return;
  if(e.data.type==='arrec-pdf-clear'){clear();return;}
  if(e.data.type==='arrec-pdf-review'){await showReview(e.data);return;}
  if(e.data.type==='arrec-pdf-unmark'){marks.clear();pendingMarks=[];await render();return;}
  if(e.data.type==='arrec-pdf-ping'){parent.postMessage({type:'arrec-pdf-ready'},'*');return;}
  if(e.data.type==='arrec-pdf-mark'){if(doc)await addMark(e.data);else pendingMarks.push(e.data);return;}
  if(e.data.type!=='arrec-pdf-data')return;
  clear();const id=loadId;reviewId=e.data.reviewId||'';
  $('status').textContent='Carregando PDF…';
  try{
    loading=pdfjs.getDocument({data:new Uint8Array(e.data.bytes),isEvalSupported:false,standardFontDataUrl:new URL('./standard_fonts/',location.href).href});
    const result=await loading.promise;if(id!==loadId){await result.destroy();return;}
    doc=result;controls();view.scrollTop=0;await render();
    if(id===loadId&&reviewId)parent.postMessage({type:'arrec-pdf-loaded',reviewId},'*');
    for(const mark of pendingMarks.splice(0))await addMark(mark);
  }catch{if(id===loadId)$('status').textContent='Não foi possível abrir o PDF.';}
});
$('prev').onclick=()=>{if(doc&&page>1){page--;controls();view.scrollTop=0;render();}};
$('next').onclick=()=>{if(doc&&page<doc.numPages){page++;controls();view.scrollTop=0;render();}};
new ResizeObserver(()=>{clearTimeout(timer);timer=setTimeout(render,120);}).observe(view);
parent.postMessage({type:'arrec-pdf-ready'},'*');
