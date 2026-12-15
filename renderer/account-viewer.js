const frame=document.getElementById('preview'),status=document.getElementById('status');
let initial=null,state={status:'waiting',index:-1},ready=false,lastSentIndex=null,guide=null,noticeTimer,lastGuideSent='';
let headerPinned=false,pendingCopy=null;
const headerToggle=document.getElementById('toggle-header');
function updateHeader(){
  const compact=Boolean(guide?.focus)&&!headerPinned;
  document.body.classList.toggle('compact-header',compact);
  headerToggle.textContent=compact?'Controles':'Recolher';headerToggle.setAttribute('aria-expanded',String(!compact));
}
headerToggle.onclick=()=>{headerPinned=!headerPinned;updateHeader();};
function sendCopy(result){
  if(ready&&state.status==='matched'&&guide?.index===result.index){
    frame.contentWindow.postMessage({type:'atlas-preview-copied',result},'*');pendingCopy=null;
  }else pendingCopy=result;
}
function display(){
  updateHeader();
  const labels={'waiting':'Aguardando Excel…','no-excel':'Abra o Excel com a planilha configurada','no-workbook':'Nenhuma pasta de trabalho ativa','other-workbook':'Outra planilha está ativa','no-match':'Conta sem par identificado no PDF','watcher-error':'Não foi possível acompanhar o Excel','open-error':'Abra a planilha manualmente no Excel','unsupported':'Acompanhamento disponível no Windows'};
  status.textContent=state.status==='matched'?`Acompanhando · ${state.sheet}`:(labels[state.status]||'Aguardando Excel…');
  if(ready&&state.status==='matched'&&lastSentIndex!==state.index){lastSentIndex=state.index;frame.contentWindow.postMessage({type:'atlas-preview-select',index:state.index},'*');}
  if(ready&&state.status==='matched'&&guide&&guide.index===state.index){
    const signature=JSON.stringify(guide);
    if(signature!==lastGuideSent){lastGuideSent=signature;frame.contentWindow.postMessage({type:'atlas-preview-guide',guide},'*');}
  }
  frame.style.visibility=state.status==='matched'?'visible':'hidden';
}
window.atlas.onAccountViewerState(next=>{state=next;if(next.status!=='matched'){lastSentIndex=null;lastGuideSent='';guide=null;}display()});
window.addEventListener('message',event=>{
  if(event.source!==frame.contentWindow)return;
  if(event.data?.type==='atlas-preview-ready'&&initial){
    const bytes=initial.bytes.buffer.slice(initial.bytes.byteOffset,initial.bytes.byteOffset+initial.bytes.byteLength);
    frame.contentWindow.postMessage({type:'atlas-preview-init',bytes,pairs:initial.pairs},'*',[bytes]);initial=null;
  }
  if(event.data?.type==='atlas-preview-rendered'){ready=true;display();if(pendingCopy){const copy=pendingCopy;pendingCopy=null;sendCopy(copy);}}
  if(event.data?.type==='atlas-preview-error'){status.textContent='Não foi possível exibir o PDF.';}
});
function loadDocument(data){
  initial=data;state=data.state;ready=false;lastSentIndex=null;lastGuideSent='';guide=data.guide||null;
  document.getElementById('workbook').textContent=data.workbook;
  const source=document.getElementById('pdf-source');
  source.textContent='PDF: '+data.pdf;source.title=data.pdf;
  frame.style.visibility='hidden';
  frame.src='atlas-pdf://viewer/preview.html?v='+Date.now();
  display();
}
const change=document.getElementById('change-pdf'),message=document.getElementById('viewer-message');
change.onclick=async()=>{
  change.disabled=true;message.hidden=false;message.textContent='Selecione o PDF unificado.';
  try{
    const data=await window.atlas.changeAccountViewerPdf();
    if(data){loadDocument(data);message.textContent='PDF da consulta atualizado.';}
    else message.hidden=true;
  }catch(error){message.textContent=error.message||'Não foi possível alterar o PDF. O arquivo anterior foi mantido.';}
  finally{change.disabled=false;}
};
window.atlas.accountViewerInit().then(loadDocument).catch(error=>{status.textContent=error.message;});

window.atlas.onAccountViewerGuide(next=>{guide=next;display();});
window.atlas.onAccountViewerCopied(result=>{
  sendCopy(result);
});
document.getElementById('auto-copy').onchange=async event=>{
  try{await window.atlas.setAccountViewerAutoCopy(event.target.checked);}
  catch{event.target.checked=false;}
};
