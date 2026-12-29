import test from "node:test";
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { PassThrough } from "node:stream";
import { EventEmitter } from "node:events";
import cli from "../desktop/claude.cjs";
import agent from "../desktop/agent.cjs";
const fixture = {
  provider: "Claude",
  method: "account",
  character: "Yumi",
  instructions: "Reply briefly.",
  history: [
    { role: "assistant", text: "Earlier" },
    { role: "user", text: "Describe [Image #1]" },
  ],
  parts: [
    { type: "text", text: "[Image #1]" },
    { type: "image_url", image_url: { url: "data:image/jpeg;base64,YQ==" } },
  ],
};
test("local CLI sends user data over stdin and streams only public text once", async (t) => {
  const output = [];
  let stdin = "";
  t.mock.method(childProcess, "spawn", (file, args, options) => {
    assert.equal(file, "fixture");
    assert.equal(args[args.indexOf("--tools") + 1], "");
    assert.ok(args.includes("--no-session-persistence"));
    assert.ok(args.includes("--safe-mode"));
    assert.equal(args.join(" ").includes("Describe"), false);
    assert.equal(options.shell, undefined);
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      exitCode: 0,
    });
    child.stdin.on("data", (d) => (stdin += d));
    child.stdin.on("end", () => {
      for (const delta of [
        { type: "thinking_delta", thinking: "hidden" },
        { type: "text_delta", text: "hello" },
      ])
        child.stdout.write(
          JSON.stringify({
            type: "stream_event",
            event: { type: "content_block_delta", delta },
          }) + "\n",
        );
      child.stdout.end(
        JSON.stringify({
          type: "result",
          subtype: "success",
          result: "hello",
        }) + "\n",
      );
      child.emit("close", 0);
    });
    return child;
  });
  await cli.stream(
    "fixture",
    fixture,
    new AbortController().signal,
    (...args) => output.push(args),
  );
  assert.deepEqual(output, [["delta", "hello"], ["done"]]);
  const { message } = JSON.parse(stdin);
  assert.match(message.content[0].text, /Earlier/);
  assert.equal(message.content[1].text, fixture.history[1].text);
  assert.equal(message.content[3].source.data, "YQ==");
});
test("subscription bypasses Hermes and API credentials and supports cancellation", async (t) => {
  let calls = 0;
  t.mock.method(cli, "run", async (req, signal, emit) => {
    calls++;
    assert.equal(req.parts[1].image_url.url, "data:image/jpeg;base64,YQ==");
    emit("delta", "Hello");
    await new Promise((resolve) =>
      signal.addEventListener("abort", resolve, { once: true }),
    );
    emit("done");
  });
  const events = [];
  let keyCalls = 0;
  const done = agent.run(
    {
      ...fixture,
      id: 3,
      source: "voice",
      hermes: true,
      images: [{ id: 1, url: "data:image/jpeg;base64,YQ==" }],
    },
    "",
    async () => {
      keyCalls++;
    },
    (_, e) => events.push(e),
  );
  agent.stop();
  await done;
  assert.equal(keyCalls, 0);
  assert.equal(calls, 1);
  assert.deepEqual(
    events.map((e) => e.kind),
    ["delta"],
  );
});
