(()=>{
  const api=window.arrecAutomation,$=id=>document.getElementById(id);
  if(!api||!$('arrec-dialog'))return;
  const dialog=$('arrec-dialog'),frame=$('arrec-pdf-frame'),months=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  const statuses={preenchido:'✓ Preenchido',pendente:'Pendente',parcial:'Parcial',conferir:'Conferir recálculo',divergente:'Divergente','divergente-pdf':'Totais do PDF divergentes',revisar:'Revisar','sem-planilha':'Sem planilha'};
  let state=null,plan=null,selected='',generation=0,run=false,pdfBytes=null,armed=false,fileRevision=0,undoRecord=null,undoArmed=false,undoing=false,undoRequest=0,liveResult=null,loadedReviewId='',reviewStampKey='',activeReviewId='',pdfRevision=0,compareRequest=0;
  const cardFrame=$('arrec-card-frame');
  function sendCards(){
    cardFrame.contentWindow?.postMessage({type:'arrec-cards-list',revision:fileRevision,
      files:(state?.pdfs||[]).map(p=>p.name),available:!!state?.pdfsAvailable,selected,disabled:run,
      details:Object.fromEntries((state?.pdfs||[]).map(p=>[p.name,{date:p.date?p.date.split('-').reverse().join('/'):'',state:p.cardState||'no-book',description:p.error||statuses[p.status]||''}]))},'*');
  }
  cardFrame.addEventListener('load',()=>cardFrame.contentWindow?.postMessage({type:'arrec-cards-ping'},'*'));
  window.addEventListener('message',event=>{
    if(event.source!==cardFrame.contentWindow||!event.data)return;
    const {type,name,id,revision}=event.data;
    if(type==='arrec-cards-ready'){sendCards();return;}
    if(!['arrec-cards-read','arrec-cards-open'].includes(type))return;
    const reply=data=>cardFrame.contentWindow?.postMessage({type:'arrec-cards-response',id,...data},'*');
    if(!state||revision!==fileRevision||!state.pdfs.some(p=>p.name===name)){reply({error:'A lista mudou. Atualize os PDFs.'});return;}
    if(type==='arrec-cards-open'){
      if(run){reply({error:'Aguarde a execução terminar.'});return;}
      void select(name);reply({});return;
    }
    api.viewPdf($('arrec-mode').value,+$('arrec-month').value,name)
      .then(bytes=>reply({bytes})).catch(e=>reply({error:e.message}));
  });
  const liveEnabled=$('arrec-live-enabled'),liveStatus=$('arrec-live-status');
  const liveMoney=n=>n===null||n===undefined?'—':(n/100).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
  try{liveEnabled.checked=localStorage.getItem('arrec-automation-compare')!=='off';}catch{}
  function sendReview(){
    if(run||!liveEnabled.checked||!liveResult||!activeReviewId||loadedReviewId!==activeReviewId)return;
    const key=JSON.stringify([loadedReviewId,liveResult.source,liveResult.items]);
    if(key===reviewStampKey)return;
    reviewStampKey=key;
    message('arrec-pdf-review',{reviewId:loadedReviewId,items:liveResult.items,source:liveResult.source});
  }
  function showLive(message,items=[],kind=''){
    liveStatus.className='arrec-live-status '+kind;
    liveStatus.replaceChildren();
    const label=document.createElement('span');label.className='arrec-live-label';label.textContent=message;liveStatus.append(label);
    for(const item of items){
      const chip=document.createElement('span');chip.className='arrec-live-chip '+(item.status==='match'?'match':item.status==='different'?'different':'missing');
      chip.textContent=(item.status==='match'?'✓ ':item.status==='different'?'≠ ':'· ')+item.label+' '+liveMoney(item.expected);
      chip.title='PDF '+liveMoney(item.expected)+' · Planilha '+liveMoney(item.current);liveStatus.append(chip);
    }
  }
  async function compareLive(id){
    if(!liveEnabled.checked){showLive('Comparação ao vivo desativada');return;}
    if(!selected||!state?.selectedBook){showLive('Comparação ao vivo · Selecione um PDF e uma planilha');return;}
    const request=++compareRequest;
    showLive('Comparando os totais…');
    try{
      const result=await api.compare($('arrec-mode').value,+$('arrec-month').value,state.selectedBook,selected);
      if(id!==generation||request!==compareRequest||!liveEnabled.checked||!dialog.open||run)return;
      liveResult=result;sendReview();
      const totals=result.items.filter(i=>['credito','repasses','receitas','total'].includes(i.id));
      showLive((result.source==='excel'?'Excel ao vivo':'Arquivo salvo')+(result.warning?' · '+result.warning:''),totals,
        totals.every(i=>i.status==='match')&&!result.warning?'good':'pending');
    }catch(e){if(id===generation)showLive('Conferência indisponível · '+e.message,[],'pending');}
  }
  liveEnabled.onchange=()=>{if(!liveEnabled.checked){++compareRequest;liveResult=null;reviewStampKey='';message('arrec-pdf-review',{reviewId:loadedReviewId,items:null});$('arrec-pdf-state').textContent='Comparação desativada';}try{localStorage.setItem('arrec-automation-compare',liveEnabled.checked?'on':'off');}catch{};void compareLive(generation);};
  setInterval(()=>{if(dialog.open&&!run&&selected&&liveEnabled.checked)void compareLive(generation);},15000);
  const money=n=>n===null||n===undefined?'—':(n/100).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
  const say=s=>{$('arrec-message').textContent=s;};
  const message=(type,extra={})=>frame.contentWindow?.postMessage({type,...extra},'*');
  const sendPdf=()=>{if(pdfBytes){loadedReviewId='';reviewStampKey='';activeReviewId=generation+':'+(++pdfRevision);message('arrec-pdf-data',{bytes:pdfBytes,reviewId:activeReviewId});}};
  const setStage=s=>{if($('arrec-run-stage'))$('arrec-run-stage').textContent=s;};
  window.addEventListener('message',e=>{
    if(e.source!==frame.contentWindow)return;
    if(e.data?.type==='arrec-pdf-ready')sendPdf();
    if(e.data?.type==='arrec-pdf-loaded'&&e.data.reviewId===activeReviewId&&!!activeReviewId){loadedReviewId=e.data.reviewId;sendReview();}
    if(e.data?.type==='arrec-pdf-review-located'&&e.data.reviewId===activeReviewId&&!!activeReviewId&&!run&&liveEnabled.checked){
      $('arrec-pdf-state').textContent=e.data.count+' / '+e.data.total+' selos · '+(liveResult?.source==='excel'?'Excel ao vivo':'arquivo salvo');
    }
  });
  frame.addEventListener('load',()=>message('arrec-pdf-ping'));
  months.forEach((m,i)=>$('arrec-month').add(new Option(m,String(i+1))));
  $('arrec-month').value=String(new Date().getMonth()+1);
  function resetUndo(){
    ++undoRequest;undoRecord=null;undoArmed=false;
    $('arrec-undo').disabled=true;$('arrec-undo').textContent='↶ Desfazer preenchimento';
    $('arrec-undo').title='Disponível após um preenchimento registrado nesta planilha.';
  }
  async function refreshUndo(){
    resetUndo();
    const request=undoRequest,book=state?.selectedBook;
    if(!book)return;
    try{
      const record=await api.undoStatus($('arrec-mode').value,+$('arrec-month').value,book);
      if(request!==undoRequest||!dialog.open)return;
      undoRecord=record;$('arrec-undo').disabled=!record||run;
      if(record)$('arrec-undo').title='Último preenchimento · '+record.sheet+' · '+record.count+' célula(s)';
    }catch(e){if(request===undoRequest)$('arrec-undo').title=e.message;}
  }
  function reset(){
    plan=null;selected='';pdfBytes=null;armed=false;liveResult=null;loadedReviewId='';reviewStampKey='';activeReviewId='';++compareRequest;message('arrec-pdf-clear');
    $('arrec-compare').hidden=true;$('arrec-empty').hidden=false;$('arrec-run').disabled=true;
    $('arrec-run').textContent='Preencher planilha';$('arrec-rows').replaceChildren();$('arrec-totals').replaceChildren();
    $('arrec-verification-totals').replaceChildren();
    $('arrec-verification').classList.remove('is-good','is-bad');$('arrec-verification').classList.add('is-pending');
    $('arrec-verification-icon').textContent='…';$('arrec-verification-title').textContent='Aguardando análise';
    $('arrec-verification-detail').textContent='Selecione um PDF para ver os valores. A execução abre o Excel e compara os totais exatamente antes de salvar.';
    setStage('ETAPA 1/3 · CONFERÊNCIA PRÉVIA');$('arrec-pdf-state').textContent='Aguardando execução';$('arrec-sheet-state').textContent='Aguardando execução';
    $('arrec-progress').value=0;$('arrec-log').replaceChildren();
    showLive(liveEnabled.checked?'Comparação ao vivo · Selecione um PDF e uma planilha':'Comparação ao vivo desativada');
  }
  function log(s){const li=document.createElement('li');li.textContent=s;$('arrec-log').append(li);}
  function busy(value){
    run=value;
    dialog.classList.toggle('is-running',value);
    $('arrec-run').setAttribute('aria-busy',String(value));
    for(const id of ['arrec-close','arrec-mode','arrec-month','arrec-book','arrec-root','arrec-reload','arrec-live-enabled'])$(id).disabled=value;
    $('arrec-undo').disabled=value||!undoRecord;
    sendCards();
  }
  function drawFiles(){
    sendCards();
  }
  async function load(book){
    const id=++generation;++fileRevision;resetUndo();reset();state=null;drawFiles();$('arrec-list-status').textContent='Buscando documentos…';say('Consultando pastas…');
    $('arrec-root').hidden=$('arrec-mode').value!=='test';
    try{
      const s=await api.list($('arrec-mode').value,+$('arrec-month').value,book||'');if(id!==generation)return;
      state=s;void refreshUndo();const selectBook=$('arrec-book');selectBook.replaceChildren(new Option('Selecione a planilha',''));
      s.books.forEach(b=>selectBook.add(new Option(b,b)));selectBook.value=s.selectedBook||'';
      $('arrec-folders').textContent='Planilhas: '+s.folders.books+'  |  PDFs: '+s.folders.pdfs;
      const pending=s.pdfs.filter(p=>p.cardState==='pending').length;
      $('arrec-list-status').textContent=!s.pdfsAvailable?'Pasta de PDFs indisponível.':s.pdfs.length+' documentos · '+pending+' pendentes';
      drawFiles();say(s.bookError||(!s.booksAvailable?'Pasta de planilhas indisponível.':s.selectedBook?'Selecione um PDF.':'Selecione a planilha mensal.'));
      const candidates=s.pdfs.filter(p=>['pendente','parcial','conferir','divergente-pdf'].includes(p.status));
      if(s.selectedBook&&candidates.length===1)await select(candidates[0].name);
    }catch(e){if(id===generation){say(e.message);$('arrec-list-status').textContent='Falha ao consultar as pastas.';}}
  }
  function cell(tr,s){const td=document.createElement('td');td.textContent=s;tr.append(td);return td;}
  function drawPlan(){
    $('arrec-empty').hidden=true;$('arrec-compare').hidden=false;
    $('arrec-sheet-title').textContent=plan.sheet+' · '+plan.date.split('-').reverse().join('/');
    $('arrec-sheet-state').textContent=plan.status==='preenchido'?'Planilha já preenchida':'Pronta para preencher';
    const rows=$('arrec-rows');rows.replaceChildren();
    for(const r of plan.rows){
      const tr=document.createElement('tr');tr.dataset.address=r.address;
      cell(tr,r.address);cell(tr,r.label);cell(tr,money(r.current));cell(tr,money(r.expected));cell(tr,r.conflict?'Divergente':r.current===r.expected?'✓':'Pendente');
      if(r.current===r.expected)tr.className='written';rows.append(tr);
    }
    const pdfDifferent=plan.status==='divergente-pdf';
    const totals=$('arrec-totals');totals.replaceChildren();
    for(const t of plan.totals){
      const line=document.createElement('div');line.className='arrec-total';line.dataset.address=t.address;
      const label=document.createElement('span');label.textContent=t.label+' · '+t.address;
      const cellConflict=!t.formula&&typeof t.current==='number'&&t.current!==0&&t.current!==(pdfDifferent?t.planned:t.expected);
      const val=document.createElement('span');
      val.textContent='PDF '+money(t.expected)+' | Soma prevista '+money(t.planned)+' | Célula '+money(t.current)+(t.id==='credito'?' · crédito':' · preservada');
      if(t.planned===t.expected&&!cellConflict){
        val.textContent+=' · '+(t.current===t.expected&&!t.formula?'✓ atual exato':'prévia exata · conferir no Excel');
        val.className=t.current===t.expected&&!t.formula?'arrec-good':'arrec-warn';
      } else {val.textContent+=' · divergente';val.className='arrec-bad';}
      line.append(label,val);totals.append(line);
    }
    const summary=$('arrec-verification'),pdfCloses=plan.totals.every(t=>t.planned===t.expected);
    const totalsCurrentExact=plan.totals.every(t=>t.current===t.expected&&!t.formula);
    summary.classList.toggle('is-good',plan.status==='preenchido'&&totalsCurrentExact);
    summary.classList.toggle('is-bad',plan.status==='divergente'||pdfDifferent);
    summary.classList.toggle('is-pending',!(plan.status==='preenchido'&&totalsCurrentExact)&&plan.status!=='divergente'&&!pdfDifferent);
    $('arrec-verification-icon').textContent=plan.status==='divergente'||pdfDifferent?'!':plan.status==='preenchido'&&totalsCurrentExact?'✓':'≈';
    $('arrec-verification-title').textContent=pdfDifferent?'Totais impressos divergem dos demonstrativos':plan.status==='divergente'?'Há divergência na planilha':
      plan.status==='preenchido'&&totalsCurrentExact?'Demonstrativos e totais conferidos':
      plan.status==='conferir'?'Prévia pronta · totais serão validados no Excel':
      plan.status==='preenchido'?'Demonstrativos preenchidos · totais aguardando confirmação exata':
      'Prévia pronta · valores serão conferidos antes de salvar';
    $('arrec-verification-detail').textContent=pdfDifferent
      ?'Os demonstrativos foram lidos normalmente. Compare a soma calculada com o total impresso abaixo. '+(plan.canTestTotals&&$('arrec-mode').value==='test'?'No ambiente de testes, você pode executar o preenchimento e conferir o recálculo no Excel.':'A gravação está bloqueada para este PDF.')
      :plan.status==='divergente'
      ?'Nenhuma célula será alterada. Confira os demonstrativos ou algum total já preenchido que divergiu. As fórmulas e o GR permanecem protegidos.'
      :plan.status==='preenchido'&&totalsCurrentExact
        ?'Os valores já estão preenchidos. Os quatro totais coincidem centavo por centavo.'
        :plan.status==='conferir'
          ?'O Excel será exibido para recalcular e conferir os totais sem alterar fórmulas ou GR.'
          :pdfCloses
            ?'A prévia fecha exatamente em centavos. Durante a execução, o Excel será exibido e os quatro totais serão conferidos novamente antes de salvar.'
            :'O total dos demonstrativos não confere. A execução ficará bloqueada.';
    const cards=$('arrec-verification-totals');cards.replaceChildren();
    for(const t of plan.totals){
      const cellConflict=!t.formula&&typeof t.current==='number'&&t.current!==0&&t.current!==t.expected;
      const forecastMatches=t.planned===t.expected,currentMatches=t.current===t.expected;
      const matches=forecastMatches&&currentMatches&&!t.formula;
      const card=document.createElement('div');card.className='arrec-check-card '+(matches?'is-good':forecastMatches?'is-pending':'is-bad');
      card.dataset.address=t.address;
      const title=document.createElement('small');title.textContent=t.id==='credito'?'Crédito':t.id==='repasses'?'Repasses':t.id==='receitas'?'Receitas':'Total geral';
      const compare=document.createElement('strong');compare.textContent=(forecastMatches?'PDF ':'! PDF ')+money(t.expected);
      const actual=document.createElement('span');
      actual.textContent=!forecastMatches?'Soma dos demonstrativos '+money(t.planned)+' · diferença '+money(t.expected-t.planned):matches?'✓ Valor atual exato':'Prévia '+money(t.planned)+' · validar no Excel';
      if(cellConflict){card.className='arrec-check-card is-bad';actual.textContent='Valor já preenchido diverge do PDF';}
      card.append(title,compare,actual);cards.append(card);
    }
    const testDivergence=pdfDifferent&&plan.canTestTotals&&$('arrec-mode').value==='test';
    const enabled=testDivergence||(['pendente','parcial'].includes(plan.status)&&plan.writes.length>0)||plan.status==='conferir';
    $('arrec-run').textContent=testDivergence?'Testar divergência no Excel':plan.status==='conferir'?(plan.writes.length?'Preencher e conferir totais':'Conferir totais no Excel'):'Preencher planilha';
    $('arrec-run').disabled=!enabled;$('arrec-progress').max=Math.max(1,plan.writes.length+plan.totals.length);$('arrec-progress').value=0;
    setStage(pdfDifferent?'PRÉVIA · TOTAIS DIVERGENTES':plan.status==='preenchido'&&totalsCurrentExact?'CONCLUÍDO · CONFERÊNCIA EXATA':'ETAPA 1/3 · CONFERÊNCIA PRÉVIA');
    say(pdfDifferent?'O PDF imprime totais diferentes da soma dos demonstrativos.':plan.status==='divergente'?'Há demonstrativos ou um total preenchido divergente. Confira os valores antes de preencher.':
      plan.status==='preenchido'&&totalsCurrentExact?'Demonstrativos e totais já conferidos exatamente.':
      plan.status==='preenchido'?'Os demonstrativos já estão preenchidos. Execute a conferência dos totais no Excel.':
      'Prévia pronta. O Excel será exibido e os totais serão conferidos centavo por centavo.');
  }
  async function select(name){
    if(run||!state)return;
    undoArmed=false;$('arrec-undo').textContent='↶ Desfazer preenchimento';
    const id=++generation;reset();selected=name;drawFiles();
    $('arrec-empty').hidden=true;$('arrec-compare').hidden=false;
    $('arrec-sheet-title').textContent='Planilha';
    say('Abrindo PDF…');
    const mode=$('arrec-mode').value,month=+$('arrec-month').value,book=state.selectedBook;
    const item=state.pdfs.find(p=>p.name===name);
    void compareLive(id);
    try{
      const bytes=await api.viewPdf(mode,month,name);if(id!==generation)return;
      pdfBytes=bytes;sendPdf();$('arrec-pdf-state').textContent='PDF carregado · aguardando marcas';
      if(!book||item?.status==='revisar'){
        $('arrec-sheet-title').textContent=book||'Selecione uma planilha';
        say(item?.error||'Selecione uma planilha para comparar.');return;
      }
      say('Analisando PDF e planilha…');
      const p=await api.prepare(mode,month,book,name);if(id!==generation)return;
      const verifiedBytes=await api.pdf(p.token);if(id!==generation)return;
      pdfBytes=verifiedBytes;sendPdf();
      plan=p;drawPlan();
    }catch(e){if(id===generation){plan=null;$('arrec-run').disabled=true;say(e.message);}}
  }
  $('arrec-launch').onclick=()=>{dialog.showModal();load();};
  $('arrec-close').onclick=()=>dialog.close();
  dialog.addEventListener('cancel',e=>{if(run)e.preventDefault();});
  dialog.addEventListener('close',()=>{++generation;resetUndo();reset();});
  $('arrec-mode').onchange=()=>load();$('arrec-month').onchange=()=>load();$('arrec-book').onchange=()=>load($('arrec-book').value);
  $('arrec-reload').onclick=()=>load(state?.selectedBook);
  $('arrec-root').onclick=async()=>{try{if(await api.chooseRoot())await load();}catch(e){say(e.message);}};
  api.onProgress(e=>{
    if(undoing){if(e.message){say(e.message);log(e.message);}return;}
    if(!run||!plan)return;
    say(e.message||'Processando…');if(e.message)log(e.message);
    if(e.stage==='backup'){setStage('ETAPA 1/3 · BACKUP ATUALIZADO');$('arrec-verification-title').textContent='Backup pronto · abrindo o Excel';}
    if(e.stage==='open'){setStage('ETAPA 2/3 · EXCEL ABERTO AO VIVO');$('arrec-sheet-state').textContent='Excel aberto · conferindo';}
    if(e.stage==='cell-start'){
      const active=[...$('arrec-rows').children].find(r=>r.dataset.address===e.address);
      if(active){active.className='writing';active.scrollIntoView({block:'nearest'});}
      $('arrec-sheet-state').textContent='Escrevendo '+e.address;
    }
    if(e.stage==='cell'){setStage('ETAPA 2/3 · PREENCHIMENTO AO VIVO');$('arrec-sheet-state').textContent='Preenchendo '+e.address;}
    if(e.stage==='totals-exact'){setStage('ETAPA 3/3 · TOTAIS EXATOS');$('arrec-verification-title').textContent='Quatro totais conferidos centavo por centavo';}
    if(e.stage==='totals-different'){setStage('ETAPA 3/3 · DIVERGÊNCIA CONFIRMADA');$('arrec-verification-title').textContent='Excel calculou valores diferentes dos impressos';}
    if(e.stage==='save'){setStage('ETAPA 3/3 · SALVANDO A PLANILHA ORIGINAL');$('arrec-sheet-state').textContent='Salvando pelo Excel';}
    if(e.stage==='cell'){
      if(e.kind==='credito'){
        const line=[...$('arrec-totals').children].find(r=>r.dataset.address===e.address);
        if(line){line.lastChild.textContent='PDF '+money(e.cents)+' · crédito preenchido ✓';line.lastChild.className='arrec-good';}
      }
      const row=[...$('arrec-rows').children].find(r=>r.dataset.address===e.address);
      if(row){row.children[2].textContent=money(e.cents);row.children[4].textContent='✓';row.className='written';row.scrollIntoView({block:'nearest'});}
      const target=e.kind==='credito'?plan.totals.find(t=>t.id==='credito'):plan.rows.find(r=>r.address===e.address);
      if(target){message('arrec-pdf-mark',{id:target.id,cents:e.cents,state:'copied'});$('arrec-pdf-state').textContent='Valores copiados ✓';}
      $('arrec-progress').value=Math.min($('arrec-progress').max,$('arrec-progress').value+1);
    }
    if(e.stage==='total'){
      const total=plan.totals.find(t=>t.address===e.address);
      if(!total||e.expected!==total.expected)return;
      if(e.cents!==total.expected){
        const line=[...$('arrec-totals').children].find(r=>r.dataset.address===e.address);
        if(line){line.lastChild.textContent='PDF '+money(total.expected)+' | Excel '+money(e.cents)+' · ≠ Divergente';line.lastChild.className='arrec-bad';}
        const card=[...$('arrec-verification-totals').children].find(n=>n.dataset.address===e.address);
        if(card){card.className='arrec-check-card is-bad';card.lastChild.textContent='Excel '+money(e.cents)+' · PDF '+money(total.expected)+' · ≠';}
        message('arrec-pdf-mark',{id:total.id,cents:total.expected,state:'different',description:'Total impresso '+money(total.expected)+' · Excel '+money(e.cents)});
        return;
      }
      const line=[...$('arrec-totals').children].find(r=>r.dataset.address===e.address);
      if(line){
        line.lastChild.textContent='PDF '+money(total.expected)+' | Excel '+money(e.cents)+' · ✓ Exato';
        line.lastChild.className='arrec-good';
      }
      const card=[...$('arrec-verification-totals').children].find(node=>node.dataset.address===e.address);
      if(card){card.className='arrec-check-card is-good';card.lastChild.textContent='Excel '+money(e.cents)+' · PDF '+money(e.expected)+' · ✓ Exato';}
      message('arrec-pdf-mark',{id:total.id,cents:e.cents,state:'verified'});
      $('arrec-pdf-state').textContent='Totais exatos ✓';
      $('arrec-progress').value=Math.min($('arrec-progress').max,$('arrec-progress').value+1);
      $('arrec-verification-title').textContent='Totais comparados diretamente no Excel';
      $('arrec-verification-detail').textContent='Comparação exata, sem tolerância de centavos. Fórmulas e GR permanecem intactos.';
    }
  });
  $('arrec-undo').onclick=async()=>{
    if(run||!undoRecord||!state?.selectedBook)return;
    if(!undoArmed){
      undoArmed=true;$('arrec-undo').textContent='Confirmar desfazer';
      say('Confirme para restaurar as '+undoRecord.count+' células do último preenchimento em '+state.selectedBook+'. Alterações posteriores nessas células impedirão a operação.');
      return;
    }
    const record=undoRecord,book=state.selectedBook,mode=$('arrec-mode').value,month=+$('arrec-month').value;
    undoArmed=false;undoing=true;busy(true);$('arrec-run').disabled=true;
    $('arrec-undo').textContent='Desfazendo…';
    try{
      const result=await api.undo(mode,month,book,record.name);
      busy(false);undoing=false;
      await load(book);
      const detail=result.marked===false?' Confira o registro de desfazer antes de repetir.':'';
      say('✓ Preenchimento desfeito e planilha salva. Backup em '+result.backup+'.'+detail);
      log('Preenchimento desfeito. Backup: '+result.backup);
    }catch(e){
      busy(false);undoing=false;
      say('Não foi possível desfazer. '+e.message);log(e.message);
      void refreshUndo();
    }
  };
  $('arrec-run').onclick=async()=>{
    const testTotals=plan?.canTestTotals&&plan.status==='divergente-pdf'&&$('arrec-mode').value==='test';
    if(run||!plan||(!plan.writes.length&&plan.status!=='conferir'&&!testTotals))return;
    if(!armed){
      armed=true;
      const checkingOnly=plan.status==='conferir'&&!plan.writes.length;
      $('arrec-run').textContent=testTotals?'Confirmar teste com divergência':checkingOnly?'Confirmar conferência':'Confirmar gravação';
      say(testTotals?'Este teste salvará os demonstrativos na planilha de testes e mostrará os totais calculados ao lado dos impressos. Confirme para continuar.':checkingOnly?'Confirme para usar a planilha selecionada, recalcular e conferir os totais no Excel.':
        'Confirme para preencher ao vivo a planilha selecionada, mesmo se ela já estiver aberta. Salve alterações pendentes antes de continuar.');
      return;
    }
    busy(true);$('arrec-run').disabled=true;armed=false;
    try{
      const result=await api.run(plan.token,!!testTotals);
      say((result.testTotals?'Teste salvo com divergência nos totais do PDF. Backup em ':'✓ Planilha salva. Backup em ')+result.backup+(result.undoAvailable===false?' · Desfazer indisponível para esta execução.':''));log('Backup: '+result.backup);
      $('arrec-verification').classList.remove('is-pending','is-bad');$('arrec-verification').classList.add('is-good');
      $('arrec-verification-icon').textContent='✓';$('arrec-verification-title').textContent='Planilha salva · somas conferidas';
      $('arrec-verification-detail').textContent='A planilha original foi salva pelo Excel. Os quatro totais coincidem com o PDF centavo por centavo. Fórmulas e GR foram preservados. Último backup em '+result.backup;
      if(result.testTotals){
        $('arrec-verification').classList.remove('is-good');$('arrec-verification').classList.add('is-bad');
        $('arrec-verification-icon').textContent='!';$('arrec-verification-title').textContent='Teste salvo · totais do PDF divergentes';
        $('arrec-verification-detail').textContent='O Excel calculou os totais e sinalizou os valores impressos divergentes. Backup em '+result.backup;
      }
      $('arrec-progress').value=$('arrec-progress').max;$('arrec-run').textContent='Concluído';
      setStage(result.testTotals?'CONCLUÍDO · DIVERGÊNCIA IDENTIFICADA':'CONCLUÍDO · TOTAIS EXATOS');$('arrec-sheet-state').textContent='Salvo e conferido';$('arrec-pdf-state').textContent=result.testTotals?'Totais divergentes ≠':'Valores marcados ✓';
      plan=null;busy(false);void refreshUndo();
      const book=state.selectedBook;
      // Refresh status without discarding the completed activity report.
      try {
        const fresh=await api.list($('arrec-mode').value,+$('arrec-month').value,book);
        if(fresh.selectedBook===book){state=fresh;drawFiles();}
      } catch {log('Planilha salva. Atualize a lista para consultar o novo estado.');}
    }catch(e){
      // Discard visual progress on failure. The writer reports if saving already started.
      const checkingOnly=plan?.status==='conferir'&&!plan.writes.length;
      if(!e.message.includes('O salvamento foi iniciado.'))message('arrec-pdf-unmark');
      if(plan)drawPlan();
      $('arrec-verification').classList.remove('is-good','is-pending');$('arrec-verification').classList.add('is-bad');
      $('arrec-verification-icon').textContent='!';$('arrec-verification-title').textContent=checkingOnly?'Conferência interrompida':'Gravação não concluída';
      $('arrec-verification-detail').textContent=e.message;
      say(e.message);log(e.message);plan=null;busy(false);
      $('arrec-run').textContent='Atualize a prévia';$('arrec-run').disabled=true;
    }
  };
})();
