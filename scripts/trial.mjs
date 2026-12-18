// Replay-only. Do not enable in the live coordinator until paired trials pass.
function key(s) {
  return JSON.stringify([
    s.text.normalize("NFC").trim().replace(/\s+/gu, " "),
    s.language,
    s.context,
    s.vision,
    s.persona,
    s.model,
    s.voice,
    s.output,
  ]);
}
export class Draft {
  #candidate = null;
  #attempts = 0;
  start(snapshot) {
    if (
      this.#candidate ||
      this.#attempts === 2 ||
      snapshot.vision ||
      !snapshot.text.trim()
    )
      return null;
    this.#candidate = {
      id: ++this.#attempts,
      key: key(snapshot),
      text: "",
      pcm: null,
    };
    return this.#attempts;
  }
  collect(id, delta, pcm = null, tool = false) {
    const d = this.#candidate;
    if (!d || d.id !== id) return false;
    if (
      tool ||
      d.text.length + delta.length > 4096 ||
      pcm?.byteLength > 96000
    ) {
      this.resume();
      return false;
    }
    d.text += delta;
    if (!d.pcm && pcm) d.pcm = pcm.slice();
    return true;
  }
  resume() {
    this.#candidate = null;
  }
  commit(snapshot) {
    const d = this.#candidate;
    this.resume();
    return d && key(snapshot) === d.key ? { text: d.text, pcm: d.pcm } : null;
  }
}
