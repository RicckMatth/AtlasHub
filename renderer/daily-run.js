(() => {
  const el=id=>document.getElementById(id);
  const stages=['prepare','move','analyze','merge'];
  let output='';
  function show(state){
    const modal=el('dailyRun'),finished=state.stage==='complete',failed=state.stage==='error';
    const wasHidden=modal.hidden;modal.hidden=false;
    if(wasHidden)modal.querySelector('.daily-run-card').setAttribute('tabindex','-1');
    if(wasHidden)modal.querySelector('.daily-run-card').focus();
    modal.classList.toggle('is-failed',failed);
    modal.classList.toggle('is-complete',finished);
    el('dailyRunTitle').textContent=finished?'Extratos organizados':failed?'Rotina interrompida':'Organizando extratos';
    el('dailyRunIcon').textContent=finished?'✓':failed?'!':'⇄';
    el('dailyRunMessage').textContent=state.message+(state.stage==='move'&&Number.isFinite(state.done)?' · '+state.done+' de '+state.total:'');
    const current=finished?stages.length:stages.indexOf(state.stage);
    const failedAfterMove=failed&&state.moved>0;
    [...el('dailyRunSteps').children].forEach((item,index)=>{
      item.classList.toggle('done',finished||(!failed&&index<current)||(failedAfterMove&&index<2));
      item.classList.toggle('current',!finished&&!failed&&index===current);
    });
    el('dailyRunTrack').hidden=finished||failed;
    el('dailyRunReport').hidden=!(finished||failed);
    el('dailyRunActions').hidden=!(finished||failed);
    el('dailyRunOpen').hidden=!finished;
    output=finished?state.output:'';
    if(finished||failed){
      const report=el('dailyRunReport');report.replaceChildren();
      const rows=[['Originais movidos',String(state.moved||0)+' de '+state.total],['Pasta dos originais',state.sourceFolder||'Não criada']];
      if(finished)rows.push(['PDF unificado',state.output],['Pares unidos',String(state.pairs)],['Contas somente com corrente',String(state.currentOnly||0)]);
      for(const item of state.blocked||[]){
        rows.push([item.moved?'Movido para BLOQUEIO':'Falha ao mover para BLOQUEIO',
          item.name+' · '+(item.moved?item.destination+' · '+item.reason:item.error)]);
      }
      for(const [label,value] of rows){
        const row=document.createElement('div'),title=document.createElement('small'),text=document.createElement('strong');
        title.textContent=label;text.textContent=value;row.append(title,text);report.append(row);
      }
      el('dailyRunClose').focus();
    }
  }
  el('dailyRunClose').onclick=()=>{el('dailyRun').hidden=true;output='';};
  el('dailyRunOpen').onclick=async()=>{if(output)try{await window.atlas.openGeneratedPdf(output);}catch(error){el('dailyRunMessage').textContent=error.message;}};
  window.atlas.onDailyBankEmptyFolders(token=>{
    void window.atlas.confirmDeleteEmptyDailyFolders(token).then(report=>{
      const count=report.deleted?.length||0;
      if(count)el('dailyRunMessage').textContent=count+' pasta(s) de origem vazia(s) removida(s).';
      else if(report.kept?.length)el('dailyRunMessage').textContent=report.kept.length+' pasta(s) vazia(s) mantida(s).';
      if(report.failed?.length)el('dailyRunMessage').textContent='Algumas pastas não puderam ser removidas porque mudaram ou receberam arquivos.';
    }).catch(error=>{el('dailyRunMessage').textContent='Não foi possível confirmar a remoção das pastas vazias: '+error.message;});
  });
  window.atlas.onDailyBankPipeline(show);
})();
