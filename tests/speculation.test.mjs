import assert from "node:assert/strict";
import test from "node:test";
import { Draft } from "../scripts/trial.mjs";
const base = {
  text: "Book Friday",
  language: "en",
  context: 1,
  vision: 0,
  persona: "Yumi",
  model: "fixture",
  voice: "test",
  output: "talk",
};
test("revision, permission revocation and context changes prevent draft promotion", () => {
  for (const change of [
    { text: "Book Saturday" },
    { text: "do not book Friday" },
    { text: "Book Friday?" },
    { vision: 1 },
    { context: 2 },
    { voice: "new" },
  ]) {
    const trial = new Draft();
    const id = trial.start(base);
    trial.collect(id, "Friday", new Uint8Array(400));
    assert.equal(trial.commit({ ...base, ...change }), null);
    assert.equal(trial.collect(id, "late"), false);
  }
});
test("speculative tool proposals and stale audio never reach output", () => {
  const trial = new Draft();
  const id = trial.start(base);
  assert.equal(trial.collect(id, "booked", null, true), false);
  assert.equal(trial.commit(base), null);
  const second = trial.start(base);
  trial.collect(second, "Do you mean Friday?");
  trial.resume();
  assert.equal(trial.collect(second, "late"), false);
  assert.equal(trial.start(base), null);
});
test("an exact read-only draft can be promoted once", () => {
  const trial = new Draft();
  const id = trial.start(base);
  trial.collect(id, "Which Friday?");
  assert.deepEqual(trial.commit({ ...base, text: "Book   Friday" }), {
    text: "Which Friday?",
    pcm: null,
  });
  assert.equal(trial.commit(base), null);
});
