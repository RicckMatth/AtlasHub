const BALANCE_TOLERANCE_CENTS=10;
function matchesBalance(pdfValue,excelValue){
  if(!Number.isFinite(pdfValue)||!Number.isFinite(excelValue))return null;
  const pdfCents=Math.round(pdfValue*100),excelCents=Math.round(excelValue*100);
  if(!Number.isSafeInteger(pdfCents)||!Number.isSafeInteger(excelCents))return null;
  return Math.abs(pdfCents-excelCents)<=BALANCE_TOLERANCE_CENTS;
}
// Resolve a section from real Excel coordinates. Selection changes take precedence over scrolling.
function sectionFocus(event,previous){
  if(event.target)return 'investment';
  const section=Number(event.investmentRow)||0,current=Number(event.currentRow)||1;
  if(!section)return null;
  const row=Number(event.row)||0,col=Number(event.column)||0,top=Number(event.scrollRow)||0;
  const count=Math.max(1,Number(event.visibleRows)||24),bottom=top+count-1;
  const changed=!previous||row!==previous.row||col!==previous.column;
  const selectedSection=()=>row>=section?'investment':row>=current?'current':null;
  if(changed&&row>=top&&row<=bottom&&row>=current&&col>0)return selectedSection();
  if(previous&&top!==previous.scrollRow){
    if(top>previous.scrollRow)return bottom>=section?'investment':'current';
    return top+Math.floor(count/2)>=section?'investment':'current';
  }
  if(row>=top&&row<=bottom&&row>=current&&col>0)return selectedSection();
  if(top>0)return top+Math.floor(count/2)>=section?'investment':'current';
  return null;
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
    cancel(entry);entry.guideSignature=null;entry.currentGuide=null;entry.lastCopiedKey=null;entry.selectionGuideKey=null;entry.armedGuideKey=null;entry.focusInteraction=null;
  }
  function update(entry,interaction){
    if(!interaction||entry.state?.status!=='matched'||
      normalize(interaction.workbook)!==normalize(entry.settings.workbook)||
      interaction.sheet!==entry.state.sheet){reset(entry);return;}
    const pair=entry.pairs[entry.state.index],gross=pair?.grossGuidance;
    const focus=sectionFocus(interaction,entry.focusInteraction);
    entry.focusInteraction={row:interaction.row,column:interaction.column,scrollRow:interaction.scrollRow};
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
module.exports={createGuidance,matchesBalance,sectionFocus};
