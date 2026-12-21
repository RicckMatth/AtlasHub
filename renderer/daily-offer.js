const params=new URLSearchParams(location.search);
const put=(id,value)=>{document.getElementById(id).textContent=value||'';};
put('date',params.get('date'));put('files',params.get('files'));put('pairs',params.get('pairs'));put('output',params.get('output'));
const extras=Number(params.get('extras')||0),unreadable=Number(params.get('unreadable')||0);
if(extras||unreadable){
  document.getElementById('extra').hidden=false;
  put('extra',[(extras?extras+' documento(s) sem par.':''),(unreadable?unreadable+' arquivo(s) inacessível(is) permanecerão na pasta.':'')].filter(Boolean).join(' '));
}
if(params.get('archiveOnly')==='1'){
  document.querySelector('h1').textContent='Unificado já conferido';
  document.querySelector('.intro').textContent='As páginas do PDF existente correspondem aos originais selecionados.';
  document.querySelector('#start').textContent='Organizar originais';
  document.querySelector('.destination p').textContent='Os originais serão movidos para RASCUNHO. O unificado será preservado.';
}
const notes=[];
if(Number(params.get('inferred')))notes.push(params.get('inferred')+' investimento(s) mensal(is) associado(s) ao dia mais recente por conta. Confira essa referência.');
if(params.get('pending'))notes.push('Outras datas permanecem para conferência: '+params.get('pending')+'.');
if(notes.length){const n=document.getElementById('extra');n.hidden=false;n.textContent=[n.textContent,...notes].filter(Boolean).join(' ');}
try{
  const review=JSON.parse(params.get('review')||'[]');
  if(Array.isArray(review)&&review.length){
    document.getElementById('review').hidden=false;
    const list=document.getElementById('review-list');
    for(const r of review){
      const li=document.createElement('li');
      li.textContent='Conta '+r.account+' · corrente: '+r.currentFolder+' · investimento: '+r.investmentFolder+(r.inferred?' · referência inferida':'');
      list.append(li);
    }
  }
}catch{}
let sent=false;
function decide(choice){
  if(sent)return;sent=true;
  for(const button of document.querySelectorAll('button'))button.disabled=true;
  window.dailyOffer.decide(choice);
}
document.getElementById('start').onclick=()=>decide('start');
document.getElementById('later').onclick=()=>decide('later');
document.getElementById('close').onclick=()=>decide('later');
document.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();decide('later');}});
