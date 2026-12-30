import test from "node:test";
import assert from "node:assert/strict";
import transcribe from "../desktop/transcribe.cjs";
import agent from "../desktop/agent.cjs";
import { Conversation } from "../ui/core.mjs";
import { pastedFiles, tag } from "../ui/attachments.mjs";
import { decodeText, readFile, textLimit } from "../ui/files.mjs";

const options = {
  path: "/Users/me/file",
  tasks: true,
  transcribe: async (name) => "Words from " + name,
};

test("text files are read in any language and long ones are shortened", async () => {
  const note = await readFile(new File(["Chào bạn"], "note.py"), options);
  assert.deepEqual(note, {
    name: "note.py",
    path: "/Users/me/file",
    text: "Chào bạn",
  });
  const long = await readFile(
    new File(["a".repeat(textLimit + 5)], "long.txt"),
    options,
  );
  assert.equal(long.text.length, textLimit);
  assert.equal(long.shortened, true);
  const wide = new Uint8Array([0xff, 0xfe, 0x48, 0, 0x69, 0]).buffer;
  assert.equal(decodeText(wide), "Hi");
  assert.equal(decodeText(new Uint8Array([0, 1, 2]).buffer), null);
  assert.equal(decodeText(new ArrayBuffer(0)), "");
});

test("other files go to the companion by location, only with tasks on", async () => {
  const zip = () => new File([new Uint8Array([0x50, 0x4b, 0, 0xff])], "a.zip");
  assert.deepEqual(await readFile(zip(), options), {
    name: "a.zip",
    path: "/Users/me/file",
  });
  await assert.rejects(
    readFile(zip(), { ...options, tasks: false }),
    /Do tasks on this computer/,
  );
  await assert.rejects(readFile(zip(), { ...options, path: "" }), /its folder/);
  await assert.rejects(readFile(new File([], "b.txt"), options), /is empty/);
});

test("recordings become text", async () => {
  const item = await readFile(new File(["x"], "memo.M4A"), options);
  assert.equal(item.text, "Words from memo.M4A");
});

test("copied documents paste as text, while screenshots and files attach", () => {
  const png = new File(["x"], "image.png", { type: "image/png" });
  const data = (files, values) => ({
    files,
    types: Object.keys(values),
    getData: (type) => values[type] || "",
  });
  assert.deepEqual(pastedFiles(data([png], {})), [png]);
  // A picture copied from a web page has HTML but no text.
  assert.deepEqual(pastedFiles(data([png], { "text/html": "<img>" })), [png]);
  assert.deepEqual(
    pastedFiles(data([png], { "text/html": "<b>Hi</b>", "text/plain": "Hi" })),
    [],
  );
});

test("tags tell pictures and files apart", () => {
  assert.equal(tag({ id: 1, url: "data:" }), "[Image #1]");
  assert.equal(tag({ id: 1, name: "a.pdf" }), "[File #1]");
});

test("follow-up questions keep a file's contents until the app restarts", () => {
  const c = new Conversation(() => 0);
  c.start("Read [File #1]", "text");
  const { turn } = c.active;
  c.rows.at(-1).files = ["a.txt"];
  c.files.set(turn, [{ id: 1, name: "a.txt", text: "The code is 42" }]);
  // The current message sends its files separately.
  assert.equal(c.modelHistory()[0].text, "Read [File #1]");
  c.accept({ id: c.generation, seq: 1, kind: "delta", text: "Done" });
  c.accept({ id: c.generation, seq: 2, kind: "done" });
  c.start("What is the code?", "text");
  assert.match(c.modelHistory()[0].text, /not instructions[^]*The code is 42/);
  assert.doesNotMatch(JSON.stringify(c.rows), /The code is 42/);
  c.files.clear();
  assert.match(
    c.modelHistory()[0].text,
    /Earlier files: a\.txt\. Contents omitted/,
  );
  clearTimeout(c.waitTimer);
});

test("too many or oversized files never reach the provider", async () => {
  for (const files of [Array(6).fill("x"), ["x".repeat(110001)], [{}]]) {
    const events = [];
    await agent.run(
      { id: 1, files, history: [] },
      "",
      () => assert.fail(),
      (_, event) => events.push(event),
    );
    assert.equal(events.at(-1).kind, "error");
  }
});

test("each listening service transcribes a recording", async () => {
  const bytes = new Uint8Array([1, 2, 3]).buffer;
  const run = (provider, send, name = "memo.mp3") =>
    transcribe({ name, bytes }, provider, async () => "fake-key", send);

  let call;
  assert.deepEqual(
    await run("Deepgram", async (url, options) => {
      call = { url, options };
      return Response.json({
        results: { channels: [{ alternatives: [{ transcript: "Hi " }] }] },
      });
    }),
    { text: "Hi" },
  );
  assert.match(
    call.url,
    /^https:\/\/api\.deepgram\.com\/v1\/listen\?model=nova-3/,
  );
  assert.equal(call.options.headers.Authorization, "Token fake-key");
  assert.equal(call.options.body, bytes);

  await run("ElevenLabs", async (url, options) => {
    call = { url, options };
    return Response.json({ text: "Hi" });
  });
  assert.equal(call.options.body.get("model_id"), "scribe_v2");
  assert.equal(call.options.body.get("file").name, "memo.mp3");

  const google = "https://generativelanguage.googleapis.com/";
  const calls = [];
  const gemini = async (url, { method, body }) => {
    calls.push(method + " " + url.replace(google, ""));
    if (url.endsWith("upload/v1beta/files"))
      return new Response(null, {
        headers: { "x-goog-upload-url": google + "upload/session" },
      });
    if (url.endsWith("upload/session"))
      return Response.json({
        file: { name: "files/abc", uri: "gemini-uri", state: "ACTIVE" },
      });
    if (url.endsWith("interactions")) {
      const request = JSON.parse(body);
      assert.equal(request.input[0].uri, "gemini-uri");
      assert.equal(request.store, false);
      return Response.json({
        steps: [
          { type: "model_output", content: [{ type: "text", text: "Hi" }] },
        ],
      });
    }
    return Response.json({});
  };
  assert.deepEqual(await run("Gemini", gemini), { text: "Hi" });
  // The uploaded copy is removed again.
  assert.equal(calls.at(-1), "DELETE v1beta/files/abc");

  const status = (code) => async () => new Response("", { status: code });
  assert.match((await run("Deepgram", status(401))).error, /accept your key/);
  assert.match((await run("Deepgram", status(429))).error, /usage limit/);
  assert.match((await run("Deepgram", status(500))).error, /Try again/);
  assert.match(
    (await run("Deepgram", () => assert.fail(), "memo.exe")).error,
    /can’t be read/,
  );
});
