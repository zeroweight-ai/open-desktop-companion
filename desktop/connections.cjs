const fs = require("node:fs"),
  path = require("node:path");
const { safeStorage, shell } = require("electron");
const keyFile = require("./keyfile.cjs");
const auth = require("./auth.cjs");
const checkKey = require("./keycheck.cjs");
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
// The macOS Keychain can ask for the computer password, which this app must never
// do. There, secrets are in files that only this user can open. Windows encrypts
// them without asking.
const mac = process.platform === "darwin";
module.exports = function connections(home, smoke) {
  const file = path.join(home, mac ? "accounts.json" : "connections.bin");
  const keys = mac && keyFile(path.join(home, "keys.json"));
  const seal = (text) => (mac ? text : safeStorage.encryptString(text));
  const unseal = (data) =>
    mac ? data.toString() : safeStorage.decryptString(data);
  const entry = (p) => {
    if (!providers.includes(p)) throw Error();
    if (mac) return keys(p);
    const { AsyncEntry } = require("@napi-rs/keyring");
    return new AsyncEntry("ZeroWeight Desktop", p);
  };
  let saved, attempt, refreshing;
  const read = () =>
    (saved ??= fs.existsSync(file)
      ? JSON.parse(unseal(fs.readFileSync(file)))
      : { host: auth.hostId() });
  function write(next) {
    fs.writeFileSync(file + ".tmp", seal(JSON.stringify(next)), {
      mode: 0o600,
    });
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
      accounts: accounts.filter((p) => data[p]),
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
  async function action(kind, p, draftKey) {
    if (kind === "status") return status();
    if (kind === "cancel") {
      cancel();
      return;
    }
    if (kind === "check") {
      if (smoke) return draftKey === "rejected" ? "invalid" : "ok";
      // Without a new key, test the saved one so a network blip needs no retyping.
      const value =
        draftKey ??
        (await entry(p)
          .getPassword()
          .catch(() => null));
      return checkKey(p, value);
    }
    if (smoke || !providers.includes(p)) return false;
    try {
      if (accounts.includes(p)) {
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
    } catch (error) {
      if (kind !== "connect") return false;
      if (error.failed) return { failed: error.failed, code: error.code };
      // File errors have a path. Anything else gets the general message.
      return error.path
        ? { failed: "save", code: "save-" + error.code }
        : { failed: "other", code: error.name };
    }
  }
  return { key, action, cancel, entry };
};
