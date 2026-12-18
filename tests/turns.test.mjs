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
function mic(manual = false) {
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
    config: { manual },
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
test("hold does not send on provider boundary, release preserves draft on device loss", () => {
  const { send, turns, drafts, a } = mic(true);
  send("end", "hello");
  send("partial", "again");
  send("error", "offline");
  assert.deepEqual(turns, []);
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
