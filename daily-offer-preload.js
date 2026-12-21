const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('dailyOffer',{
  details:()=>ipcRenderer.invoke('daily-offer-details'),
  decide:choice=>ipcRenderer.send('daily-offer-action',choice)
});
