// Updates come from one static JSON file per platform, written by
// scripts/release.mjs. A signed macOS build installs through mac-updater.cjs,
// which accepts only builds with the same signature. Windows runs the new installer
// silently after checking its hash. Other builds link to the download.
const hour = 3600000;

function newer(next, current) {
  const parse = (v) => /^(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number);
  const a = parse(next),
    b = parse(current);
  if (!a || !b) return false;
  const i = a.findIndex((n, index) => n !== b[index]);
  return i >= 0 && a[i] > b[i];
}

module.exports = function updater({
  version,
  feed,
  page,
  installer, // The one in mac-updater.cjs, the Windows one below, or null.
  openPage,
  beforeInstall,
  notify,
  send = fetch,
}) {
  let state = { status: "idle", current: version };
  let canInstall = !!installer,
    checking,
    timers = [];
  function set(status, next, percent) {
    state = { status, current: version, version: next };
    if (percent !== undefined) state.percent = percent;
    notify(state);
    return state;
  }
  if (installer) {
    installer.on("update-downloaded", () => set("ready", state.version));
    installer.on("progress", (value) => {
      const percent = Math.min(100, Math.floor(value));
      if (state.status === "downloading" && percent !== state.percent)
        set("downloading", state.version, percent);
    });
    // A later check continues the same download.
    installer.on("interrupted", () => {
      if (state.status === "downloading") set("stopped", state.version);
    });
    // The feed promised a version that the installer cannot see.
    installer.on("update-not-available", () => {
      if (state.status === "downloading") set("available", state.version);
    });
    installer.on("error", () => {
      // Read-only folders and signature mismatches cannot update in place.
      canInstall = false;
      if (state.status === "downloading") set("available", state.version);
    });
  }
  async function look() {
    const previous = state;
    set("checking", previous.version);
    try {
      const response = await send(feed, {
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw Error();
      const next = (await response.json()).currentRelease;
      if (typeof next !== "string") throw Error();
      if (!newer(next, version)) {
        installer?.clean?.();
        return set("current");
      }
      if (!canInstall) return set("available", next);
      set("downloading", next);
      installer.setFeedURL({ url: feed, serverType: "json" });
      installer.checkForUpdates();
      return state;
    } catch {
      return ["available", "stopped"].includes(previous.status)
        ? set(previous.status, previous.version)
        : set("failed");
    }
  }
  function check() {
    if (["downloading", "ready"].includes(state.status))
      return Promise.resolve(state);
    return (checking ??= look().finally(() => (checking = null)));
  }
  return {
    check,
    state: () => state,
    async install() {
      if (state.status === "ready") {
        await beforeInstall();
        installer.quitAndInstall();
      } else if (state.status === "available") await openPage(page);
    },
    start() {
      timers = [setTimeout(check, 10000), setInterval(check, 6 * hour)];
    },
    stop() {
      for (const timer of timers) clearTimeout(timer);
      installer?.stop?.();
    },
  };
};
module.exports.newer = newer;

// Gives electron-updater the shape of Electron's own autoUpdater.
module.exports.windows = function windows(updater, base) {
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.disableWebInstaller = true;
  updater.logger = null;
  return {
    on: (event, listener) =>
      event === "progress"
        ? updater.on("download-progress", ({ percent }) => listener(percent))
        : updater.on(event, listener),
    setFeedURL: () => updater.setFeedURL({ provider: "generic", url: base }),
    // Failures also arrive as "error" events.
    checkForUpdates: () =>
      void updater
        .checkForUpdates()
        .then((result) => result?.downloadPromise)
        .catch(() => {}),
    // Install without a wizard, then reopen the app.
    quitAndInstall: () => updater.quitAndInstall(true, true),
  };
};
