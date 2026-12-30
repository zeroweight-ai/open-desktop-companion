import test from "node:test";
import assert from "node:assert/strict";
import {
  Conversation,
  Transcript,
  pause,
  interruption,
  spoken,
} from "../ui/core.mjs";
globalThis.window = { zw: { send() {} } };
const { AudioSession } = await import("../ui/audio.mjs");
function mic() {
  const turns = [],
    drafts = [],
    stops = [];
  const a = new AudioSession({
    mark() {},
    settings: () => ({}),
    live() {},
    listening() {},
    busy: () => true,
    stop: () => stops.push(true),
    draft: (t) => drafts.push(t),
    submit: (t) => turns.push(t),
    notice() {},
  });
  a.mic = {
    id: "a",
    lane: "mic",
    config: { provider: "Deepgram" },
    t: new Transcript(),
    last: -500,
    frames: [],
  };
  let seq = 0;
  return {
    a,
    turns,
    drafts,
    stops,
    send: (event, data, index) =>
      a.receive({ lane: "mic", id: "a", seq: ++seq, event, data, index }),
  };
}
test("Friday revision and correction have no premature commit", () => {
  const { send, turns } = mic();
  send("likely", "Book it for Friday", 0);
  send("resume", "", 0);
  assert.deepEqual(turns, []);
  send("end", "Book it for Friday actually Saturday", 0);
  send("end", "Book it for Friday actually Saturday", 0);
  assert.deepEqual(turns, ["Book it for Friday actually Saturday"]);
});
test("fifteen revised to fifty, late partial rejected", () => {
  const { send, turns } = mic();
  send("partial", "fifteen", 1);
  send("end", "fifty", 1);
  send("partial", "fifteen", 1);
  assert.deepEqual(turns, ["fifty"]);
});
test("listener cue, noise and takeover", () => {
  const { send, turns, stops } = mic();
  send("end", "mm-hm");
  send("end", "");
  assert.equal(stops.length, 0);
  send("end", "wait, that's wrong");
  assert.equal(stops.length, 1);
  assert.equal(turns.length, 1);
  assert.equal(interruption("stop!"), "stop");
});
test("stopping hands-free closes capture and commits the final transcript once", () => {
  const { send, turns, a } = mic();
  let stopped = false;
  a.mic.node = {
    port: { postMessage() {}, close() {} },
    disconnect() {
      stopped = true;
    },
  };
  send("partial", "hello");
  a.finishListening();
  assert.equal(stopped, true);
  assert.deepEqual(turns, []);
  send("end", "hello again");
  send("end", "duplicate");
  assert.deepEqual(turns, ["hello again"]);
  assert.equal(a.mic, null);
});
test("device loss preserves unsent speech", () => {
  const { send, drafts, a } = mic();
  send("partial", "hello again");
  send("error", "offline");
  assert.deepEqual(drafts, ["hello again"]);
  assert.equal(a.mic, null);
});
test("interrupted voice stream cannot take over typed turn or write stale history", () => {
  let now = 0;
  const c = new Conversation(() => now);
  const id = c.start("hello", "voice");
  now += 200;
  c.accept({ id, kind: "delta", seq: 1, text: "Hi" });
  assert.equal(c.accept({ id, seq: 1, kind: "delta", text: "Hi" }), false);
  const next = c.start("type", "text");
  assert.equal(c.accept({ id, seq: 2, kind: "delta", text: "late" }), false);
  c.accept({ id: next, seq: 1, kind: "done" });
  assert.equal(c.rows[1].interrupted, true);
  assert.equal(c.rows.length, 4);
  assert.equal(c.trace[2].time, 200);
});
test("agent failure and camera revocation invalidate subsequent tokens", () => {
  const c = new Conversation();
  for (const reason of ["cancel", "error"]) {
    const id = c.start("what is this?", "text");
    if (reason === "cancel") c.stop();
    else c.accept({ id, seq: 1, kind: "error" });
    assert.equal(
      c.accept({ id, seq: 2, kind: "delta", text: "old photo" }),
      false,
    );
  }
  assert.equal(c.rows.length, 2);
});
test("silent transitions preserve typed drafts and isolate old packets", () => {
  const { a, send, drafts } = mic();
  send("partial", "unfinished");
  a.closeMic();
  send("end", "late");
  assert.deepEqual(drafts, ["unfinished"]);
  a.receive({
    lane: "out",
    event: "pcm",
    id: 1,
    seq: 2,
    data: new Uint8Array(50),
  });
  assert.equal(a.out, undefined);
});
test("speech strips code, markup and links", () =>
  assert.equal(
    spoken('**Hello** <nod> {"tool":"call"} https://example.org'),
    "Hello",
  ));
test("patient mode protects hesitation", () => {
  assert.ok(pause("I was thinking …") >= 1200);
  assert.ok(pause("I was thinking …", true) > pause("I was thinking …"));
});
test("playback sink checks offsets and drops late data even after stop", (t) => {
  const starts = [],
    stopped = [];
  let mouth = 0;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.AudioContext = class {
    currentTime = 1;
    createGain() {
      return { connect: (dest) => dest };
    }
    createAnalyser() {
      return { connect() {}, getFloatTimeDomainData() {} };
    }
    createBuffer(_, length, hz) {
      return {
        duration: length / hz,
        getChannelData: () => new Float32Array(length),
      };
    }
    createBufferSource() {
      return {
        connect() {},
        start: (at) => starts.push(at),
        stop: () => stopped.push(true),
      };
    }
    getOutputTimestamp() {
      return { contextTime: 1 };
    }
    close() {}
  };
  const a = new AudioSession({
    settings: () => ({ tts: "Deepgram" }),
    mark() {},
    pose: (v) => (mouth = v),
    caption() {},
    notice() {},
  });
  a.begin();
  const id = a.out.id;
  const packet = (seq, offset) =>
    a.receive({
      lane: "out",
      id,
      event: "pcm",
      seq,
      offset,
      data: new Uint8Array(480),
    });
  packet(1, 0);
  packet(1, 0);
  packet(2, 240);
  assert.deepEqual(starts, [1.05, 1.06]);
  packet(3, 800);
  packet(4, 480);
  assert.equal(starts.length, 2);
  assert.equal(stopped.length, 2);
  assert.equal(mouth, 0);
});
test("voice preview waits for audible playback and never reads pending chat", async (t) => {
  const messages = [],
    reports = [];
  t.mock.method(window.zw, "send", (kind, v) => messages.push(v));
  let frame;
  globalThis.requestAnimationFrame = (fn) => {
    frame = fn;
    return 1;
  };
  globalThis.cancelAnimationFrame = () => {};
  class Context {
    currentTime = 1;
    createGain() {
      return { connect: (dest) => dest };
    }
    createAnalyser() {
      return {
        connect() {},
        getFloatTimeDomainData(data) {
          data.fill(0.15);
        },
      };
    }
    createBuffer(_, length, hz) {
      return {
        duration: length / hz,
        getChannelData: () => new Float32Array(length),
      };
    }
    createBufferSource() {
      return { connect() {}, start() {}, stop() {} };
    }
    getOutputTimestamp() {
      return { contextTime: this.currentTime };
    }
    close() {}
  }
  globalThis.AudioContext = Context;
  const a = new AudioSession({
    mark() {},
    pose() {},
    caption() {},
    notice() {
      assert.fail();
    },
  });
  t.after(() => a.stopOutput());
  const begin = () => {
    a.testVoice(
      { tts: "Cartesia", voices: { Cartesia: "voice-id" } },
      (status) => reports.push(status),
    );
    return a.out.id;
  };
  const id = begin();
  a.feed("A confidential reply.", true);
  assert.equal(messages.length, 2);
  assert.equal(messages[0].voice, "voice-id");
  assert.equal(messages[0].preview, true);
  assert.doesNotMatch(messages[1].data, /confidential/);
  const deliver = (id, seq, event) =>
    a.receive({
      lane: "out",
      seq,
      id,
      event,
      data: new Uint8Array(480),
      offset: 0,
    });
  deliver(id, 1, "pcm");
  assert.deepEqual(reports, []);
  a.out.ctx.currentTime = 1.2;
  frame();
  deliver(id, 2, "done");
  await new Promise((r) => setTimeout(r, 160));
  assert.deepEqual(reports, ["playing", "done"]);
  const silent = begin();
  deliver(silent, 1, "done");
  await new Promise((r) => setTimeout(r, 160));
  assert.equal(reports.at(-1), "error");
  const failed = begin();
  deliver(failed, 1, "error");
  assert.equal(reports.at(-1), "error");
  assert.equal(a.out, null);
});

test("visual history survives voice edits and reload without changing message text", () => {
  for (const [source, label] of [
    ["camera", "camera snapshot"],
    ["screen", "screenshot"],
  ]) {
    const c = new Conversation();
    const id = c.start("Thấy gì?", "voice");
    c.pendingFrame = source;
    assert.deepEqual(c.modelHistory(), [{ role: "user", text: "Thấy gì?" }]);
    c.accept({ id, seq: 1, kind: "delta", text: "Áo đen." });
    c.accept({ id, seq: 2, kind: "done" });
    c.refine({ id, original: "Thấy gì?", text: "Bạn thấy gì?" });
    const restored = new Conversation();
    restored.rows = JSON.parse(JSON.stringify(c.rows));
    restored.start("Kể chuyện vui", "voice");
    assert.equal(restored.rows[0].text, "Bạn thấy gì?");
    assert.equal(
      restored.modelHistory()[0].text,
      "Bạn thấy gì?\n[Earlier attachment: " + label + ". Image data omitted.]",
    );
    assert.equal(restored.modelHistory().at(-1).text, "Kể chuyện vui");
    assert.equal(restored.pendingFrame, null);
  }
});

test("failed requests, stale results and text-only retries cannot claim a past frame", () => {
  const c = new Conversation();
  const id = c.start("Look", "text");
  c.pendingFrame = "camera";
  c.accept({ id, seq: 1, kind: "error" });
  assert.equal(c.rows[0].frameSource, undefined);
  const retry = c.start(c.retryQuestion().text, "text", true);
  c.pendingFrame = "screen";
  assert.equal(c.accept({ id, seq: 2, kind: "delta", text: "late" }), false);
  c.accept({ id: retry, seq: 1, kind: "delta", text: "OK" });
  c.accept({ id: retry, seq: 2, kind: "done" });
  assert.equal(c.rows[0].frameSource, "screen");
  c.start(c.retryQuestion().text, "text", true);
  assert.equal(c.rows[0].frameSource, undefined);
});

test("long chats reuse the same history prefix across several turns", () => {
  const c = new Conversation();
  c.rows = Array.from({ length: 41 }, (_, i) => ({
    role: i % 2 ? "assistant" : "user",
    text: String(i),
  }));
  const first = c.modelHistory();
  for (let i = 41; i < 48; i++) {
    c.rows.push({ role: i % 2 ? "assistant" : "user", text: String(i) });
    assert.deepEqual(c.modelHistory().slice(0, first.length), first);
  }
  c.rows.push({ role: "user", text: "48" });
  assert.ok(c.modelHistory().length <= 40);
  assert.equal(c.modelHistory().at(-1).text, "48");
});

function stoppable(over = {}) {
  const helper = mic();
  const notices = [];
  helper.a.ui.notice = (t) => notices.push(t);
  helper.a.mic.node = {
    port: { postMessage() {}, close() {} },
    disconnect() {},
  };
  Object.assign(helper.a.mic, over);
  return { ...helper, notices };
}
test("stopping after only background noise ends without a message", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const old = stoppable({ last: performance.now() - 5000 });
  old.a.finishListening();
  assert.equal(old.a.mic, null);
  const recent = stoppable({ last: performance.now() });
  recent.a.finishListening();
  t.mock.timers.tick(1500);
  assert.equal(recent.a.mic, null);
  const failed = stoppable({ last: performance.now() });
  failed.a.finishListening();
  failed.send("error", "Connection closed");
  assert.equal(failed.a.mic, null);
  for (const { notices, turns, drafts } of [old, recent, failed])
    assert.deepEqual([notices, turns, drafts], [[], [], []]);
});
test("stopping sends words the service never finalized", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { a, send, turns, notices } = stoppable({ last: performance.now() });
  send("partial", "xin chào");
  a.finishListening();
  t.mock.timers.tick(2600);
  assert.deepEqual(turns, ["xin chào"]);
  assert.deepEqual(notices, []);
  assert.equal(a.mic, null);
});
test("a request cut short is closed for the model, and time gaps are visible", () => {
  const closed = /ended before it was finished and is now closed/;
  for (const end of ["stop", "quit"]) {
    let c = new Conversation();
    const id = c.start("mở nhạc lofi", "text");
    c.accept({ id, seq: 1, kind: "delta", text: "Để mình mở nhạc" });
    if (end === "stop") c.stop();
    else {
      // The app closed in the middle, so no outcome was ever saved.
      const rows = structuredClone(c.rows);
      c = new Conversation();
      c.rows = rows;
    }
    c.rows[0].at -= 3 * 3600 * 1000;
    c.start("xin chào", "text");
    const history = c.modelHistory();
    assert.match(history[0].text, closed);
    assert.match(history[0].text, /The next message came 3 hours later/);
    assert.equal(history.at(-1).text, "xin chào");
    assert.equal(c.rows[0].text, "mở nhạc lofi");
  }
  const c = new Conversation();
  const id = c.start("Hi", "text");
  c.accept({ id, seq: 1, kind: "delta", text: "Hello" });
  c.accept({ id, seq: 2, kind: "done" });
  c.start("Thanks", "text");
  assert.equal(c.modelHistory()[0].text, "Hi");
});
test("greetings are never answered with a waiting phrase", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const [text, count] of [
    ["xin chào", 0],
    ["Hi there!", 0],
    ["hey play some music", 1],
    ["chào, mở nhạc đi", 1],
  ]) {
    const c = new Conversation(),
      shown = [];
    c.start(text, "text");
    c.waitForReply(text, (t) => shown.push(t));
    t.mock.timers.tick(9000);
    assert.equal(shown.filter(Boolean).length, count, text);
    if (!count) assert.equal(c.rows.length, 1);
  }
});

test("speaking holds through pauses and ends with the audio", () => {
  const { a } = mic();
  assert.equal(a.speaking, false);
  const ctx = { currentTime: 1 };
  a.out = { ctx, until: 3 };
  assert.equal(a.speaking, false, "still being prepared");
  a.out.playing = true;
  for (const time of [1, 2, 3, 3.5]) {
    ctx.currentTime = time;
    assert.equal(a.speaking, true);
  }
  ctx.currentTime = 4;
  assert.equal(a.speaking, false, "waiting for more speech");
  a.out.until = 6;
  assert.equal(a.speaking, true);
  a.out = null;
  assert.equal(a.speaking, false);
});
