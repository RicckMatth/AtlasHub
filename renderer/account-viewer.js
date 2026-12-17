const frame=document.getElementById('preview'),status=document.getElementById('status');
let initial=null,state={status:'waiting',index:-1},ready=false,lastSentIndex=null,guide=null,noticeTimer,lastGuideSent='';
let headerPinned=false,pendingCopy=null,currentPdf='',libraryFolder='',currentAccountKey='',standaloneIndex=0,previewFocused=false;
const headerToggle=document.getElementById('toggle-header');
function updateHeader(){
  const compact=Boolean(guide?.focus||previewFocused)&&!headerPinned;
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
  document.getElementById('workbook').textContent=state.workbook||(['standalone','choose-workbook','generic'].includes(state.status)?'Consulta independente · selecione uma conta no PDF':document.getElementById('workbook').textContent);
  const labels={'waiting':'Aguardando Excel…','no-excel':'Abra o Excel com a planilha configurada','no-workbook':'Nenhuma pasta de trabalho ativa','other-workbook':'Outra planilha está ativa','no-match':'Conta sem par identificado no PDF','watcher-error':'Não foi possível acompanhar o Excel','open-error':'Abra a planilha manualmente no Excel','unsupported':'Acompanhamento disponível no Windows','browsing':'Conta selecionada no PDF','standalone':'PDF aberto · aguardando planilha','choose-workbook':'Escolha a planilha para vincular','generic':'PDF aberto · sem pares de contas identificados'};
  status.textContent=state.status==='matched'?`Acompanhando · ${state.sheet}`:(labels[state.status]||'Aguardando Excel…');
  const standalone=['standalone','choose-workbook','generic'].includes(state.status);
  const bindControl=document.getElementById('bind-control'),select=document.getElementById('bind-workbook');
  bindControl.hidden=state.status!=='choose-workbook';
  if(state.status==='choose-workbook'){
    const signature=JSON.stringify(state.workbooks||[]);
    if(select.dataset.signature!==signature){
      select.dataset.signature=signature;select.replaceChildren();
      const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Selecione…';select.append(placeholder);
      for(const book of state.workbooks||[]){const option=document.createElement('option');option.value=book.path;option.textContent=book.name;option.title=book.path;select.append(option);}
    }
  }
  if(ready&&standalone&&lastSentIndex===null){lastSentIndex=standaloneIndex;frame.contentWindow.postMessage({type:'atlas-preview-select',index:standaloneIndex},'*');}
  if(ready&&['matched','browsing'].includes(state.status)&&lastSentIndex!==state.index){lastSentIndex=state.index;frame.contentWindow.postMessage({type:'atlas-preview-select',index:state.index},'*');}
  if(ready&&state.status==='matched'&&guide&&guide.index===state.index){
    const signature=JSON.stringify(guide);
    if(signature!==lastGuideSent){lastGuideSent=signature;frame.contentWindow.postMessage({type:'atlas-preview-guide',guide},'*');}
  }
  frame.style.visibility=['matched','browsing','no-match','other-workbook','no-workbook','no-excel'].includes(state.status)||standalone?'visible':'hidden';
}
window.atlas.onAccountViewerState(next=>{
  const wasStandalone=['standalone','choose-workbook'].includes(state.status);
  state=next;
  if(next.status!=='matched'){
    if(!wasStandalone||!['standalone','choose-workbook'].includes(next.status))lastSentIndex=null;
    lastGuideSent='';guide=null;
  }
  display();
});
document.getElementById('bind-workbook').onchange=async event=>{
  const select=event.target;if(!select.value)return;
  try{select.disabled=true;await window.atlas.bindAccountViewer(select.value);}
  catch(error){message.hidden=false;message.textContent=error.message;select.value='';}
  finally{select.disabled=false;}
};
window.addEventListener('message',event=>{
  if(event.source!==frame.contentWindow)return;
  if(event.data?.type==='atlas-preview-pair-changed')currentAccountKey=event.data.accountKey||'';
  if(event.data?.type==='atlas-preview-focus'){previewFocused=Boolean(event.data.focus);updateHeader();}
  if(event.data?.type==='atlas-preview-ready'&&initial){
    const bytes=initial.bytes.buffer.slice(initial.bytes.byteOffset,initial.bytes.byteOffset+initial.bytes.byteLength);
    frame.contentWindow.postMessage({type:'atlas-preview-init',bytes,pairs:initial.pairs,generic:initial.generic,preferredAccount:initial.selectedAccountKey||'',filename:initial.pdf.split(/[\\/]/).pop()},'*',[bytes]);initial=null;
  }
  if(event.data?.type==='atlas-preview-rendered'){ready=true;display();if(pendingCopy){const copy=pendingCopy;pendingCopy=null;sendCopy(copy);}}
  if(event.data?.type==='atlas-preview-error'){status.textContent='Não foi possível exibir o PDF.';}
});
function loadDocument(data){
  currentPdf=data.pdf;currentAccountKey=data.selectedAccountKey||'';
  standaloneIndex=data.selectedIndex||0;previewFocused=false;syncLibrarySelection();
  initial=data;state=data.state;ready=false;lastSentIndex=null;lastGuideSent='';guide=data.guide||null;
  document.getElementById('workbook').textContent=data.workbook||'Consulta independente · selecione uma conta no PDF';
  const source=document.getElementById('pdf-source');
  source.textContent='PDF: '+data.pdf;source.title=data.pdf;
  frame.style.visibility='hidden';
  frame.src='atlas-pdf://viewer/preview.html?v='+Date.now();
  display();
}
function selectionMessage(data){
  if(data.accountPreserved===true)return 'PDF atualizado. A mesma conta foi mantida.';
  if(data.accountPreserved===false)return 'A conta anterior não foi encontrada neste PDF. Exibindo o primeiro par disponível.';
  return 'PDF da consulta atualizado.';
}
const change=document.getElementById('change-pdf'),message=document.getElementById('viewer-message');
change.onclick=async()=>{
  change.disabled=true;message.hidden=false;message.textContent='Selecione o PDF unificado.';
  try{
    const data=await window.atlas.changeAccountViewerPdf(currentAccountKey);
    if(data){loadDocument(data);message.textContent=selectionMessage(data);}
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

const library=document.getElementById('pdf-library'),refreshLibraryButton=document.getElementById('refresh-library');
function syncLibrarySelection(){
  const name=String(currentPdf||'').split(/[\\/]/).pop();
  const parent=String(currentPdf||'').replace(/[\\/][^\\/]*$/,'');
  const inFolder=parent.replace(/\\/g,'/').toLowerCase()===libraryFolder.replace(/\\/g,'/').toLowerCase();
  const option=inFolder?[...library.options].find(o=>o.dataset.name===name&&!o.dataset.current):null;
  if(option){library.value=option.value;return;}
  if(name){
    library.querySelectorAll('[data-current]').forEach(o=>o.remove());
    const current=document.createElement('option');current.dataset.current='true';current.dataset.name=name;
    current.value='';current.textContent=name+' · atual';library.prepend(current);library.value='';
  }
}
async function refreshLibrary(){
  refreshLibraryButton.disabled=true;library.disabled=true;
  try{
    const listing=await window.atlas.accountViewerLibrary();
    libraryFolder=listing.folder||'';library.replaceChildren();library.title=listing.folder;
    if(!listing.available||!listing.files.length){
      const empty=document.createElement('option');empty.value='';empty.textContent=listing.available?'Nenhum PDF na pasta':'Pasta de extratos indisponível';library.append(empty);
    }
    for(const file of listing.files){
      const option=document.createElement('option');option.value=file.name;option.dataset.name=file.name;
      option.textContent=file.date?file.name+' · '+file.date:file.name;library.append(option);
    }
    syncLibrarySelection();
    if(!listing.available)library.title=listing.folder+' · unidade indisponível';
  }catch(error){message.hidden=false;message.textContent=error.message||'Não foi possível listar os PDFs.';}
  finally{refreshLibraryButton.disabled=false;library.disabled=false;}
}
library.onchange=async()=>{
  const name=library.value;if(!name)return;
  library.disabled=true;change.disabled=true;message.hidden=false;message.textContent='Abrindo o PDF selecionado…';
  try{
    const data=await window.atlas.selectLibraryPdf(name,currentAccountKey);
    if(data){loadDocument(data);message.textContent=selectionMessage(data);}
    else message.hidden=true;
  }catch(error){message.textContent=error.message||'Não foi possível trocar o PDF. O anterior foi mantido.';}
  finally{syncLibrarySelection();library.disabled=false;change.disabled=false;}
};
refreshLibraryButton.onclick=refreshLibrary;
refreshLibrary();
