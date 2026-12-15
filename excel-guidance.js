const BALANCE_TOLERANCE_CENTS=10;
function matchesBalance(pdfValue,excelValue){
  if(!Number.isFinite(pdfValue)||!Number.isFinite(excelValue))return null;
  const pdfCents=Math.round(pdfValue*100),excelCents=Math.round(excelValue*100);
  if(!Number.isSafeInteger(pdfCents)||!Number.isSafeInteger(excelCents))return null;
  return Math.abs(pdfCents-excelCents)<=BALANCE_TOLERANCE_CENTS;
}
// Coordinates the local Excel selection with the matching PDF. No Excel cells are modified.
function createGuidance({writeClipboard,now=Date.now,setTimer=setTimeout,clearTimer=clearTimeout}){
  const normalize=file=>String(file||'').replace(/\\/g,'/').toLowerCase();
  function cancel(entry){
    if(entry.guidanceTimer){clearTimer(entry.guidanceTimer);entry.guidanceTimer=null;}
    entry.pendingGuideKey=null;
  }
  function send(entry,channel,data){
    if(!entry.win.isDestroyed())entry.win.webContents.send(channel,data);
  }
  function reset(entry){
    cancel(entry);entry.guideSignature=null;entry.currentGuide=null;entry.lastCopiedKey=null;entry.selectionGuideKey=null;entry.armedGuideKey=null;
  }
  function update(entry,interaction){
    if(!interaction||entry.state?.status!=='matched'||
      normalize(interaction.workbook)!==normalize(entry.settings.workbook)||
      interaction.sheet!==entry.state.sheet){reset(entry);return;}
    const pair=entry.pairs[entry.state.index],gross=pair?.grossGuidance;
    const focus=interaction.target?'investment':
      interaction.investmentRow>0?(interaction.scrollRow>=interaction.investmentRow-12?'investment':'current'):null;
    const balance=typeof interaction.balance==='number'&&Number.isFinite(interaction.balance)?{value:interaction.balance,address:interaction.balanceAddress||''}:null;
    const guide={index:entry.state.index,focus,focusContext:[interaction.row,interaction.column,interaction.scrollRow],
      target:Boolean(interaction.target),highlight:Boolean(interaction.target&&gross),gross:interaction.target?gross||null:null,
      balance,balances:(pair?.balanceGuidance||[]).map(item=>({...item,matches:matchesBalance(item.value,balance?.value)}))};
    const signature=JSON.stringify(guide);
    if(signature!==entry.guideSignature){
      entry.guideSignature=signature;entry.currentGuide=guide;send(entry,'account-viewer-guide',guide);
    }
    const key=JSON.stringify([entry.settings.pdf,interaction.workbook,interaction.sheet,interaction.row,interaction.column,entry.state.index]);
    if(entry.selectionGuideKey!==key){
      const hadSelection=Boolean(entry.selectionGuideKey);
      cancel(entry);entry.lastCopiedKey=null;entry.selectionGuideKey=key;
      entry.armedGuideKey=hadSelection&&interaction.target?key:null;
    }
    if(!interaction.target){cancel(entry);entry.armedGuideKey=null;return;}
    entry.lastInteraction=interaction;
    if(!interaction.foreground||!gross||entry.autoCopy===false){cancel(entry);return;}
    if(entry.armedGuideKey!==key||entry.lastCopiedKey===key||entry.win.isDestroyed())return;
    try{
      writeClipboard(gross.raw);entry.lastCopiedKey=key;
      send(entry,'account-viewer-copied',{label:'Rendimento bruto copiado',value:gross.raw,index:entry.state.index});
    }catch{send(entry,'account-viewer-copied',{error:true,label:'Não foi possível copiar o rendimento bruto.',index:entry.state.index});}
  }
  return {update,reset,cancel};
}
module.exports={createGuidance,matchesBalance};
