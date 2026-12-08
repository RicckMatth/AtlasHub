const {contextBridge, ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('atlas',{getConfig:()=>ipcRenderer.invoke('config'),chooseFolder:()=>ipcRenderer.invoke('choose-folder'),listFiles:(folders)=>ipcRenderer.invoke('files',folders),openFile:(file)=>ipcRenderer.invoke('open-file',file),runAutomation:(payload)=>ipcRenderer.invoke('run-automation',payload)});
