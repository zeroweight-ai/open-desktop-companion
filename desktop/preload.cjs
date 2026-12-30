const { ipcRenderer: ipc, contextBridge, webUtils } = require("electron");
contextBridge.exposeInMainWorld("zw", {
  send: (name, value) => ipc.send("event", name, value),
  ask: (name, value) => ipc.invoke("request", name, value),
  path: (file) => webUtils.getPathForFile(file),
  on: (fn) => {
    ipc.on("update", (_, kind, value) => fn(kind, value));
  },
});
