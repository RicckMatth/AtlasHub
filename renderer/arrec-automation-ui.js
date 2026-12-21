(()=>{
  const api=window.arrecAutomation,$=id=>document.getElementById(id);
  if(!api||!$('arrec-dialog'))return;
  const dialog=$('arrec-dialog'),frame=$('arrec-pdf-frame'),months=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  const statuses={preenchido:'✓ Preenchido',pendente:'Pendente',parcial:'Parcial',conferir:'Conferir recálculo',divergente:'Divergente',revisar:'Revisar','sem-planilha':'Sem planilha'};
  let state=null,plan=null,selected='',generation=0,run=false,pdfBytes=null,armed=false;
  const money=n=>n===null||n===undefined?'—':(n/100).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
  const say=s=>{$('arrec-message').textContent=s;};
  const message=(type,extra={})=>frame.contentWindow?.postMessage({type,...extra},'*');
  const sendPdf=()=>{if(pdfBytes)message('arrec-pdf-data',{bytes:pdfBytes});};
  window.addEventListener('message',e=>{if(e.source===frame.contentWindow&&e.data?.type==='arrec-pdf-ready')sendPdf();});
  frame.addEventListener('load',()=>message('arrec-pdf-ping'));
  months.forEach((m,i)=>$('arrec-month').add(new Option(m,String(i+1))));
  $('arrec-month').value=String(new Date().getMonth()+1);
  function reset(){
    plan=null;selected='';pdfBytes=null;armed=false;message('arrec-pdf-clear');
    $('arrec-compare').hidden=true;$('arrec-empty').hidden=false;$('arrec-run').disabled=true;
    $('arrec-run').textContent='Preencher planilha';$('arrec-rows').replaceChildren();$('arrec-totals').replaceChildren();
    $('arrec-verification-totals').replaceChildren();
    $('arrec-verification').classList.remove('is-good','is-bad');$('arrec-verification').classList.add('is-pending');
    $('arrec-verification-icon').textContent='…';$('arrec-verification-title').textContent='Aguardando análise';
    $('arrec-verification-detail').textContent='Selecione um PDF e uma planilha para conferir os totais antes de gravar.';
    $('arrec-progress').value=0;$('arrec-log').replaceChildren();
  }
  function log(s){const li=document.createElement('li');li.textContent=s;$('arrec-log').append(li);}
  function busy(value){
    run=value;
    dialog.classList.toggle('is-running',value);
    $('arrec-run').setAttribute('aria-busy',String(value));
    for(const id of ['arrec-close','arrec-mode','arrec-month','arrec-book','arrec-root','arrec-reload'])$(id).disabled=value;
    $('arrec-pdfs').querySelectorAll('button').forEach(b=>b.disabled=value);
  }
  function drawFiles(){
    const wrap=$('arrec-pdfs');wrap.replaceChildren();
    for(const pdf of state?.pdfs||[]){
      const b=document.createElement('button');b.className='arrec-file';b.type='button';b.setAttribute('aria-pressed',String(selected===pdf.name));
      const title=document.createElement('b');title.textContent=pdf.name;
      const sub=document.createElement('small');sub.textContent=(pdf.date?pdf.date.split('-').reverse().join('/')+' · ':'')+(statuses[pdf.status]||pdf.status);
      b.append(title,sub);if(pdf.error){const err=document.createElement('small');err.textContent=pdf.error;b.append(err);}
      b.disabled=run;b.onclick=()=>select(pdf.name);wrap.append(b);
    }
  }
  async function load(book){
    const id=++generation;reset();state=null;drawFiles();$('arrec-list-status').textContent='Buscando documentos…';say('Consultando pastas…');
    $('arrec-root').hidden=$('arrec-mode').value!=='test';
    try{
      const s=await api.list($('arrec-mode').value,+$('arrec-month').value,book||'');if(id!==generation)return;
      state=s;const selectBook=$('arrec-book');selectBook.replaceChildren(new Option('Selecione a planilha',''));
      s.books.forEach(b=>selectBook.add(new Option(b,b)));selectBook.value=s.selectedBook||'';
      $('arrec-folders').textContent='Planilhas: '+s.folders.books+'  |  PDFs: '+s.folders.pdfs;
      const pending=s.pdfs.filter(p=>['pendente','parcial','conferir'].includes(p.status)).length;
      $('arrec-list-status').textContent=!s.pdfsAvailable?'Pasta de PDFs indisponível.':s.pdfs.length+' documento(s) · '+pending+' pendente(s).';
      drawFiles();say(s.bookError||(!s.booksAvailable?'Pasta de planilhas indisponível.':s.selectedBook?'Selecione um PDF.':'Selecione a planilha mensal.'));
      const candidates=s.pdfs.filter(p=>['pendente','parcial','conferir'].includes(p.status));
      if(s.selectedBook&&candidates.length===1)await select(candidates[0].name);
    }catch(e){if(id===generation){say(e.message);$('arrec-list-status').textContent='Falha ao consultar as pastas.';}}
  }
  function cell(tr,s){const td=document.createElement('td');td.textContent=s;tr.append(td);return td;}
  function drawPlan(){
    $('arrec-empty').hidden=true;$('arrec-compare').hidden=false;
    $('arrec-sheet-title').textContent=plan.sheet+' · '+plan.date.split('-').reverse().join('/');
    const rows=$('arrec-rows');rows.replaceChildren();
    for(const r of plan.rows){
      const tr=document.createElement('tr');tr.dataset.address=r.address;
      cell(tr,r.address);cell(tr,r.label);cell(tr,money(r.current));cell(tr,money(r.expected));cell(tr,r.conflict?'Divergente':r.current===r.expected?'✓':'Pendente');
      if(r.current===r.expected)tr.className='written';rows.append(tr);
    }
    const totals=$('arrec-totals');totals.replaceChildren();
    for(const t of plan.totals){
      const line=document.createElement('div');line.className='arrec-total';line.dataset.address=t.address;
      const label=document.createElement('span');label.textContent=t.label+' · '+t.address;
      const val=document.createElement('span');val.textContent='PDF '+money(t.expected)+' | Soma prevista '+money(t.planned)+' | Célula '+money(t.current);
      if(t.current===t.expected){val.textContent+=' =';val.className='arrec-good';}
      else if(plan.status==='divergente'){val.textContent+=' · conferir total';val.className='arrec-bad';}
      line.append(label,val);totals.append(line);
    }
    const summary=$('arrec-verification'),pdfCloses=plan.totals.every(t=>t.planned===t.expected),
      exact=plan.totals.filter(t=>t.current===t.expected).length;
    summary.classList.toggle('is-good',plan.status==='preenchido');
    summary.classList.toggle('is-bad',plan.status==='divergente');
    summary.classList.toggle('is-pending',plan.status!=='preenchido'&&plan.status!=='divergente');
    $('arrec-verification-icon').textContent=plan.status==='divergente'?'!':plan.status==='preenchido'?'✓':'≈';
    $('arrec-verification-title').textContent=plan.status==='divergente'?'Há divergência na planilha':
      plan.status==='preenchido'?'Totais conferidos com o PDF':
      'PDF confere · planilha aguardando preenchimento';
    $('arrec-verification-detail').textContent=plan.status==='divergente'
      ?'Nenhuma célula será alterada. Confira os totais sinalizados e preserve as fórmulas existentes.'
      :plan.status==='preenchido'
        ?'Os quatro totais do Excel são iguais aos do PDF, sem diferença de centavos.'
        :plan.status==='conferir'
          ?'O PDF fecha. O Excel será recalculado e os quatro totais serão validados antes de salvar.'
          :pdfCloses
            ?'A soma dos demonstrativos do PDF fecha. Os totais do Excel serão conferidos após o preenchimento, antes de salvar.'
            :'O total dos demonstrativos não confere. A execução ficará bloqueada.';
    const cards=$('arrec-verification-totals');cards.replaceChildren();
    for(const t of plan.totals){
      const card=document.createElement('div');card.className='arrec-check-card '+(t.current===t.expected?'is-good':plan.status==='divergente'?'is-bad':'is-pending');
      card.dataset.address=t.address;
      const title=document.createElement('small');title.textContent=t.id==='credito'?'Crédito':t.id==='repasses'?'Repasses':t.id==='receitas'?'Receitas':'Total geral';
      const compare=document.createElement('strong');compare.textContent=(t.planned===t.expected?'✓ ':'! ')+'PDF '+money(t.expected);
      const actual=document.createElement('span');actual.textContent='Célula '+money(t.current);
      card.append(title,compare,actual);cards.append(card);
    }
    const enabled=(['pendente','parcial'].includes(plan.status)&&plan.writes.length>0)||plan.status==='conferir';
    $('arrec-run').textContent=plan.status==='conferir'?'Conferir totais no Excel':'Preencher planilha';
    $('arrec-run').disabled=!enabled;$('arrec-progress').max=Math.max(1,plan.writes.length);$('arrec-progress').value=0;
    say(plan.status==='divergente'?'Há valores ou totais divergentes. Confira as células indicadas antes de preencher.':plan.status==='preenchido'?'Demonstrativos e totais conferidos.':'Prévia pronta. Os totais serão conferidos após o recálculo. GR e fórmulas serão preservados.');
  }
  async function select(name){
    if(run||!state)return;
    const id=++generation;reset();selected=name;drawFiles();
    $('arrec-empty').hidden=true;$('arrec-compare').hidden=false;
    $('arrec-sheet-title').textContent='Planilha';
    say('Abrindo PDF…');
    const mode=$('arrec-mode').value,month=+$('arrec-month').value,book=state.selectedBook;
    const item=state.pdfs.find(p=>p.name===name);
    try{
      const bytes=await api.viewPdf(mode,month,name);if(id!==generation)return;
      pdfBytes=bytes;sendPdf();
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
  dialog.addEventListener('close',()=>{++generation;reset();});
  $('arrec-mode').onchange=()=>load();$('arrec-month').onchange=()=>load();$('arrec-book').onchange=()=>load($('arrec-book').value);
  $('arrec-reload').onclick=()=>load(state?.selectedBook);
  $('arrec-root').onclick=async()=>{try{if(await api.chooseRoot())await load();}catch(e){say(e.message);}};
  api.onProgress(e=>{
    if(!run||!plan)return;
    say(e.message||'Processando…');if(e.message)log(e.message);
    if(e.stage==='cell'){
      const row=[...$('arrec-rows').children].find(r=>r.dataset.address===e.address);
      if(row){row.children[2].textContent=money(e.cents);row.children[4].textContent='✓';row.className='written';row.scrollIntoView({block:'nearest'});}
      $('arrec-progress').value=Math.min($('arrec-progress').max,$('arrec-progress').value+1);
    }
    if(e.stage==='total'){
      const line=[...$('arrec-totals').children].find(r=>r.dataset.address===e.address);
      if(line){
        const total=plan.totals.find(t=>t.address===e.address);
        line.lastChild.textContent='PDF '+money(total.expected)+' | Célula '+money(e.cents)+' = ✓ Conferido';
        line.lastChild.className='arrec-good';
      }
      const card=[...$('arrec-verification-totals').children].find(node=>node.dataset.address===e.address);
      if(card){card.className='arrec-check-card is-good';card.lastChild.textContent='Célula '+money(e.cents)+' · ✓ Conferido';}
      $('arrec-verification-title').textContent='Conferindo os quatro totais no Excel';
      $('arrec-verification-detail').textContent='A gravação só será concluída se crédito, repasses, receitas e total geral coincidirem com o PDF.';
    }
  });
  $('arrec-run').onclick=async()=>{
    if(run||!plan||(!plan.writes.length&&plan.status!=='conferir'))return;
    if(!armed){
      armed=true;
      const checkingOnly=plan.status==='conferir';
      $('arrec-run').textContent=checkingOnly?'Confirmar conferência':'Confirmar gravação';
      say(checkingOnly?'Confirme para recalcular e conferir os totais sem alterar os demonstrativos. Feche a planilha no Excel antes de continuar.':
        'Confirme para preencher os demonstrativos e conferir os totais. Feche a planilha no Excel antes de continuar.');
      return;
    }
    busy(true);$('arrec-run').disabled=true;armed=false;
    try{
      const result=await api.run(plan.token);
      say('✓ Planilha salva. Backup em '+result.backup);log('Backup: '+result.backup);
      $('arrec-verification').classList.remove('is-pending','is-bad');$('arrec-verification').classList.add('is-good');
      $('arrec-verification-icon').textContent='✓';$('arrec-verification-title').textContent='Planilha salva · quatro totais conferidos';
      $('arrec-verification-detail').textContent='O valor do crédito, repasses, receitas e total geral bateu exatamente com o PDF. Backup criado em '+result.backup;
      $('arrec-progress').value=$('arrec-progress').max;$('arrec-run').textContent='Concluído';
      plan=null;busy(false);
      const book=state.selectedBook;
      // Refresh status without discarding the completed activity report.
      try {
        const fresh=await api.list($('arrec-mode').value,+$('arrec-month').value,book);
        if(fresh.selectedBook===book){state=fresh;drawFiles();}
      } catch {log('Planilha salva. Atualize a lista para consultar o novo estado.');}
    }catch(e){
      // The Excel writer works on a temporary copy. Discard its visual progress on failure.
      const checkingOnly=plan?.status==='conferir';
      if(plan)drawPlan();
      $('arrec-verification').classList.remove('is-good','is-pending');$('arrec-verification').classList.add('is-bad');
      $('arrec-verification-icon').textContent='!';$('arrec-verification-title').textContent=checkingOnly?'Conferência interrompida · totais não confirmados':'Gravação cancelada · totais não confirmados';
      $('arrec-verification-detail').textContent=e.message;
      say(e.message);log(e.message);plan=null;busy(false);
      $('arrec-run').textContent='Atualize a prévia';$('arrec-run').disabled=true;
    }
  };
})();
