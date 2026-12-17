const params=new URLSearchParams(location.search);
const put=(id,value)=>{document.getElementById(id).textContent=value||'';};
put('date',params.get('date'));put('files',params.get('files'));put('pairs',params.get('pairs'));put('output',params.get('output'));
const extras=Number(params.get('extras')||0),unreadable=Number(params.get('unreadable')||0);
if(extras||unreadable){
  document.getElementById('extra').hidden=false;
  put('extra',[(extras?extras+' documento(s) sem par.':''),(unreadable?unreadable+' arquivo(s) inacessível(is) permanecerão na pasta.':'')].filter(Boolean).join(' '));
}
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
