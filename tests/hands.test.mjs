import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import create from "../desktop/speech.cjs";
import { Transcript } from "../ui/core.mjs";
globalThis.window = { zw: {} };
const { AudioSession } = await import("../ui/audio.mjs");

test("hands-free disconnects after 30 idle seconds and drains pre-roll before live speech", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  t.mock.method(performance, "now", () => Date.now());
  const sockets = [],
    states = [],
    drafts = [];
  class Fake extends EventEmitter {
    readyState = 1;
    writes = [];
    constructor() {
      super();
      sockets.push(this);
    }
    send(bytes) {
      this.writes.push(bytes);
    }
    close() {
      this.readyState = 3;
      this.emit("close");
    }
  }
  const audio = new AudioSession({
    mark() {},
    live() {},
    listening() {},
    micState: (state) => states.push(state),
    draft: (text) => drafts.push(text),
    busy: () => false,
  });
  const route = create(
    async () => "test",
    (_, msg) => audio.receive(msg),
    Fake,
  );
  window.zw.send = (kind, v) => {
    if (kind === "radio") void route(v);
  };
  const a = (audio.mic = {
    id: "first",
    lane: "mic",
    config: { manual: false, provider: "Deepgram" },
    t: new Transcript(),
    last: 0,
    level: 0,
    frames: [],
  });
  const frame = (i, voice = false) =>
    audio.capture(a, { frame: new Int16Array(160).fill(i), voice });
  await route({ ...a.config, id: a.id, lane: "mic", kind: "open" });
  sockets[0].emit("open");
  audio.watchIdle(a);
  t.mock.timers.tick(10000);
  for (let i = 0; i < 3; i++) frame(200, true);
  audio.asr({ id: a.id, seq: 55, event: "partial", data: "draft" });
  t.mock.timers.tick(29999);
  assert.equal(sockets[0].readyState, 1);
  t.mock.timers.tick(1);
  assert.equal(sockets[0].readyState, 3);
  assert.deepEqual(drafts, ["draft"]);
  assert.deepEqual(states, ["connected", "idle"]);
  for (let i = 100; i < 160; i++) frame(i);
  assert.equal(a.frames.length, 30);
  assert.equal(a.id, null);
  for (let i = 160; i < 163; i++) frame(i, true);
  await Promise.resolve();
  const ws = sockets[1];
  assert.deepEqual(states, ["connected", "idle", "reconnecting"]);
  assert.notEqual(a.id, "first");
  audio.asr({ id: "first", seq: 56, event: "error" });
  assert.equal(audio.mic, a);
  for (let i = 163; i < 963; i++) frame(i, true);
  audio.asr({ id: "first", seq: 57, event: "ready" });
  assert.equal(states.at(-1), "reconnecting");
  assert.deepEqual(ws.writes, []);
  ws.emit("open");
  for (let i = 963; i < 971; i++) frame(i, true);
  const bytes = Buffer.concat(ws.writes);
  const sent = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2);
  assert.equal(sent.length, 838 * 160);
  for (let i = 0; i < sent.length; i++)
    assert.equal(sent[i], 133 + Math.floor(i / 160));
  assert.equal(a.t.seq, 1);
  assert.equal(states.at(-1), "connected");
  t.mock.timers.tick(30000);
  assert.equal(ws.readyState, 3);
  frame(200, true);
  audio.closeMic();
  frame(200, true);
  assert.equal(a.frames.length, 0);
  assert.equal(sockets.length, 2);
});

test("a new language switches at once, but never in the middle of a sentence", (t) => {
  let now = 1000;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(performance, "now", () => now);
  const packets = [],
    turns = [];
  window.zw.send = (kind, v) => {
    if (kind === "radio" && v.kind !== "write") packets.push(v);
  };
  const audio = new AudioSession({
    live() {},
    settings: () => ({}),
    submit: (text) => turns.push(text),
    busy: () => false,
  });
  const a = (audio.mic = {
    id: "first",
    lane: "mic",
    node: {},
    config: { provider: "Deepgram", language: "auto" },
    t: new Transcript(),
    last: 0,
    level: 0,
    frames: [],
  });
  audio.speak("vi");
  assert.deepEqual(
    packets.map((p) => [p.kind, p.language]),
    [
      ["close", undefined],
      ["open", "vi"],
    ],
  );
  audio.speak("vi");
  assert.equal(packets.length, 2);
  audio.asr({ id: a.id, seq: 1, event: "partial", data: "xin chào" });
  audio.speak("en");
  assert.equal(packets.length, 2, "waits for the sentence");
  audio.commit(a);
  assert.deepEqual(turns, ["xin chào"]);
  assert.equal(packets.at(-1).language, "en");
  // While the lane is closed, the next one simply uses the new language.
  a.id = null;
  audio.speak("ja");
  assert.equal(packets.length, 4);
  assert.equal(a.config.language, "ja");
  audio.mic = null;
  audio.speak("ja");
});

test("OpenRouter automatically finishes each utterance and rearms hands-free", (t) => {
  let now = 10;
  t.mock.method(performance, "now", () => now);
  const packets = [],
    turns = [];
  window.zw.send = (kind, v) => {
    if (kind === "radio") packets.push(v);
  };
  const audio = new AudioSession({
    settings: () => ({}),
    mark() {},
    live() {},
    busy: () => false,
    submit: (text) => turns.push(text),
    listening() {},
  });
  const a = (audio.mic = {
    lane: "mic",
    id: null,
    config: { provider: "OpenRouter" },
    frames: [],
    level: 0,
    t: new Transcript(),
  });
  const capture = (voice) =>
    audio.capture(a, { frame: new Int16Array(160).fill(400), voice });
  for (const text of ["first", "second"]) {
    for (let i = 0; i < 3; i++) capture(true);
    assert.equal(packets.at(-1).kind, "write");
    now += 900;
    capture(false);
    assert.equal(packets.at(-1).kind, "finish");
    audio.asr({ id: a.id, seq: 1, event: "final", data: text });
    assert.equal(a.id, null);
    assert.equal(audio.mic, a);
  }
  assert.deepEqual(turns, ["first", "second"]);
  audio.closeMic();
});
