const { ipcRenderer: ipc, contextBridge } = require("electron");
contextBridge.exposeInMainWorld("zw", {
  send: (name, value) => ipc.send("event", name, value),
  ask: (name, value) => ipc.invoke("request", name, value),
  on: (fn) => {
    ipc.on("update", (_, kind, value) => fn(kind, value));
  },
});
