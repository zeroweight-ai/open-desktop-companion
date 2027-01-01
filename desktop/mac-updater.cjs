// Electron's macOS updater does its slow work after the app quits, and gives up
// if the app is opened meanwhile. So everything slow happens here while the app
// runs: download (continuing where it stopped), unpack and check the signature.
// Quitting then only swaps two folders, which takes no noticeable time.
const fs = require("node:fs");
const path = require("node:path");
const { execFile, spawn } = require("node:child_process");
const { promisify } = require("node:util");
const { EventEmitter, once } = require("node:events");

const field = (bundle, name) =>
  new RegExp(`<key>${name}</key>\\s*<string>([^<]*)</string>`).exec(
    fs.readFileSync(path.join(bundle, "Contents/Info.plist"), "utf8"),
  )?.[1];

const tools = {
  exec: promisify(execFile),
  unpack: (zip, folder) =>
    tools.exec("/usr/bin/ditto", ["-x", "-k", zip, folder]),
  // Accepts only what macOS itself would call the same app: same ID, same team.
  async verify(next, current) {
    const { stdout } = await tools.exec("/usr/bin/codesign", [
      ...["-d", "-r-", current],
    ]);
    const rule = /^(?:# )?designated => (.+)$/m.exec(stdout)?.[1];
    if (!rule) throw Error("This app is not signed");
    await tools.exec("/usr/bin/codesign", [
      ...["--verify", "--deep", "--strict", "-R=" + rule, next],
    ]);
  },
  // Waits for this app to end, then opens whatever is in its place.
  reopen: (bundle) =>
    spawn(
      "/bin/sh",
      [
        "-c",
        'while kill -0 "$1" 2>/dev/null; do sleep 0.05; done; open "$2"',
        ...["sh", String(process.pid), bundle],
      ],
      { detached: true, stdio: "ignore", cwd: "/" },
    ).unref(),
};

module.exports = function mac({
  app,
  bundle,
  folder,
  send = fetch,
  unpack = tools.unpack,
  verify = tools.verify,
  reopen = tools.reopen,
}) {
  const events = new EventEmitter();
  const unpacked = path.join(folder, "next"),
    previous = path.join(folder, "previous.app"),
    failed = path.join(folder, "failed");
  let feed, stop, next;
  // Keeps only the named file, so old downloads never pile up.
  function clean(keep) {
    try {
      for (const file of fs.readdirSync(folder))
        if (file !== keep)
          fs.rmSync(path.join(folder, file), { recursive: true, force: true });
      if (!keep) fs.rmdirSync(folder);
    } catch {}
  }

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
  // Offer the download page from now on instead of failing again and again.
  function refuse(version) {
    try {
      fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
      fs.writeFileSync(failed, version);
    } catch {}
  }
  async function prepare(file, version) {
    fs.mkdirSync(unpacked, { mode: 0o700 });
    await unpack(file, unpacked);
    const name = fs.readdirSync(unpacked).find((f) => f.endsWith(".app"));
    const found = path.join(unpacked, name);
    if (field(found, "CFBundleShortVersionString") !== version)
      throw Error("Wrong version");
    await verify(found, bundle);
    next = { bundle: found, version };
  }
  // Runs last, because the app still reads its own files until then.
  app.on("quit", () => {
    if (!next) return;
    try {
      fs.renameSync(bundle, previous);
      try {
        fs.renameSync(next.bundle, bundle);
      } catch (error) {
        fs.renameSync(previous, bundle);
        throw error;
      }
    } catch {
      refuse(next.version);
    }
  });
  // A folder can be swapped only on the same disk and with permission.
  function replaceable() {
    fs.accessSync(path.dirname(bundle), fs.constants.W_OK);
    fs.accessSync(bundle, fs.constants.W_OK);
    return fs.statSync(bundle).dev === fs.statSync(folder).dev;
  }
  async function run() {
    stop = new AbortController();
    let file, release;
    try {
      const response = await send(feed, {
        cache: "no-store",
        signal: AbortSignal.any([stop.signal, AbortSignal.timeout(15000)]),
      });
      const { currentRelease, releases } = await response.json();
      release = releases.find((r) => r.version === currentRelease);
      const url = new URL(release.updateTo.url);
      if (url.protocol !== "https:" || !/^\d+\.\d+\.\d+$/.test(release.version))
        throw Error("Bad update address");
      fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
      let possible = false;
      try {
        possible =
          replaceable() &&
          !(
            fs.existsSync(failed) &&
            fs.readFileSync(failed, "utf8") === release.version
          );
      } catch {}
      if (!possible) return events.emit("error", Error("Cannot replace"));
      const name = release.version + ".zip";
      file = path.join(folder, name);
      const started = fs.existsSync(file) ? name : name + ".part";
      clean(started);
      if (started !== name) await download(url.href, file, stop.signal);
    } catch {
      // Most likely the connection dropped or the app is closing.
      return events.emit("interrupted");
    }
    try {
      await prepare(file, release.version);
    } catch (error) {
      clean();
      refuse(release.version);
      return events.emit("error", error);
    }
    events.emit("update-downloaded");
  }
  return {
    on: (event, listener) => events.on(event, listener),
    setFeedURL: ({ url }) => (feed = url),
    checkForUpdates: () => void run(),
    quitAndInstall() {
      reopen(bundle);
      app.quit();
    },
    stop: () => stop?.abort(),
    clean,
  };
};
module.exports.verify = tools.verify;
