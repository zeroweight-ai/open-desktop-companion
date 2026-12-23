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
  refine({ id, original, text }) {
    if (id !== this.generation || !text?.trim()) return false;
    const row = this.rows.findLast((m) => m.role === "user");
    if (row?.source !== "voice" || row.text !== original) return false;
    row.text = text;
    return true;
  }
  retryQuestion() {
    const turn = this.rows.at(-1)?.turn;
    const i = this.rows.findLastIndex(
      (m) => m.turn === turn && m.role === "user",
    );
    if (i < 0) return;
    this.rows.length = i + 1;
    return this.rows[i];
  }
  accept({ id, seq, kind, text }) {
    const a = this.active;
    if (!a || this.generation !== id || seq <= a.seq) return false;
    a.seq = seq;
    if (kind === "toolComplete") return true;
    if (kind === "delta") {
      if (!a.text) this.mark("token");
      a.text += text;
    } else if (kind === "message" || kind === "tool") {
      if (a.text) this.rows.push(a);
      this.active = {
        role: a.role,
        source: a.source,
        turn: a.turn,
        seq,
        text: "",
      };
      if (kind === "message" && text) this.active.cue = text;
    } else if (kind === "done") {
      if (a.text || this.rows.at(-1)?.role === "user") this.rows.push(a);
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

// Local notices never include tool arguments, file paths or raw results.
export class Updates {
  constructor(show, clock = () => performance.now()) {
    this.show = show;
    this.clock = clock;
  }
  start(voiceText, hermes = true) {
    this.stop();
    this.last = -Infinity;
    this.delegated = false;
    this.count = this.completed = 0;
    this.started = this.clock();
    this.early = "";
    if (
      voiceText &&
      hermes &&
      !/\b(?:don't|don’t|do not|never|no need)\b/i.test(voiceText)
    ) {
      if (
        /\b(?:what(?:'s|’s| is)? (?:the )?(?:current |local )?time|check (?:the )?(?:current )?(?:time|clock)|time is it|tell me the time)\b/i.test(
          voiceText,
        )
      ) {
        this.early = "clock";
        this.show("Let me check the time.");
      } else if (
        /\b(?:search (?:for|online|the (?:web|internet)|on)|web search|(?:please|you) search|look (?:it |that )?up|google (?:it|that|the))\b/i.test(
          voiceText,
        )
      ) {
        this.early = "search";
        this.show("Let me look that up.");
      }
    }
    if (voiceText && !this.early) {
      this.timer = setTimeout(() => {
        this.show("Give me a moment.");
        this.wait(10000);
      }, 900);
    } else this.wait(voiceText ? 10000 : 15000);
  }
  tool(name) {
    const agent = /delegate|subagent|spawn_agent/.test(name);
    const activity = agent
      ? "another agent"
      : /search/.test(name)
        ? "a search tool"
        : /browser|web_/.test(name)
          ? "the browser"
          : /terminal|shell/.test(name)
            ? "the terminal"
            : /file/.test(name)
              ? "a file tool"
              : "a tool";
    this.count++;
    if (
      this.early &&
      !agent &&
      ((this.early === "search" && /search|browser|web_/.test(name)) ||
        (this.early === "clock" && /time|clock|terminal/.test(name)))
    ) {
      this.activity = activity;
      this.last = this.clock();
      if (!this.timer) this.wait(10000);
      return;
    }
    if (
      this.count === 1 ||
      (activity !== this.activity && this.clock() - this.last >= 8000) ||
      (agent && !this.delegated)
    ) {
      this.show(
        agent
          ? "I’m asking another agent to help."
          : "I’m using " + activity + ".",
      );
      this.last = this.clock();
      this.activity = activity;
      this.wait(15000);
    }
    this.delegated ||= agent;
    if (!this.timer) this.wait(15000);
  }
  wait(ms) {
    this.stop();
    this.timer = setTimeout(() => {
      const seconds = Math.round((this.clock() - this.started) / 1000);
      this.show(
        this.count > 1
          ? `I’ve heard back from ${this.completed} of ${this.count} tool calls so far.`
          : this.count === 1 && !this.completed
            ? `I’m still waiting for ${this.activity === "another agent" ? "the other agent" : "the tool"} to respond.`
            : `I’m still working on your reply after ${seconds} seconds.`,
      );
      this.last = this.clock();
      this.wait(30000);
    }, ms);
  }
  stop() {
    clearTimeout(this.timer);
    this.timer = null;
  }
}
