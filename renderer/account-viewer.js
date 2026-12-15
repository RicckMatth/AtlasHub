const frame=document.getElementById('preview'),status=document.getElementById('status');
let initial=null,state={status:'waiting',index:-1},ready=false,lastSentIndex=null;
function display(){
  const labels={'waiting':'Aguardando Excel…','no-excel':'Abra o Excel com a planilha configurada','no-workbook':'Nenhuma pasta de trabalho ativa','other-workbook':'Outra planilha está ativa','no-match':'Conta sem par identificado no PDF','watcher-error':'Não foi possível acompanhar o Excel','open-error':'Abra a planilha manualmente no Excel','unsupported':'Acompanhamento disponível no Windows'};
  status.textContent=state.status==='matched'?`Acompanhando · ${state.sheet}`:(labels[state.status]||'Aguardando Excel…');
  if(ready&&state.status==='matched'&&lastSentIndex!==state.index){lastSentIndex=state.index;frame.contentWindow.postMessage({type:'atlas-preview-select',index:state.index},'*');}
  frame.style.visibility=state.status==='matched'?'visible':'hidden';
}
window.atlas.onAccountViewerState(next=>{state=next;if(next.status!=='matched')lastSentIndex=null;display()});
window.addEventListener('message',event=>{
  if(event.source!==frame.contentWindow)return;
  if(event.data?.type==='atlas-preview-ready'&&initial){
    const bytes=initial.bytes.buffer.slice(initial.bytes.byteOffset,initial.bytes.byteOffset+initial.bytes.byteLength);
    frame.contentWindow.postMessage({type:'atlas-preview-init',bytes,pairs:initial.pairs},'*',[bytes]);initial=null;
  }
  if(event.data?.type==='atlas-preview-rendered'){ready=true;display();}
  if(event.data?.type==='atlas-preview-error'){status.textContent='Não foi possível exibir o PDF.';}
});
window.atlas.accountViewerInit().then(data=>{initial=data;state=data.state;document.getElementById('workbook').textContent=data.workbook;frame.src='atlas-pdf://viewer/preview.html';display();}).catch(error=>{status.textContent=error.message;});
