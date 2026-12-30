import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import playback from "../desktop/playback.cjs";

async function fixture(t, deliver) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "zw-playback-"));
  const messages = [],
    commands = [];
  let receive;
  const route = playback(
    directory,
    (kind, m) => {
      assert.equal(kind, "radio");
      if (deliver) deliver(m);
      else messages.push(m);
    },
    (onData) => {
      receive = onData;
      return (v) => commands.push(v);
    },
  );
  t.after(async () => {
    await route({ kind: "reset" });
    assert.deepEqual(await fs.readdir(directory), []);
    await fs.rmdir(directory);
  });
  const event = (id, event, offset, data, rate) =>
    receive("radio", { lane: "out", id, event, offset, data, rate });
  const action = (id, kind, data) => route({ lane: "out", id, kind, data });
  return { route, messages, commands, event, action, directory };
}

test("90 seconds in 900 packets play in order with at most two seconds in Web Audio", async (t) => {
  const nodes = [];
  const notices = [];
  let ctx;
  globalThis.window = {
    zw: {
      send(kind, v) {
        assert.equal(kind, "radio");
        pending = f.route(v);
      },
    },
  };
  const { AudioSession } = await import("../ui/audio.mjs");
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.AudioContext = class {
    currentTime = 0;
    constructor() {
      ctx = this;
    }
    createGain() {
      return { connect: (d) => d };
    }
    createAnalyser() {
      return { connect() {}, getFloatTimeDomainData() {} };
    }
    getOutputTimestamp() {
      return { contextTime: this.currentTime };
    }
    createBuffer(_, length, rate) {
      const pcm = new Float32Array(length);
      return { length, duration: length / rate, getChannelData: () => pcm };
    }
    createBufferSource() {
      return {
        connect() {},
        stop() {},
        start(at) {
          this.at = at;
          nodes.push(this);
        },
      };
    }
    close() {}
  };
  let pending;
  const session = new AudioSession({
    settings: () => ({ tts: "Gemini" }),
    pose() {},
    caption() {},
    mark() {},
    notice: (m) => notices.push(m),
  });
  let done = false;
  const f = await fixture(t, (m) => {
    if (m.event === "done") done = true;
    session.receive(m);
  });
  const open = fs.open;
  let file;
  t.mock.method(fs, "open", async (...args) => (file = await open(...args)));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  session.begin();
  const id = session.out.id;
  for (let i = 0; i < 900; i++) {
    const packet = Buffer.alloc(4800);
    for (let j = 0; j < 2400; j++)
      packet.writeInt16LE((i * 2400 + j) % 32768, j * 2);
    await f.event(id, "pcm", i * 2400, packet);
  }
  await f.event(id, "done");
  assert.equal(done, false);
  assert.equal((await file.stat()).size, 900 * 4800);
  let count = 0;
  while (nodes.length) {
    assert.ok(nodes.length <= 16);
    assert.ok(session.out.until - ctx.currentTime <= 2.051);
    const node = nodes.shift();
    assert.ok(Math.abs(node.at - 0.05 - count / 24000) < 1e-7);
    for (const sample of node.buffer.getChannelData(0))
      assert.equal(sample, (count++ % 32768) / 32768);
    ctx.currentTime = node.at + node.buffer.duration;
    node.onended();
    await pending;
  }
  assert.equal(count, 90 * 24000);
  assert.equal(done, true);
  assert.deepEqual(notices, []);
  // Simulate the Web Audio clock reaching the scheduled completion timer.
  t.mock.timers.tick(2500);
  assert.equal(session.out, null);
  await f.route({ kind: "reset" });
  assert.equal(file.fd, -1);
});

test("Stop, replacement, provider failure and reset discard pending and late audio", async (t) => {
  const { action, event, messages, route } = await fixture(t);
  const packet = Buffer.alloc(480000);
  const open = fs.open,
    files = [];
  t.mock.method(fs, "open", async (...args) => {
    const file = await open(...args);
    files.push(file);
    return file;
  });
  for (const id of ["a", "b", "c", "d"]) {
    action(id, "open");
    await event(id, "pcm", 0, packet, 44100);
    assert.equal(messages.at(-1).rate, 44100);
    if (id === "a") action(id, "close");
    if (id === "c") event(id, "error", 0, "provider error");
  }
  const length = messages.length;
  await action("b", "played", 0);
  await event("a", "pcm", 240000, packet);
  await event("c", "done");
  assert.equal(messages.length, length);
  await route({ kind: "reset" });
  assert.equal(files.length, 4);
  assert.ok(files.every((file) => file.fd === -1));
});

test("a storage failure stops only the affected stream and closes the transport", async (t) => {
  const { action, event, messages, commands } = await fixture(t);
  t.mock.method(fs, "open", async () => {
    throw Error("disk full");
  });
  action("a", "open");
  await event("a", "pcm", 0, Buffer.alloc(2));
  assert.equal(messages.at(-1).event, "error");
  assert.match(messages.at(-1).data, /disk/);
  assert.equal(commands.at(-1).kind, "close");
});

test("the avatar keeps moving when Windows stops frames in the hidden chat", async (t) => {
  globalThis.window = { zw: { send() {} } };
  const { AudioSession } = await import("../ui/audio.mjs");
  globalThis.requestAnimationFrame = () => 1; // never runs
  globalThis.cancelAnimationFrame = () => {};
  let looks = 0;
  globalThis.AudioContext = class {
    currentTime = 0;
    createGain = () => ({ connect: (d) => d });
    createAnalyser = () => ({ connect() {}, getFloatTimeDomainData() {} });
    getOutputTimestamp() {
      looks++;
      return { contextTime: 0 };
    }
    close() {}
  };
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const session = new AudioSession({
    settings: () => ({ tts: "Gemini" }),
    pose() {},
    caption() {},
  });
  session.begin();
  for (let i = 0; i < 50; i++) t.mock.timers.tick(20);
  assert.ok(looks >= 50, "at least 50 updates a second");
  session.stopOutput();
  const stopped = looks;
  t.mock.timers.tick(100);
  assert.equal(looks, stopped);
});
