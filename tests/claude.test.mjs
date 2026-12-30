import test from "node:test";
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import agent from "../desktop/agent.cjs";
import { accounts, providers } from "../ui/providers.mjs";

test("Claude connects with an API key only", async (t) => {
  assert.ok(providers.llm.includes("Claude"));
  assert.ok(!accounts.includes("Claude"));
  // A request left over from the old plan sign-in must not start anything.
  const spawn = t.mock.method(childProcess, "spawn", () => {
    throw Error("Started a process");
  });
  const events = [];
  let keyCalls = 0;
  await agent.run(
    {
      id: 1,
      provider: "Claude",
      method: "account",
      character: "Kinako",
      history: [{ role: "user", text: "Hello" }],
      source: "text",
      hermes: true,
    },
    "",
    async () => {
      keyCalls++;
    },
    (_, event) => events.push(event),
  );
  assert.equal(events[0].text, "This service needs an API key.");
  assert.equal(events[0].kind, "auth");
  assert.equal(keyCalls, 0);
  assert.equal(spawn.mock.callCount(), 0);
});
