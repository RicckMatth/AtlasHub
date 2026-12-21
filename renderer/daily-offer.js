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
if(Number(params.get('currentOnly')))notes.push(params.get('currentOnly')+' conta(s) com apenas extrato corrente. Serão incluídas sem investimento.');
if(Number(params.get('inferred')))notes.push(params.get('inferred')+' investimento(s) mensal(is) associado(s) ao dia mais recente por conta. Confira essa referência.');
if(params.get('pending'))notes.push('Outras datas permanecem para conferência: '+params.get('pending')+'.');
if(notes.length){const n=document.getElementById('extra');n.hidden=false;n.textContent=[n.textContent,...notes].filter(Boolean).join(' ');}
const dateBR=date=>date?date.split('-').reverse().join('/'):'Sem data confirmada';
function element(tag,text,className){
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  if(className)node.className=className;
  return node;
}
function renderDetails({selectedDate,groups=[],review=[]}){
  document.getElementById('start').disabled=false;
  if(groups.length){
    document.getElementById('origins').hidden=false;
    const dated=groups.filter(g=>g.date).length;
    put('group-count',dated+' grupo(s) por data');
    const container=document.getElementById('origin-groups');
    const labels={corrente:'Corrente','aplicação':'Investimento'};
    for(const group of groups){
      const card=element('details',undefined,'origin-group');
      card.open=group.date===selectedDate;
      const status=group.date===selectedDate?'Selecionado para unificação':
        group.state==='ready'?'Pronto para outro lote':group.state==='pending'?'Pendente':'Sem associação';
      card.append(element('summary',dateBR(group.date)+' · '+status));
      const folders=new Map();
      for(const doc of group.documents||[]){
        const key=doc.folder,items=folders.get(key)||[];items.push(doc);folders.set(key,items);
      }
      for(const [folder,docs] of folders){
        const block=element('div',undefined,'origin-folder');
        block.append(element('strong',folder,'origin-path'));
        const current=docs.filter(d=>d.kind==='corrente').length;
        const investment=docs.filter(d=>d.kind==='aplicação').length;
        block.append(element('small',current+' corrente(s) · '+investment+' investimento(s)'));
        const files=element('details',undefined,'origin-files');
        files.append(element('summary','Ver arquivos desta pasta'));
        const list=element('ul');
        for(const doc of docs)list.append(element('li',[(labels[doc.kind]||doc.kind),doc.account?'Conta '+doc.account:'',doc.name,doc.inferred?'referência inferida':''].filter(Boolean).join(' · ')));
        files.append(list);block.append(files);card.append(block);
      }
      if(group.issues?.length)card.append(element('p',group.issues.join(' · '),'origin-warning'));
      container.append(card);
    }
  }
  if(review.length){
    document.getElementById('review').hidden=false;
    const list=document.getElementById('review-list');
    for(const r of review)list.append(element('li','Conta '+r.account+' · corrente: '+r.currentFolder+' · investimento: '+(r.investmentFolder||'não disponível')+(r.inferred?' · referência inferida':'')));
  }
}
window.dailyOffer.details().then(renderDetails).catch(()=>{
  const n=document.getElementById('extra');n.hidden=false;
  n.textContent=[n.textContent,'Não foi possível carregar as pastas de origem. Feche o aviso e verifique novamente.'].filter(Boolean).join(' ');
  document.getElementById('start').disabled=true;
});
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
