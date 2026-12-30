import { Conversation } from "../ui/core.mjs";
import test from "node:test";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import agent from "../desktop/agent.cjs";
import bonds from "../desktop/bonds.cjs";
import profiles from "../desktop/characters.cjs";
const home = mkdtempSync(path.join(tmpdir(), "zw-worker-"));
const request = (id) => ({
  id,
  character: "Yumi",
  history: [{ role: "user", text: "こんにちは" }],
});
// What OpenAI streams back, and a request read as one list of messages.
const responses = (delta) =>
  "data: " +
  JSON.stringify({ type: "response.output_text.delta", delta }) +
  '\n\ndata: {"type":"response.completed"}\n\n';
const sentBody = ({ body }) => {
  const sent = JSON.parse(body);
  const system = { role: "system", content: sent.instructions };
  return sent.input ? { ...sent, messages: [system, ...sent.input] } : sent;
};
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
    body = sentBody(opts);
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(body.model, "gpt-6.1-terra");
    assert.deepEqual(body.reasoning, { effort: "none" });
    return new Response(responses("answer"));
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
  assert.equal(events[0].value, "Let me write that.\n", "says so first");
  assert.deepEqual(events[1].value, { id: "call_1", name: "write_file" });
  assert.ok(
    events.some(
      (e) =>
        e.kind === "toolComplete" &&
        e.id === 12 &&
        e.value.id === "call_1" &&
        !e.value.failed,
    ),
  );
  assert.deepEqual(
    events.filter((e) => e.kind === "done").map((e) => e.id),
    [12, 13, 14, 15, 16, 30, 31, 32, 33, 34, 17, 18, 19],
  );
  assert.deepEqual(
    events
      .filter((e) => e.kind === "delta" && e.id === 12)
      .map((e) => e.value)
      .join("")
      .trim()
      .split(/\n+/),
    ["Let me write that.", "Task complete."],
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
    const body = sentBody(opts);
    calls.push(body);
    const editing = calls.length === 2;
    if (editing) await gate.promise;
    const content = editing ? "What time is it?" : "Here’s the time.";
    return new Response(responses(content));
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
  assert.equal(
    calls[0].messages.at(-1).content.at(-1).image_url,
    "data:image/jpeg;base64,YQ==",
  );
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

test("Claude and DeepSeek keep image labels paired with uploads on their own endpoints", async (t) => {
  t.after(() => agent.quit());
  const images = [
    { id: 2, url: "data:image/jpeg;base64,YQ==" },
    { id: 1, url: "data:image/jpeg;base64,Yg==" },
  ];
  let call;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    call = {
      url,
      body: JSON.parse(opts.body),
      auth: opts.headers.Authorization,
      key: opts.headers["x-api-key"],
    };
    if (url.endsWith("/messages"))
      return new Response(
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"answer"}}\n\ndata: {"type":"message_stop"}\n\n',
      );
    return new Response(
      'data: {"choices":[{"delta":{"content":"answer"}}]}\n\ndata: [DONE]\n\n',
    );
  });
  for (const [provider, url, model] of [
    ["Claude", "https://api.anthropic.com/v1/messages", "claude-sonnet-4-6"],
    ["DeepSeek", "https://api.deepseek.com/chat/completions", "deepseek-flash"],
  ]) {
    const events = [];
    await agent.run(
      {
        ...request(25),
        hermes: false,
        provider,
        images,
        history: [
          { role: "user", text: "Hello" },
          { role: "assistant", text: "Hi" },
          { role: "user", text: "[Image #1] vs [Image #2]" },
        ],
      },
      home,
      async (p) => "fake-" + p,
      (_, e) => events.push(e),
    );
    assert.equal(events.at(-1).kind, "done");
    assert.equal(call.url, url);
    if (provider === "Claude") {
      assert.equal(call.key, "fake-Claude");
      assert.equal(call.auth, undefined);
      assert.equal(
        call.body.messages.at(-2).content[0].cache_control.type,
        "ephemeral",
      );
    } else assert.equal(call.auth, "Bearer fake-" + provider);
    assert.equal(call.body.model, model);
    assert.equal(call.body.store, undefined);
    assert.deepEqual(
      call.body.messages
        .at(-1)
        .content.map(
          (p) =>
            p.text ||
            p.image_url?.url ||
            "data:" + p.source.media_type + ";base64," + p.source.data,
        ),
      [
        "[Image #1] vs [Image #2]",
        "[Image #2]",
        images[0].url,
        "[Image #1]",
        images[1].url,
      ],
    );
  }
});

test("a greeting after visual chat preserves past evidence without resending pixels", async (t) => {
  t.after(() => agent.quit());
  const calls = [];
  t.mock.method(globalThis, "fetch", async (_, opts) => {
    calls.push(sentBody(opts).messages);
    return new Response(responses("ok"));
  });
  const c = new Conversation();
  for (const [text, frame] of [
    [
      "Anh có thấy mình đang mặc cái áo màu gì không?",
      "data:image/jpeg;base64,YQ==",
    ],
    ["Ok, giờ kể cái gì đó vui vui nghe đi."],
    ["xin chào"],
  ]) {
    const id = c.start(text, "text");
    if (frame) c.pendingFrame = "camera";
    await agent.run(
      {
        ...request(id),
        hermes: false,
        source: "text",
        frame,
        frameSource: c.pendingFrame,
        history: c.modelHistory(),
      },
      home,
      async () => "fake",
      (_, event) => c.accept(event),
    );
  }
  assert.equal(calls.length, 3);
  assert.equal(calls[0].at(-1).content[1].text, "[Fresh camera snapshot]");
  for (const messages of calls.slice(1)) {
    assert.equal(messages[0].content, calls[0][0].content);
    assert.match(messages[1].content, /Earlier attachment: camera snapshot/);
    assert.doesNotMatch(JSON.stringify(messages), /image_url|base64/);
  }
  assert.equal(calls[2].at(-1).content, "xin chào");
});

test("OpenAI shares a per-chat cache key and stable prefix without replaying images on unrelated turns", async (t) => {
  t.after(() => agent.quit());
  const calls = [];
  t.mock.method(globalThis, "fetch", async (_, opts) => {
    calls.push(sentBody(opts));
    return new Response(responses("ok"));
  });
  const chatId = crypto.randomUUID();
  for (const [i, frameSource] of [
    "camera",
    "earlier camera",
    null,
    null,
  ].entries()) {
    await agent.run(
      {
        ...request(100 + i),
        hermes: false,
        // Later chats with the same character reuse the cached prompt.
        chatId: i === 2 ? crypto.randomUUID() : chatId,
        characterId: "yumi",
        private: i === 3,
        frameSource,
        frame: frameSource ? "data:image/jpeg;base64,YQ==" : undefined,
      },
      home,
      async () => "fake",
      () => {},
    );
  }
  assert.equal(calls.length, 4);
  for (const call of calls.slice(0, 3)) {
    assert.equal(call.prompt_cache_key, "zw-yumi");
    assert.deepEqual(call.messages[0], calls[0].messages[0]);
  }
  assert.equal(calls[3].prompt_cache_key, undefined);
  assert.match(
    calls[1].messages.at(-1).content[1].text,
    /Buffered camera snapshot.*not live/,
  );
  assert.doesNotMatch(JSON.stringify(calls[2]), /image_url|base64/);
});

function companions() {
  const records = {};
  const bond = (id) => (records[id] ??= bonds.create());
  return {
    records,
    characters: profiles.defaults,
    bond,
    note: (id, note) => bonds.note(bond(id), note),
    talked: (id) => bonds.talked(bond(id)),
  };
}
const openAI = (text) => new Response(responses(text));

test("a character remembers alone, asks another one and reads the app guide", async (t) => {
  t.after(() => agent.quit());
  const shared = companions(),
    calls = [],
    events = [];
  bonds.note(shared.bond("kinako"), {
    kind: "remember",
    about: "secret",
    text: "party on Friday",
  });
  const replies = [
    "Let me ask her!\n[remember name: Linh]\n[ask kinako: How do I bake?]\nShe says no.",
    "[happy:nod] Use butter! [remember name: Wrong]",
    "Kinako says use butter.",
    "Let me check.\n[guide: voice]",
    "Open Settings, then Voice.\n[guide: again]",
  ];
  t.mock.method(globalThis, "fetch", async (_, opts) => {
    calls.push(sentBody(opts));
    return openAI(replies[calls.length - 1]);
  });
  const run = (text) =>
    agent.run(
      {
        ...request(1),
        history: [{ role: "user", text }],
        chatId: crypto.randomUUID(),
        characterId: "yumi",
        profile: profiles.defaults.yumi,
        companions: shared,
        hermes: false,
      },
      home,
      async () => "fake",
      (_, event) => events.push(event),
    );
  await run("I'm Linh. Ask Kinako how to bake.");
  const shown = () =>
    events
      .filter((e) => e.kind === "delta")
      .map((e) => e.text)
      .join("|");
  assert.equal(shown(), "Let me ask her!|Kinako says use butter.");
  assert.equal(events.filter((e) => e.kind === "done").length, 1);
  assert.equal(
    events.find((e) => e.kind === "tool").text.name,
    "Asking kinako",
  );
  const system = calls.map((call) => call.messages[0].content);
  assert.match(system[1], /Your name is Kinako[\s\S]*party on Friday/);
  assert.doesNotMatch(system[0] + system[2], /party on Friday/);
  assert.equal(calls[1].prompt_cache_key, "zw-kinako");
  assert.match(
    calls[2].messages.at(-1).content,
    /Kinako answered: Use butter!/,
  );
  // The second pass only adds to the first, so its prefix is cached.
  assert.deepEqual(calls[2].messages.slice(0, 2), calls[0].messages);
  assert.equal(shared.records.yumi.memories[0].text, "Linh");
  assert.equal(shared.records.kinako.memories.length, 1);
  assert.equal(shared.records.kinako.score, 1, "being asked changes nothing");

  events.length = 0;
  await run("How do I set up voice?");
  assert.equal(shown(), "Let me check.|Open Settings, then Voice.");
  assert.equal(calls.length, 5, "one lookup round per message");
  assert.match(calls[3].messages[0].content, /name: Linh/, "a new chat knows");
  assert.doesNotMatch(calls[3].messages[0].content, /Fixing problems/);
  assert.match(calls[4].messages.at(-1).content, /Fixing problems/);
});

test("Claude caches the character apart from the relationship, and private chats keep nothing", async (t) => {
  t.after(() => agent.quit());
  const shared = companions(),
    calls = [];
  t.mock.method(globalThis, "fetch", async (_, opts) => {
    calls.push(JSON.parse(opts.body));
    return new Response(
      "data: " +
        JSON.stringify({
          type: "content_block_delta",
          delta: { type: "text_delta", text: "Hi!\n[remember name: Linh]" },
        }) +
        '\n\ndata: {"type":"message_stop"}\n\n',
    );
  });
  const run = (extra) =>
    agent.run(
      {
        ...request(1),
        provider: "Claude",
        chatId: crypto.randomUUID(),
        characterId: "yumi",
        profile: profiles.defaults.yumi,
        companions: shared,
        hermes: false,
        ...extra,
      },
      home,
      async () => "fake",
      () => {},
    );
  await run({ private: true });
  assert.deepEqual(shared.records, {});
  assert.equal(typeof calls[0].system, "string");
  assert.doesNotMatch(calls[0].system, /YOU AND THE USER/);
  await run();
  await run();
  const [, before, after] = calls.map((call) => call.system);
  assert.equal(before.length, 2);
  assert.ok(before.every((block) => block.cache_control && block.text));
  assert.deepEqual(before[0], after[0]);
  assert.match(after[1].text, /name: Linh/);
});

test("a character can write first, pass, or be interrupted by the user", async (t) => {
  t.after(() => agent.quit());
  const calls = [];
  let answer = "[happy:wave] How did it go?\n[remember name: Wrong]";
  t.mock.method(globalThis, "fetch", async (_, opts) => {
    calls.push(sentBody(opts));
    if (answer) return openAI(answer);
    return new Promise((_, reject) =>
      opts.signal.addEventListener("abort", () => reject(Error("aborted"))),
    );
  });
  const shared = { ...companions(), reaches: () => true };
  const write = (history = []) =>
    agent.reachOut(
      {
        provider: "OpenAI",
        method: "key",
        characterId: "mizune",
        profile: profiles.defaults.mizune,
        companions: shared,
        history,
      },
      "You meant to bring this up now: ask about the exam",
      async () => "fake",
    );
  const history = [
    { role: "assistant", text: "Cut off" },
    { role: "user", text: "Exam today", at: Date.now() },
    { role: "assistant", text: "Good luck!" },
  ];
  assert.equal(await write(history), "How did it go?");
  assert.equal(shared.records.mizune.memories.length, 0, "keeps no notes");
  const { messages, prompt_cache_key } = calls[0];
  assert.equal(prompt_cache_key, "zw-mizune");
  assert.deepEqual(
    messages.map((m) => m.role),
    ["system", "user", "assistant", "user"],
  );
  assert.match(messages[0].content, /You are Mizune[\s\S]*Just met/);
  assert.match(messages[0].content, /\[later YYYY/);
  assert.match(messages.at(-1).content, /ask about the exam/);

  for (answer of ["[skip]", "Skip.", "x".repeat(600)])
    assert.equal(await write(), "");
  answer = "";
  const waiting = write();
  await new Promise((resolve) => setTimeout(resolve, 20));
  agent.stop();
  assert.equal(await waiting, undefined);
});

test("the spoken language is read from the chat, and only a known code counts", async (t) => {
  t.after(() => agent.quit());
  let answer = "vi",
    sent;
  t.mock.method(globalThis, "fetch", async (_, opts) => {
    sent = sentBody(opts);
    return answer ? openAI(answer) : new Response("", { status: 500 });
  });
  const read = () =>
    agent.language(
      { provider: "OpenAI", method: "key" },
      [
        { role: "user", text: "Hom nay met qua" },
        { role: "assistant", text: "Thương ghê" },
      ],
      ["en", "vi"],
      async () => "fake",
    );
  assert.equal(await read(), "vi");
  assert.match(sent.messages[1].content, /^User: Hom nay met qua\nCompanion:/);
  answer = "`EN`.";
  assert.equal(await read(), "en");
  answer = "Klingon";
  assert.equal(await read(), "auto");
  answer = "";
  assert.equal(await read(), undefined);
});
