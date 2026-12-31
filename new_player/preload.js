const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('yunx', {
  storeGet: () => ipcRenderer.invoke('store:get'),
  storeSet: (patch) => ipcRenderer.invoke('store:set', patch),
  dialogFolders: () => ipcRenderer.invoke('dialog:folders'),
  dialogFiles: () => ipcRenderer.invoke('dialog:files'),
  dialogLrc: () => ipcRenderer.invoke('dialog:lrc'),
  scanLibrary: (folders) => ipcRenderer.invoke('library:scan', folders),
  audioPrepare: (song) => ipcRenderer.invoke('audio:prepare', song),
    searchLRCLIB: (q) => ipcRenderer.invoke('lyrics:searchLRCLIB', q),
    searchKugou: (q) => ipcRenderer.invoke('lyrics:searchKugou', q),
    searchNetease: (q) => ipcRenderer.invoke('lyrics:searchNetease', q),
    searchQQ: (q) => ipcRenderer.invoke('lyrics:searchQQ', q),
    lyricsAutoMatch: (song, ai) => ipcRenderer.invoke('lyrics:autoMatch', { song, ai }),
  getLyrics: (key) => ipcRenderer.invoke('lyrics:get', key),
  saveLyrics: (key, text) => ipcRenderer.invoke('lyrics:save', { key, text }),
  coversSmart: (kind, name, artist) => ipcRenderer.invoke('covers:smart', { kind, name, artist }),
  openPath: (p) => ipcRenderer.invoke('shell:openPath', p),
  minimize: () => ipcRenderer.invoke('win:minimize'),
  close: () => ipcRenderer.invoke('win:close')
});
