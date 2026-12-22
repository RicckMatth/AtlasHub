(()=>{
  const api=window.arrecAutomation,$=id=>document.getElementById(id),dialog=$('arrec-review-dialog');
  if(!api||!dialog)return;
  const months=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  const month=$('arrec-review-month'),mode=$('arrec-review-mode'),book=$('arrec-review-select-book'),pdf=$('arrec-review-select-pdf');
  const enabled=$('arrec-review-enabled'),frame=$('arrec-review-frame'),status=$('arrec-review-status');
  const productionMonth=$('arrec-production-month'),today=String(new Date().getMonth()+1);
  for(const [i,name] of months.entries()){
    month.add(new Option(name,String(i+1)));productionMonth.add(new Option(name,String(i+1)));
  }
  month.value=productionMonth.value=today;
  try{enabled.checked=localStorage.getItem('arrec-compare')!=='off';}catch{}
  let catalogId=0,selectionId=0,productionId=0,bytes=null,reading=false,interval=null,productionLoaded=false,pending=null,productionData=null;
  let loadedReviewId='',reviewResult=null;
  const cardsFrame=$('arrec-production-pdfs');
  function sendCards(){
    cardsFrame.contentWindow?.postMessage({type:'arrec-cards-list',files:productionData?.files||[],
      revision:productionData?.revision||0,available:!!productionData?.available,
      details:Object.fromEntries((productionData?.pdfs||[]).map(p=>[p.name,{date:p.date?p.date.split('-').reverse().join('/'):'',state:p.cardState||'no-book',description:p.error||''}]))},'*');
  }
  cardsFrame.addEventListener('load',()=>cardsFrame.contentWindow?.postMessage({type:'arrec-cards-ping'},'*'));
  window.addEventListener('message',async event=>{
    if(event.source!==cardsFrame.contentWindow||!event.data)return;
    const {type,name,id,revision}=event.data;
    if(type==='arrec-cards-ready'){sendCards();return;}
    if(!['arrec-cards-read','arrec-cards-open'].includes(type))return;
    const reply=data=>cardsFrame.contentWindow?.postMessage({type:'arrec-cards-response',id,...data},'*');
    const current=productionData;
    if(!current||revision!==current.revision||!current.files.includes(name)){reply({error:'A lista mudou. Atualize os PDFs.'});return;}
    try{
      if(type==='arrec-cards-open'){
        open({month:current.month,pdf:name});reply({});return;
      }
      const data=await api.viewPdf('production',current.month,name);
      reply({bytes:data});
    }catch(e){reply({error:e.message||'Não foi possível carregar a prévia.'});}
  });
  const money=n=>n===null||n===undefined?'—':(n/100).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
  const post=(type,data={})=>frame.contentWindow?.postMessage({type,...data},'*');
  const sendPdf=()=>{if(bytes)post('arrec-pdf-data',{bytes,reviewId:String(selectionId)});};
  const sendReview=()=>{
    if(loadedReviewId!==String(selectionId))return;
    $('arrec-review-stamp-status').textContent=enabled.checked&&reviewResult?.source==='excel'?'Posicionando selos…':'Selos aguardando vínculo com o Excel.';
    post('arrec-pdf-review',{reviewId:loadedReviewId,items:enabled.checked&&reviewResult?.source==='excel'?reviewResult.items:null});
  };
  window.addEventListener('message',e=>{
    if(e.source!==frame.contentWindow)return;
    if(e.data?.type==='arrec-pdf-ready')sendPdf();
    if(e.data?.type==='arrec-pdf-loaded'&&e.data.reviewId===String(selectionId)){loadedReviewId=e.data.reviewId;sendReview();}
    if(e.data?.type==='arrec-pdf-review-located'&&e.data.reviewId===String(selectionId)&&enabled.checked&&reviewResult?.source==='excel'){
      $('arrec-review-stamp-status').textContent=e.data.count===e.data.total?
        '✓ '+e.data.count+' valores localizados no PDF. Passe o cursor sobre um selo para ver a comparação.':
        e.data.count+' de '+e.data.total+' valores localizados. Os demais permanecem na tabela para conferência.';
    }
  });
  frame.addEventListener('load',()=>post('arrec-pdf-ping'));
  function fill(select,items,preferred,placeholder){
    select.replaceChildren(new Option(placeholder,''));
    for(const item of items)select.add(new Option(item,item));
    select.value=items.includes(preferred)?preferred:items.length===1?items[0]:'';
  }
  function message(text,kind=''){
    status.textContent=text;status.className=kind;
  }
  function comparisonMode(){
    $('arrec-review-results').hidden=!enabled.checked;
    document.querySelector('.arrec-review-body').classList.toggle('comparison-off',!enabled.checked);
    if(!enabled.checked){selectionId++;$('arrec-review-totals').replaceChildren();$('arrec-review-rows').replaceChildren();}
  }
  function render(result){
    reviewResult=result;sendReview();
    if(result.source!=='excel'){
      message('Abra a planilha selecionada no Excel para vincular a conferência ao vivo.'+(result.warning?' '+result.warning:''),'');
      $('arrec-review-totals').replaceChildren();$('arrec-review-rows').replaceChildren();return;
    }
    const counts=result.items.filter(x=>x.status==='match').length;
    const source=result.source==='excel'?'Excel aberto ao vivo':'Arquivo salvo';
    const state=result.status==='match'?'✓ Todos os valores coincidem centavo por centavo.':
      result.status==='different'?'Há valores divergentes. Confira as linhas destacadas.':'Há células sem valor na planilha.';
    message(state+' '+counts+'/'+result.items.length+' valores iguais · '+source+' · '+result.date.split('-').reverse().join('/')+
      (result.sourceIssues?.length?' · Os totais impressos não fecham com os demonstrativos.':'')+
      (result.warning?' · '+result.warning:''),result.status==='match'&&!result.warning?'good':result.status==='different'?'bad':'');
    const totals=$('arrec-review-totals'),rows=$('arrec-review-rows');totals.replaceChildren();rows.replaceChildren();
    const names={credito:'Crédito',repasses:'Repasses',receitas:'Receitas',total:'Total geral'};
    const labels={match:'✓ Exato',different:'Divergente',missing:'Sem valor',invalid:'Inválido'};
    for(const item of result.items){
      if(names[item.id]){
        const card=document.createElement('div');card.className='arrec-review-total '+(item.status==='match'?'good':'bad');
        const title=document.createElement('b'),value=document.createElement('strong'),detail=document.createElement('span');
        title.textContent=names[item.id];value.textContent='PDF R$ '+money(item.expected);
        detail.textContent='Planilha R$ '+money(item.current)+' · '+labels[item.status];card.append(title,value,detail);totals.append(card);
      }
      const row=document.createElement('tr');
      if(item.status==='match')row.className='written';
      else if(item.status==='different'||item.status==='invalid')row.className='review-different';
      for(const value of [item.label+' · '+item.address,money(item.current),money(item.expected),labels[item.status]]){
        const td=document.createElement('td');td.textContent=value;row.append(td);
      }
      rows.append(row);
    }
  }
  async function compare(id){
    if(!enabled.checked||!book.value||!pdf.value||!dialog.open)return;
    if(pending?.id===id)return pending.promise;
    const promise=(async()=>{
      const result=await api.compare(mode.value,+month.value,book.value,pdf.value);
      if(id===selectionId&&dialog.open&&enabled.checked)render(result);
    })();
    pending={id,promise};
    try{await promise;}finally{if(pending?.promise===promise)pending=null;}
  }
  async function selection(){
    const id=++selectionId;bytes=null;loadedReviewId='';reviewResult=null;post('arrec-pdf-clear');
    $('arrec-review-stamp-status').textContent=enabled.checked?'Selos aguardando vínculo com o Excel.':'Comparação desativada.';
    $('arrec-review-open-excel').disabled=!book.value;
    $('arrec-review-totals').replaceChildren();$('arrec-review-rows').replaceChildren();
    message(!enabled.checked?'Comparação desativada.':!book.value||!pdf.value?'Selecione a planilha e o PDF.':'Conferindo valores…');
    if(pdf.value){
      const {value:name}=pdf;
      api.viewPdf(mode.value,+month.value,name).then(data=>{if(id===selectionId&&dialog.open){bytes=data;sendPdf();}}).catch(e=>{
        if(id===selectionId)message(e.message);
      });
    }
    if(enabled.checked&&book.value&&pdf.value){
      try{await compare(id);}catch(e){if(id===selectionId){reviewResult=null;sendReview();$('arrec-review-totals').replaceChildren();$('arrec-review-rows').replaceChildren();message(e.message,'bad');}}
    }
  }
  async function load(preferredBook='',preferredPdf=''){
    const id=++catalogId;++selectionId;bytes=null;post('arrec-pdf-clear');
    fill(book,[],'','Carregando…');fill(pdf,[],'','Carregando…');
    $('arrec-review-open-excel').disabled=true;message('Consultando pastas…');
    try{
      const data=await api.catalog(mode.value,+month.value);if(id!==catalogId||!dialog.open)return;
      $('arrec-review-folder').textContent='Planilhas: '+data.folders.books+'  |  PDFs: '+data.folders.pdfs;
      fill(book,data.books,preferredBook,'Selecione a planilha');
      fill(pdf,data.pdfs,preferredPdf,'Selecione o PDF');
      await selection();
      if(data.books.length>1){
        void api.openBooks(mode.value,+month.value).then(open=>{
          if(id!==catalogId||!dialog.open)return;
          for(const option of book.options)if(open.includes(option.value))option.textContent=option.value+' · Excel aberto';
          if(!book.value&&open.length===1){book.value=open[0];void selection();}
        }).catch(()=>{});
      }
    }catch(e){if(id===catalogId)message(e.message,'bad');}
  }
  function open({environment='production',month:chosenMonth=+productionMonth.value,book:chosenBook='',pdf:chosenPdf=''}={}){
    mode.value=environment;month.value=String(chosenMonth);
    if(environment==='production'&&chosenPdf)void window.atlas.recordActivityView('arrec-pdf',chosenPdf,chosenMonth).catch(()=>{});
    if(!dialog.open)dialog.showModal();
    comparisonMode();void load(chosenBook,chosenPdf);
    clearInterval(interval);
    interval=setInterval(async()=>{
      if(!dialog.open||!enabled.checked||!book.value||!pdf.value||reading)return;
      const id=selectionId;reading=true;
      try{await compare(id);}catch(e){if(id===selectionId){reviewResult=null;sendReview();$('arrec-review-totals').replaceChildren();$('arrec-review-rows').replaceChildren();message(e.message,'bad');}}finally{reading=false;}
    },5000);
  }
  window.arrecReview={open};
  $('arrec-review-close').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{++catalogId;++selectionId;clearInterval(interval);bytes=null;post('arrec-pdf-clear');});
  mode.onchange=()=>load();month.onchange=()=>load();
  book.onchange=()=>{if(mode.value==='production'&&book.value)void window.atlas.recordActivityView('arrec-book',book.value).catch(()=>{});void selection();};
  pdf.onchange=()=>{if(mode.value==='production'&&pdf.value)void window.atlas.recordActivityView('arrec-pdf',pdf.value,+month.value).catch(()=>{});void selection();};
  enabled.onchange=()=>{try{localStorage.setItem('arrec-compare',enabled.checked?'on':'off');}catch{}comparisonMode();void selection();};
  $('arrec-review-refresh').onclick=()=>load(book.value,pdf.value);
  $('arrec-review-open-excel').onclick=async()=>{
    const button=$('arrec-review-open-excel');
    try{
      if(!book.value)return;
      button.disabled=true;
      await api.openBook(mode.value,+month.value,book.value);
      message('Aguardando vínculo com o Excel aberto…');
      if(enabled.checked&&pdf.value)await compare(selectionId);
    }
    catch(e){message(e.message,'bad');}
    finally{button.disabled=!book.value;}
  };
  $('arrec-review-book').onclick=()=>{
    const name=$('arrec-title').textContent;
    const match=name.match(/^(0[1-9]|1[0-2])/);
    open({month:match?+match[1]:+productionMonth.value,book:name});
  };
  async function production(){
    const id=++productionId,folder=$('arrec-production-folder'),selectedMonth=+productionMonth.value;
    productionData=null;sendCards();folder.textContent='Consultando PDFs de produção…';
    try{
      const data=await api.list('production',selectedMonth);if(id!==productionId)return;
      productionLoaded=data.pdfsAvailable;
      folder.textContent=data.folders.pdfs+(data.pdfsAvailable?' · '+data.pdfs.length+' PDF(s)':' · Pasta indisponível');
      productionData={files:data.pdfs.map(p=>p.name),pdfs:data.pdfs,available:data.pdfsAvailable,month:selectedMonth,revision:id};sendCards();
    }catch(e){if(id===productionId)folder.textContent=e.message;}
  }
  productionMonth.onchange=()=>{productionLoaded=false;void production();};
  $('arrec-production-refresh').onclick=()=>void production();
  document.querySelector('[data-page="arrecadacao"]')?.addEventListener('click',()=>{if(!productionLoaded)void production();});
  let lastPdfFingerprint=null,lastBookFingerprint=null,refreshTimer;
  window.atlas.onActivityChanged(data=>{
    if(!data.available)return;
    const pdfChanged=lastPdfFingerprint!==null&&lastPdfFingerprint!==data.arrecFingerprint;
    const bookChanged=lastBookFingerprint!==null&&lastBookFingerprint!==data.arrecBooksFingerprint;
    lastPdfFingerprint=data.arrecFingerprint;lastBookFingerprint=data.arrecBooksFingerprint;
    if(bookChanged)window.dispatchEvent(new Event('atlas-arrec-books-changed'));
    if(pdfChanged||bookChanged){
      productionLoaded=false;
      if($('page-arrecadacao').classList.contains('active')){
        clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>void production(),500);
      }
    }
  });
})();
