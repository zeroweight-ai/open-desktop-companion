// Electron's macOS updater reports no progress and starts over when the app
// quits during a download. So this downloads the ZIP first, continuing where it
// stopped, then hands it over from this computer. Electron still refuses an
// update that is not signed like the installed app.
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { randomUUID } = require("node:crypto");
const { EventEmitter, once } = require("node:events");

module.exports = function mac(updater, folder, send = fetch) {
  const events = new EventEmitter();
  let feed, server, stop;
  // Keeps only the named file, so old downloads never pile up.
  function clean(keep) {
    try {
      for (const file of fs.readdirSync(folder))
        if (file !== keep)
          fs.rmSync(path.join(folder, file), { recursive: true, force: true });
      if (!keep) fs.rmdirSync(folder);
    } catch {}
  }
  function finish() {
    server?.close();
    server?.closeAllConnections();
    server = null;
    clean();
  }
  for (const event of ["update-downloaded", "update-not-available", "error"])
    updater.on(event, (...args) => {
      finish();
      events.emit(event, ...args);
    });

  async function download(url, file, signal) {
    const part = file + ".part";
    let have = fs.existsSync(part) ? fs.statSync(part).size : 0;
    let response = await send(url, {
      signal,
      headers: have ? { Range: `bytes=${have}-` } : {},
    });
    // The part may already be the whole file, or longer than it should be.
    if (response.status === 416) {
      await response.body?.cancel();
      have = 0;
      response = await send(url, { signal });
    }
    if (!response.ok) throw Error("Download failed");
    if (response.status !== 206) have = 0;
    const total = have + Number(response.headers.get("content-length"));
    if (!(total > have)) throw Error("Unknown size");
    const out = fs.createWriteStream(part, { flags: have ? "a" : "w" });
    const failed = once(out, "error").then(([error]) => {
      throw error;
    });
    failed.catch(() => {});
    let done = have;
    try {
      events.emit("progress", (100 * done) / total);
      for await (const chunk of response.body) {
        if (!out.write(chunk)) await Promise.race([once(out, "drain"), failed]);
        done += chunk.length;
        events.emit("progress", (100 * done) / total);
      }
    } finally {
      // Keep what arrived, so the next try can continue from it.
      await Promise.race([new Promise((r) => out.end(r)), failed]);
    }
    if (done !== total) throw Error("Incomplete download");
    fs.renameSync(part, file);
  }
  async function serve(file, release) {
    const secret = "/" + randomUUID();
    server = http.createServer((request, response) => {
      if (request.url === secret + "/feed") {
        const url = `http://127.0.0.1:${server.address().port}${secret}/zip`;
        const updateTo = { ...release.updateTo, url };
        response.setHeader("Content-Type", "application/json");
        response.end(
          JSON.stringify({
            currentRelease: release.version,
            releases: [{ version: release.version, updateTo }],
          }),
        );
      } else if (request.url === secret + "/zip") {
        response.setHeader("Content-Type", "application/zip");
        response.setHeader("Content-Length", fs.statSync(file).size);
        fs.createReadStream(file)
          .on("error", () => response.destroy())
          .pipe(response);
      } else response.writeHead(404).end();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    return `http://127.0.0.1:${server.address().port}${secret}/feed`;
  }
  async function run() {
    stop = new AbortController();
    try {
      const response = await send(feed, {
        cache: "no-store",
        signal: AbortSignal.any([stop.signal, AbortSignal.timeout(15000)]),
      });
      const { currentRelease, releases } = await response.json();
      const release = releases.find((r) => r.version === currentRelease);
      const url = new URL(release.updateTo.url);
      if (url.protocol !== "https:" || !/^\d+\.\d+\.\d+$/.test(release.version))
        throw Error("Bad update address");
      const name = release.version + ".zip",
        file = path.join(folder, name);
      fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
      const started = fs.existsSync(file) ? name : name + ".part";
      clean(started);
      if (started !== name) await download(url.href, file, stop.signal);
      updater.setFeedURL({
        url: await serve(file, release),
        serverType: "json",
      });
      updater.checkForUpdates();
    } catch {
      // Most likely the connection dropped or the app is closing.
      events.emit("interrupted");
    }
  }
  return {
    on: (event, listener) => events.on(event, listener),
    setFeedURL: ({ url }) => (feed = url),
    checkForUpdates: () => void run(),
    quitAndInstall: () => updater.quitAndInstall(),
    stop: () => stop?.abort(),
    clean,
  };
};
