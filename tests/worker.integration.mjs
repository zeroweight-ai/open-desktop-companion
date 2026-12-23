import test from "node:test";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import agent from "../desktop/agent.cjs";
const home = mkdtempSync(path.join(tmpdir(), "zw-worker-"));
const request = (id) => ({
  id,
  character: "Yumi",
  history: [{ role: "user", text: "こんにちは" }],
});
test("worker crash is contained and new request starts a clean worker", async (t) => {
  t.after(() => agent.quit());
  const events = [];
  const send = (_, event) => events.push(event);
  agent.warm(home);
  process.kill(agent.pid());
  await new Promise((r) => setTimeout(r, 200));
  await agent.run(request(2), home, () => assert.fail(), send, true);
  assert.equal(events.at(-1).kind, "done");
  assert.deepEqual(readdirSync(home), []);
});
test("typed send wins over delayed agent stream", async (t) => {
  t.after(() => agent.quit());
  const events = [];
  const run = (id) =>
    agent.run(
      request(id),
      home,
      () => assert.fail(),
      (_, v) => events.push(v),
      true,
    );
  await Promise.all([run(1), run(2)]);
  assert.deepEqual(
    events.map((e) => e.id),
    [2, 2, 2, 2],
  );
});
test("Hermes maps visible context only and sends no tool definitions", async (t) => {
  t.after(() => agent.quit());
  let body;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    body = JSON.parse(opts.body);
    assert.equal(new URL(url).hostname, "api.openai.com");
    return new Response(
      'data: {"choices":[{"delta":{"content":"answer"}}]}\n\ndata: [DONE]\n\n',
    );
  });
  const events = [];
  await agent.run(
    { ...request(3), hermes: false },
    home,
    async () => "fake",
    (_, e) => events.push(e),
  );
  assert.equal(body.tools, undefined);
  assert.equal(body.store, false);
  assert.equal(body.messages.at(-1).content, "こんにちは");
  assert.equal(events[0].text, "answer");
  assert.equal(events.at(-1).kind, "done");
});

test("default Hermes route requires a provider credential before executing", async (t) => {
  t.after(() => agent.quit());
  const events = [];
  await agent.run(
    request(4),
    home,
    async () => null,
    (_, e) => events.push(e),
  );
  assert.deepEqual(
    events.map((e) => e.kind),
    ["auth"],
  );
});

test("Hermes AIAgent executes a real file tool, follows up and streams a final answer", () => {
  const exe =
    process.platform === "win32"
      ? "dist/python/python.exe"
      : "dist/python/bin/python3";
  const output = execFileSync(exe, ["-IB", "tests/hermes_probe.py", "dist"], {
    encoding: "utf8",
    timeout: 60000,
  });
  const events = output
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(events[0].value, "write_file");
  assert.ok(
    events.some(
      (e) => e.kind === "toolComplete" && e.id === 12 && e.value === null,
    ),
  );
  assert.deepEqual(
    events.filter((e) => e.kind === "done").map((e) => e.id),
    [12, 13, 14],
  );
  assert.equal(
    events
      .filter((e) => e.kind === "delta" && e.id === 12)
      .map((e) => e.value)
      .join("")
      .trim(),
    "Task complete.",
  );
});

test("Chat-only ChatGPT subscription streams Responses API and OpenRouter uses chat completions", async (t) => {
  t.after(() => agent.quit());
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    const body = JSON.parse(opts.body);
    assert.equal(body.store, false);
    if (url === "https://api.openai.com/v1/responses") {
      assert.equal(body.model, "fixture");
      assert.equal(body.input[0].content, "hello");
      return new Response(
        'data: {"type":"response.output_text.delta","delta":"hi"}\n\ndata: {"type":"response.completed"}\n\n',
      );
    }
    assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(body.model, "openai/gpt-4.1-mini");
    return new Response(
      'data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n',
    );
  });
  for (const provider of ["OpenAI", "OpenRouter"]) {
    const events = [];
    await agent.run(
      {
        provider,
        hermes: false,
        method: "account",
        id: 1,
        model: "fixture",
        character: "Yumi",
        history: [{ role: "user", text: "hello" }],
      },
      tmpdir(),
      async () => "mock",
      (_, v) => events.push(v),
    );
    assert.equal(events[0].text, "hi");
    assert.equal(events[1].kind, "done");
  }
});

test("Talk streams raw input first and processes edits independently without tools or images", async (t) => {
  t.after(() => agent.quit());
  const events = [],
    calls = [];
  const gate = Promise.withResolvers(),
    edited = Promise.withResolvers();
  const raw = "what thyme is it";
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    const body = JSON.parse(opts.body);
    calls.push(body);
    const editing = calls.length === 2;
    if (editing) await gate.promise;
    const content = editing ? "What time is it?" : "Here’s the time.";
    return new Response(
      "data: " +
        JSON.stringify({ choices: [{ delta: { content } }] }) +
        "\n\ndata: [DONE]\n\n",
    );
  });
  await agent.run(
    {
      ...request(100),
      source: "voice",
      hermes: false,
      history: [{ role: "user", text: raw }],
      frame: "data:image/jpeg;base64,YQ==",
    },
    home,
    async () => "fake",
    (channel, event) => {
      events.push(channel);
      if (channel === "refined") edited.resolve(event);
    },
  );
  assert.deepEqual(events, ["agent", "agent"]);
  assert.match(calls[0].messages[0].content, /phonetic similarity/);
  assert.equal(calls[0].messages.at(-1).content[0].text, raw);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].tools, undefined);
  assert.doesNotMatch(JSON.stringify(calls[1]), /image_url/);
  gate.resolve();
  assert.deepEqual(await edited.promise, {
    id: 100,
    original: raw,
    text: "What time is it?",
  });
});
