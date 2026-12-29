const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");

let runtime;
function shutdown() {
  const r = runtime;
  if (!r) return;
  runtime = null;
  r.reject?.(Error("Hermes stopped"));
  // An idle worker can release its visible Chromium sessions on EOF.
  if (!r.receive && !r.privateMode && r.child.stdin.writable) {
    r.child.stdin.end();
    return;
  }
  if (r.child.pid && r.child.exitCode === null) {
    try {
      if (process.platform === "win32") r.child.kill();
      else process.kill(-r.child.pid, "SIGKILL");
    } catch {}
  }
}

function warm(home, privateMode = false) {
  if (runtime && runtime.privateMode === privateMode && runtime.home === home)
    return runtime;
  shutdown();
  const root = path.join(__dirname, "../dist");
  const profile = privateMode
    ? fs.mkdtempSync(path.join(os.tmpdir(), "zw-private-"))
    : path.join(home, "Hermes");
  const cwd = path.join(profile, "workspace");
  fs.mkdirSync(cwd, { recursive: true, mode: 0o700 });
  if (!privateMode) {
    // Seed only an unconfigured app profile. Private workers keep per-turn cleanup.
    const config = path.join(profile, "config.yaml");
    if (!fs.existsSync(config))
      fs.writeFileSync(
        config,
        "browser:\n  headed: true\n  inactivity_timeout: 43200\n",
        { flag: "wx", mode: 0o600 },
      );
  }
  const win = process.platform === "win32";
  const child = spawn(
    path.join(root, win ? "python/python.exe" : "python/bin/python3"),
    ["-IB", path.join(root, "hermes_worker.py")],
    {
      cwd,
      windowsHide: true,
      detached: !win,
      env: {
        HOME: profile,
        USERPROFILE: profile,
        HERMES_HOME: profile,
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        TEMP: process.env.TEMP,
        TMP: process.env.TMP,
        LANG: "en_US.UTF-8",
        PYTHONIOENCODING: "utf8",
      },
      stdio: ["pipe", "pipe", "ignore"],
    },
  );
  const r = (runtime = { child, home, privateMode });
  const lost = () => {
    if (runtime === r) shutdown();
  };
  child.on("error", lost);
  child.stdin.on("error", lost);
  child.on("exit", lost);
  child.once("close", () => {
    if (privateMode) fs.rm(profile, { recursive: true, force: true }, () => {});
  });
  createInterface({ input: child.stdout }).on("line", (line) => {
    if (runtime !== r || !r.receive) return;
    try {
      r.receive(JSON.parse(line));
    } catch {
      lost();
    }
  });
  return r;
}

async function run(req, home, key, send, signal, prompt) {
  const provider = req.provider || "OpenAI";
  const secret = await key(provider, req.method).catch(() => null);
  signal.throwIfAborted();
  if (!secret) return send("auth", "Reconnect your chat provider in Settings.");
  const r = warm(home, !!req.private);
  const abort = () => {
    if (runtime === r) shutdown();
  };
  signal.addEventListener("abort", abort, { once: true });
  try {
    await new Promise((resolve, reject) => {
      r.reject = reject;
      const write = (data) =>
        r.child.stdin.write(JSON.stringify({ id: req.id, ...data }) + "\n");
      r.receive = ({ id, kind, value }) => {
        if (id !== req.id || signal.aborted) return;
        if (kind === "approval" || kind === "clarify") {
          Promise.resolve(prompt?.(kind, value, signal))
            .catch(() => false)
            .then((reply) => {
              if (runtime === r && r.receive && !signal.aborted)
                write({ reply: reply ?? false });
            });
        } else if (["delta", "tool", "toolComplete"].includes(kind))
          send(kind, value);
        else {
          if (kind === "done") send("done");
          else if (kind === "auth")
            send("auth", "Reconnect your chat provider in Settings.");
          else
            send(
              "error",
              "Hermes could not finish this task. Check your provider and try again.",
            );
          resolve();
        }
      };
      write({
        secret,
        provider,
        method: req.method,
        model: req.model,
        character: req.character,
        instructions: req.instructions,
        cacheKey: req.cacheKey,
        history: req.history,
        parts: req.parts,
        route: req.route,
        private: r.privateMode,
      });
    });
  } finally {
    signal.removeEventListener("abort", abort);
    r.receive = r.reject = null;
    if (r.privateMode) abort();
  }
}
module.exports = { warm, run, shutdown };
