const fs = require("node:fs"),
  path = require("node:path");
const { safeStorage, shell } = require("electron");
const { AsyncEntry } = require("@napi-rs/keyring");
const auth = require("./auth.cjs");
const providers = [
  "OpenAI",
  "Claude",
  "DeepSeek",
  "OpenRouter",
  "Deepgram",
  "Cartesia",
  "ElevenLabs",
  "Gemini",
];
const accounts = ["OpenAI", "OpenRouter"];
const entry = (p) => {
  if (!providers.includes(p)) throw Error();
  return new AsyncEntry("ZeroWeight Desktop", p);
};
module.exports = function connections(home, smoke) {
  const file = path.join(home, "connections.bin");
  let saved, attempt, refreshing;
  const read = () =>
    (saved ??= fs.existsSync(file)
      ? JSON.parse(safeStorage.decryptString(fs.readFileSync(file)))
      : { host: auth.hostId() });
  function write(next) {
    fs.writeFileSync(
      file + ".tmp",
      safeStorage.encryptString(JSON.stringify(next)),
      { mode: 0o600 },
    );
    fs.renameSync(file + ".tmp", file);
    saved = next;
  }
  async function status() {
    if (smoke) return { keys: [], accounts: [], models: [] };
    const keys = [];
    for (const p of providers)
      if (
        await entry(p)
          .getPassword()
          .catch(() => null)
      )
        keys.push(p);
    let data = {};
    try {
      data = read();
    } catch {}
    return {
      keys,
      accounts: [
        ...accounts.filter((p) => data[p]),
        ...(data.claudeLocal ? ["Claude"] : []),
      ],
      models: data.OpenAI?.models || [],
    };
  }
  async function key(p, mode = "key") {
    if (mode !== "account") return entry(p).getPassword();
    if (!accounts.includes(p)) throw Error();
    const record = read()[p];
    if (!record) return null;
    if (p === "OpenRouter") return record.access_token;
    refreshing ??= auth
      .refresh(record)
      .then((updated) => {
        if (read()[p] !== record) throw Error();
        if (updated !== record) write({ ...read(), [p]: updated });
        return updated.access_token;
      })
      .finally(() => (refreshing = null));
    return refreshing;
  }
  function cancel() {
    attempt?.abort();
    attempt = null;
  }
  async function action(kind, p) {
    if (kind === "status") return status();
    if (kind === "cancel") {
      cancel();
      return;
    }
    if (smoke || !providers.includes(p)) return false;
    try {
      if (p === "Claude" && ["connect", "disconnect"].includes(kind)) {
        cancel();
        if (kind === "connect") {
          const controller = (attempt = new AbortController());
          const result = await require("./claude.cjs").connect(
            controller.signal,
          );
          controller.signal.throwIfAborted();
          attempt = null;
          if (result !== "ready") return { claudeError: result };
        }
        write({ ...read(), claudeLocal: kind === "connect" });
      } else if (accounts.includes(p)) {
        cancel();
        const data = read();
        if (kind === "connect") {
          const controller = (attempt = new AbortController());
          const signal = AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(180000),
          ]);
          const host = auth.hostId(data.host);
          if (!fs.existsSync(file) || data.host !== host)
            write({ ...data, host });
          const record = await auth.connect(
            p,
            (url) => shell.openExternal(url),
            host,
            data[p],
            signal,
          );
          signal.throwIfAborted();
          write({ ...read(), [p]: record });
          attempt = null;
        } else if (kind === "disconnect") {
          await refreshing?.catch(() => {});
          if (p === "OpenAI") await auth.revoke(read()[p]);
          write({ ...read(), [p]: undefined });
        }
      }
      return await status();
    } catch {
      return false;
    }
  }
  return { key, action, cancel, entry };
};
