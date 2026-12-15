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
    cancel(entry);entry.guideSignature=null;entry.currentGuide=null;entry.lastCopiedKey=null;
  }
  function update(entry,interaction){
    if(!interaction||entry.state?.status!=='matched'||
      normalize(interaction.workbook)!==normalize(entry.settings.workbook)||
      interaction.sheet!==entry.state.sheet){reset(entry);return;}
    const pair=entry.pairs[entry.state.index],gross=pair?.grossGuidance;
    const focus=interaction.target?'investment':
      interaction.investmentRow>0?(interaction.scrollRow>=interaction.investmentRow-12?'investment':'current'):null;
    const guide={index:entry.state.index,focus,target:Boolean(interaction.target),highlight:Boolean(interaction.target&&gross),gross:interaction.target?gross||null:null};
    const signature=JSON.stringify([entry.state.index,focus,guide.target,guide.highlight,guide.gross]);
    if(signature!==entry.guideSignature){
      entry.guideSignature=signature;entry.currentGuide=guide;send(entry,'account-viewer-guide',guide);
    }
    const key=JSON.stringify([entry.settings.pdf,interaction.workbook,interaction.sheet,interaction.row,interaction.column,entry.state.index]);
    if(entry.selectionGuideKey!==key){cancel(entry);entry.lastCopiedKey=null;entry.selectionGuideKey=key;}
    if(!interaction.target){cancel(entry);return;}
    entry.lastInteraction=interaction;
    if(!interaction.foreground||!gross||entry.autoCopy===false){cancel(entry);return;}
    if(entry.pendingGuideKey===key||entry.lastCopiedKey===key)return;
    cancel(entry);entry.pendingGuideKey=key;
    entry.guidanceTimer=setTimer(()=>{
      entry.guidanceTimer=null;entry.pendingGuideKey=null;
      const latest=entry.lastInteraction;
      if(entry.win.isDestroyed()||entry.autoCopy===false||entry.state?.status!=='matched'||
        !latest?.target||!latest.foreground||now()-latest.at>1200||entry.selectionGuideKey!==key||
        normalize(latest.workbook)!==normalize(entry.settings.workbook)||latest.sheet!==entry.state.sheet)return;
      try{
        writeClipboard(gross.raw);entry.lastCopiedKey=key;
        send(entry,'account-viewer-copied',{label:'Rendimento bruto copiado para a área de transferência',value:gross.raw});
      }catch{send(entry,'account-viewer-copied',{error:true,label:'Não foi possível copiar o rendimento bruto.'});}
    },2000);
  }
  return {update,reset,cancel};
}
module.exports={createGuidance};
