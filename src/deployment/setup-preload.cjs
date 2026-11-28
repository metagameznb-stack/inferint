'use strict';
const {contextBridge,ipcRenderer}=require('electron');
const allowed=new Set(['information','choose','preview','install','status','cancel','rollback','launch']);
contextBridge.exposeInMainWorld('deployment',{call:(method,value)=>{if(!allowed.has(method))throw Error('Unsupported installer action');return ipcRenderer.invoke('deployment-setup:'+method,value);}});
