// Updates come from one static JSON file per platform, written by
// scripts/release.mjs. A signed macOS build installs through Squirrel, which
// accepts only builds with the same signature. Other builds link to the download.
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
  installer, // Electron's autoUpdater, or null when this build cannot use it.
  openPage,
  beforeInstall,
  notify,
  send = fetch,
}) {
  let state = { status: "idle", current: version };
  let canInstall = !!installer,
    checking,
    timers = [];
  function set(status, next) {
    state = { status, current: version, version: next };
    notify(state);
    return state;
  }
  if (installer) {
    installer.on("update-downloaded", () => set("ready", state.version));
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
      if (!newer(next, version)) return set("current");
      if (!canInstall) return set("available", next);
      set("downloading", next);
      installer.setFeedURL({ url: feed, serverType: "json" });
      installer.checkForUpdates();
      return state;
    } catch {
      return previous.status === "available"
        ? set("available", previous.version)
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
    },
  };
};
module.exports.newer = newer;
