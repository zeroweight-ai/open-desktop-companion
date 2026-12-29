const fs = require("node:fs");
const path = require("node:path");
const { defaults } = require("./characters.cjs");
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
module.exports = function avatars(home) {
  const dir = path.join(home, "avatars");
  function filename(token) {
    if (typeof token !== "string" || !uuid.test(token)) throw Error();
    return path.join(dir, token + ".oac");
  }
  function remove(tokens) {
    for (const token of tokens) fs.unlink(filename(token), () => {});
  }
  function stage(previous, settings, uploads = {}) {
    const next = settings.characters;
    if (
      !Object.hasOwn(next, settings.character) ||
      Object.keys(previous).some((id) => !Object.hasOwn(next, id))
    )
      throw Error();
    const added = [],
      replaced = [];
    try {
      for (const [id, p] of Object.entries(next)) {
        const builtin = Object.hasOwn(defaults, id);
        if (
          (!builtin && (!uuid.test(id) || !p.avatar)) ||
          !p.name.trim() ||
          p.name.length > 60 ||
          (p.voice &&
            !["Gemini", "Cartesia", "ElevenLabs", "Deepgram"].includes(
              p.voice.provider,
            ))
        )
          throw Error();
        const old = previous[id]?.avatar;
        if (old === p.avatar) continue;
        if (p.avatar) {
          const data = uploads[id];
          if (
            !(data instanceof ArrayBuffer) ||
            !data.byteLength ||
            data.byteLength > 100 * 1024 ** 2
          )
            throw Error();
          fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
          fs.writeFileSync(filename(p.avatar), new Uint8Array(data), {
            flag: "wx",
            mode: 0o600,
          });
          added.push(p.avatar);
        }
        if (old) replaced.push(old);
      }
    } catch (e) {
      remove(added);
      throw e;
    }
    return { commit: () => remove(replaced), rollback: () => remove(added) };
  }
  return { stage, read: (token) => fs.promises.readFile(filename(token)) };
};
