export function pause(text, patient = false) {
  return (
    (patient ? 600 : 0) +
    (/(?:[,…]$|\.{2,}$|\b(?:and|or|but|then|because|thinking|about|for|on|meet|try|remember|um|uh|actually|so|to|the|a|if)$)/i.test(
      text.trim(),
    )
      ? 1200
      : 400)
  );
}
export function interruption(text) {
  const t = text
    .trim()
    .toLowerCase()
    .replace(/[.!?,]+$/, "");
  if (!t) return "noise";
  if (/^(mm[- ]?hm+|uh[- ]?huh|mhm|hmm|yeah)$/.test(t)) return "cue";
  return /^(stop|quiet|cancel)$/.test(t) ? "stop" : "take";
}
export class Transcript {
  parts = [];
  partial = "";
  last = -1;
  seq = 0;
  apply({ seq, event, data, index }) {
    if (seq <= this.seq || (index != null && index <= this.last)) return false;
    this.seq = seq;
    if (["partial", "likely", "end", "final"].includes(event)) {
      this.partial = data?.trim() || "";
      if (event === "end" || event === "final") {
        if (this.partial) this.parts.push(this.partial);
        if (index != null) this.last = index;
        this.partial = "";
      }
    }
    return true;
  }
  get text() {
    return [...this.parts, this.partial].join(" ").trim();
  }
  clear() {
    this.parts = [];
    this.partial = "";
  }
}
export class PauseModel {
  typical = 400;
  observe(gap) {
    if (gap >= 120 && gap <= 1500)
      this.typical = this.typical * 0.8 + gap * 0.2;
  }
  delay(text, patient) {
    const target = pause(text, patient);
    return target === 400 ? Math.max(350, Math.min(800, this.typical)) : target;
  }
}
export class Conversation {
  generation = 0;
  active = null;
  rows = [];
  trace = [];
  session = crypto.randomUUID();
  constructor(clock = () => performance.now()) {
    this.clock = clock;
  }
  mark(event) {
    this.trace.push({
      v: 1,
      event,
      session: this.session,
      generation: this.generation,
      turn: this.active?.turn ?? this.rows.at(-1)?.turn,
      seq: (this.seq = (this.seq || 0) + 1),
      source: this.active?.source ?? this.rows.at(-1)?.source,
      time: this.clock(),
    });
    if (this.trace.length > 1024) this.trace.shift();
  }
  stop() {
    const a = this.active;
    this.generation++;
    if (a?.text) this.rows.push({ ...a, interrupted: true });
    this.active = null;
    this.mark("cancel");
  }
  start(text, source, retry = false) {
    this.stop();
    const turn = retry ? this.rows.at(-1).turn : crypto.randomUUID();
    if (!retry) this.rows.push({ turn, role: "user", source, text });
    this.active = { role: "assistant", source, turn, text: "", seq: 0 };
    this.mark("commit");
    return this.generation;
  }
  accept({ id, seq, kind, text }) {
    const a = this.active;
    if (!a || this.generation !== id || seq <= a.seq) return false;
    a.seq = seq;
    if (kind === "delta") {
      if (!a.text) this.mark("token");
      a.text += text;
    } else if (kind === "done") {
      this.rows.push(a);
      this.active = null;
    } else this.stop();
    return true;
  }
}
export function spoken(text) {
  return text
    .replace(
      /```[\s\S]*?(?:```|$)|<[^>]*(?:>|$)|\{[\s\S]*?(?:\}|$)|https?:\/\/\S+/g,
      "",
    )
    .replace(/[\x60*_#~>|\[\]]/g, "")
    .trim();
}
