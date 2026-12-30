import { firstModel } from "../ui/providers.mjs";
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
  assert.equal(plan("gpt-6.1-terra"), "none");
  assert.equal(plan("gpt-6-luna"), "none");
  const list = ["gpt-6.2-sol", "gpt-6-luna", "gpt-6.1-terra"];
  const offer = (slugs) => firstModel(slugs.map((slug) => ({ slug })));
  assert.equal(offer(list), "gpt-6.1-terra");
  assert.equal(offer(list.slice(0, 2)), "gpt-6-luna");
  assert.equal(offer(list.slice(0, 1)), "gpt-6.2-sol");
  assert.equal(firstModel(), undefined);
  assert.equal(plan("gpt-5.6"), "none");
  assert.equal(agent.thinking({ provider: "Claude" }), "none");
  assert.equal(agent.thinking({ provider: "DeepSeek" }), "none");
  assert.equal(agent.thinking({ provider: "OpenAI", method: "key" }), "none");
});
