const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('dailyOffer',{
  decide:choice=>ipcRenderer.send('daily-offer-action',choice)
});
