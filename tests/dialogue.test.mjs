import test from "node:test";
import assert from "node:assert/strict";
import { dialogue, promptFor } from "../desktop/dialogue.cjs";
import { Conversation, Updates, Transcript } from "../ui/core.mjs";
import { reaction } from "../ui/reactions.mjs";

function stream(parts) {
  const c = new Conversation();
  const id = c.start("question", "voice");
  let seq = 0;
  const emit = dialogue((kind, text) => {
    assert.ok(c.accept({ id, seq: ++seq, kind, text }));
  });
  for (const part of parts) emit("delta", part);
  emit("done");
  return c;
}

test("fragmented cues stay out of speech and history, retry removes the whole reply", () => {
  const input =
    "[happy:nod] Yes!\n[curious:tilt] What next?\n\nOne more thing.";
  for (const parts of [[input], [...input]]) {
    const c = stream(parts);
    assert.deepEqual(
      c.rows.map((m) => m.text),
      ["question", "Yes!", "What next?", "One more thing."],
    );
    assert.deepEqual(c.rows[2].cue, { emotion: "curious", action: "tilt" });
    assert.equal(c.retryQuestion().text, "question");
    assert.equal(c.rows.length, 1);
  }
});
test("lists, unknown tags and fenced examples stay literal", () => {
  const text =
    "[link](example)\n- one\n- two\n```js\n[happy:nod] Hey\n\n```\n[unknown:shake] hi";
  assert.equal(stream([...text]).rows[1].text, text);
});
test("real tool boundaries separate answers and private progress updates stop on cancel", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const notices = [];
  let now = 0;
  const updates = new Updates(
    (text) => notices.push(text),
    () => now,
  );
  updates.start();
  updates.tool("web_search");
  updates.tool("web_search");
  updates.tool("delegate_task");
  updates.completed++;
  assert.equal(notices.length, 2);
  assert.match(notices[1], /another agent/);
  now += 15000;
  t.mock.timers.tick(15000);
  assert.match(notices[2], /1 of 3/);
  updates.stop();
  t.mock.timers.tick(90000);
  assert.equal(notices.length, 3);
});
test("repeated openings prompt variation without quoting the conversation", () => {
  const row = { role: "assistant", text: "Great question! Private" };
  assert.match(promptFor([row, row]), /Vary/);
  assert.doesNotMatch(promptFor([row]), /Vary|Private/);
});
test("semantic accents return to neutral and leave lip sync and blinks intact", () => {
  for (const action of [
    "nod",
    "slow_nod",
    "double_nod",
    "shake",
    "surprise",
    "tilt",
  ]) {
    const cue = { emotion: "happy", action };
    assert.equal(reaction(cue, 200, 0), undefined);
    const pose = reaction(cue, 200);
    assert.ok(Object.values(pose).every(Number.isFinite));
    assert.equal(pose.MouthOpen, undefined);
    assert.equal(pose.EyeOpenL, undefined);
    assert.equal(reaction(cue, 2600), undefined);
  }
  assert.equal(reaction({ action: "nod" }, 240).HeadPitch, -10);
  assert.ok(reaction({ action: "shake" }, 120).HeadYaw > 0);
});

const sent = [];
globalThis.window = { zw: { send: (_, msg) => sent.push(msg) } };
const { AudioSession } = await import("../ui/audio.mjs");
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};
const starts = [];
globalThis.AudioContext = class {
  currentTime = 1;
  createGain() {
    return { gain: { setTargetAtTime() {} }, connect: (x) => x };
  }
  createAnalyser() {
    return { connect() {}, getFloatTimeDomainData() {} };
  }
  getOutputTimestamp() {
    return { contextTime: this.currentTime };
  }
  createBuffer(_, length, rate) {
    return {
      duration: length / rate,
      getChannelData: () => new Float32Array(length),
    };
  }
  createBufferSource() {
    return {
      connect() {},
      start(t) {
        starts.push(t);
      },
      stop() {},
    };
  }
  close() {}
};
function session() {
  sent.length = starts.length = 0;
  return new AudioSession({
    settings: () => ({ tts: "Deepgram" }),
    mark() {},
    caption() {},
    pose() {},
  });
}
test("finish-only speech starts early, drains each live row once, and cancels queued speech", () => {
  const a = session();
  const row = { text: "Yes! I" };
  a.reply(row);
  assert.equal(sent.at(-1).kind, "finish");
  assert.equal(sent.at(-1).data.trim(), "Yes!");
  row.text += " can.";
  a.reply(row, true);
  a.reply({ text: "Next." }, true);
  a.stopOutput("done");
  assert.equal(sent.at(-1).data.trim(), "I can.");
  a.stopOutput();
  assert.equal(a.queue.length, 0);
  assert.equal(
    sent.some((m) => m.data?.includes("Next")),
    false,
  );
});
test("local acknowledgment schedules inside the budget and yields to early PCM", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const a = session();
  const now = performance.now();
  a.begin();
  a.acknowledge(now - 400);
  t.mock.timers.tick(100);
  assert.ok(400 + 100 + (starts[0] - 1) * 1000 < 800);
  a.stopOutput();
  a.begin();
  a.acknowledge(now);
  a.receive({
    lane: "out",
    id: a.out.id,
    event: "pcm",
    seq: 1,
    offset: 0,
    data: new Uint8Array(480),
  });
  t.mock.timers.tick(1000);
  assert.equal(starts.length, 2);
  a.stopOutput();
});
test("likely endpoints stay local, resume cancels and commit reuses the acknowledgment", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const a = session();
  Object.assign(a.ui, {
    canAcknowledge: () => true,
    busy: () => false,
    live() {},
    submit(text, source, retry, last) {
      assert.equal(text, "Yes please");
      a.startReply(last, true);
    },
  });
  a.mic = {
    config: { manual: false },
    id: "mic",
    t: new Transcript(),
    last: performance.now() - 300,
  };
  const send = (seq, event) =>
    a.asr({ id: "mic", seq, event, data: "Yes please" });
  send(1, "likely");
  send(2, "resume");
  t.mock.timers.tick(600);
  assert.equal(starts.length, 0);
  send(3, "likely");
  t.mock.timers.tick(600);
  assert.equal(starts.length, 1);
  assert.equal(sent.length, 0);
  send(4, "end");
  t.mock.timers.tick(600);
  assert.deepEqual(
    sent.map((m) => m.kind),
    ["open"],
  );
  assert.equal(starts.length, 1);
  a.stopOutput();
});
test("tool events close the current message and preserve subsequent cues", () => {
  const c = new Conversation();
  const id = c.start("request", "text");
  let seq = 0;
  const emit = dialogue((kind, text) =>
    c.accept({ id, seq: ++seq, kind, text }),
  );
  emit("delta", "Sure.\n");
  emit("tool", "read_file");
  emit("toolComplete");
  emit("delta", "[curious:tilt] Here it is.");
  emit("done");
  assert.deepEqual(
    c.rows.map((m) => m.text),
    ["request", "Sure.", "Here it is."],
  );
  assert.equal(c.rows.at(-1).cue.action, "tilt");
});

test("Talk announces search and clock at commit without waiting for Hermes or repeating the notice", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const [question, tool, phrase] of [
    ["What time is it?", "terminal", /time/],
    ["Can you search the web for dinner ideas?", "web_search", /look that up/],
  ]) {
    const notices = [];
    const updates = new Updates((text) => notices.push(text));
    updates.start(question);
    assert.match(notices[0], phrase);
    updates.tool(tool);
    t.mock.timers.tick(2000);
    assert.equal(notices.length, 1);
    updates.stop();
    t.mock.timers.tick(30000);
    assert.equal(notices.length, 1);
  }
});
test("slow voice turns get a fallback and fast replies suppress it", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const messages = [];
  const updates = new Updates((text) => messages.push(text));
  updates.start("Hello");
  updates.stop();
  t.mock.timers.tick(1000);
  assert.deepEqual(messages, []);
  updates.start("Don't search the web.");
  assert.deepEqual(messages, []);
  t.mock.timers.tick(900);
  assert.equal(messages.length, 1);
  updates.stop();
});
test("refinements update voice history without changing the active reply or a later turn", () => {
  const c = new Conversation();
  const original = "what thyme is it";
  const id = c.start(original, "voice");
  const edit = { id, original, text: "What time is it?" };
  c.accept({ id, seq: 1, kind: "delta", text: "It's " });
  assert.equal(c.refine(edit), true);
  assert.equal(c.active.text, "It's ");
  assert.equal(c.rows[0].text, edit.text);
  c.accept({ id, seq: 2, kind: "done" });
  const next = c.start(original, "text");
  assert.equal(c.refine(edit), false);
  assert.equal(c.refine({ ...edit, id: next }), false);
  assert.equal(c.rows.at(-1).text, original);
});
