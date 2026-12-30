import test from "node:test";
import assert from "node:assert/strict";
import agent from "../desktop/agent.cjs";

test("replies use the lowest thinking level each model accepts", () => {
  const plan = (model) =>
    agent.thinking({ provider: "OpenAI", method: "account", model });
  assert.equal(plan("gpt-6.2-sol"), "low");
  assert.equal(plan("gpt-6.1-sol"), "low");
  assert.equal(plan("gpt-6-astra"), "low");
  assert.equal(plan("a-future-model"), "low");
  assert.equal(plan("gpt-6-sol"), "none");
  assert.equal(plan("gpt-5.6"), "none");
  assert.equal(agent.thinking({ provider: "Claude" }), "none");
  assert.equal(agent.thinking({ provider: "DeepSeek" }), "none");
  // GPT-4.1 mini rejects a thinking level.
  assert.equal(
    agent.thinking({ provider: "OpenAI", method: "key" }),
    undefined,
  );
});
