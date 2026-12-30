import languages from "../desktop/languages.cjs";
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import create from "../desktop/speech.cjs";
function fixture() {
  const sockets = [],
    events = [];
  class Fake extends EventEmitter {
    readyState = 1;
    writes = [];
    constructor(url, opts) {
      super();
      this.url = url;
      this.opts = opts;
      sockets.push(this);
    }
    send(data) {
      this.writes.push(typeof data === "string" ? JSON.parse(data) : data);
    }
    receive(obj) {
      this.emit("message", Buffer.from(JSON.stringify(obj)), false);
    }
    close() {
      this.readyState = 3;
      this.emit("close");
    }
  }
  const route = create(
    async () => "FAKE_KEY",
    (_, v) => events.push(v),
    Fake,
  );
  return { sockets, events, route };
}
for (const provider of ["Deepgram", "ElevenLabs", "Gemini"]) {
  for (const manual of [false, true])
    test(provider + " " + (manual ? "manual" : "continuous"), async () => {
      const { sockets, events, route } = fixture();
      const req = { lane: "mic", id: 1 };
      await route({ ...req, provider, manual, kind: "open" });
      const [ws] = sockets;
      assert.ok(!ws.url.includes("FAKE_KEY"));
      await route({ ...req, kind: "write", data: new Uint8Array(2560) });
      ws.emit("open");
      if (provider === "Gemini") {
        assert.equal(
          ws.writes[0].setup.model,
          "models/gemini-transcribe-live-1",
        );
        ws.receive({ setupComplete: {} });
      }
      if (provider === "ElevenLabs")
        assert.match(ws.url, manual ? /strategy=manual/ : /strategy=vad/);
      if (provider === "Deepgram") {
        for (const event of [
          "StartOfTurn",
          "Update",
          "EagerEndOfTurn",
          "TurnResumed",
          "EndOfTurn",
        ])
          ws.receive({ event, transcript: "Testing" });
        assert.deepEqual(
          events.map((e) => e.event),
          ["ready", "start", "partial", "likely", "resume", "end"],
        );
      } else {
        for (const interim of [true, false])
          ws.receive(
            provider === "Gemini"
              ? {
                  serverContent: {
                    [interim
                      ? "interimInputTranscription"
                      : "inputTranscription"]: { text: "Testing" },
                  },
                }
              : {
                  message_type: interim
                    ? "partial_transcript"
                    : "committed_transcript",
                  text: "Testing",
                },
          );
        assert.deepEqual(
          events.map((e) => e.event),
          ["ready", "partial", "final"],
        );
      }
      if (manual) await route({ ...req, kind: "finish" });
      await route({ kind: "reset" });
      assert.equal(ws.readyState, 3);
    });
}
for (const provider of ["Cartesia", "ElevenLabs"])
  test(
    provider + " streamed playback, cancellation and stale data",
    async () => {
      const { sockets, events, route } = fixture();
      const req = { lane: "out", id: 1, provider, voice: "abcdefgh" };
      await route({ ...req, kind: "open" });
      const [ws] = sockets;
      ws.emit("open");
      await route({ ...req, kind: "write", data: "Hello " });
      await route({ ...req, kind: "finish", data: "there." });
      const end = ws.writes.at(-1);
      if (provider === "Cartesia") assert.equal(end.continue, false);
      if (provider === "ElevenLabs") assert.equal(end.flush, true);
      const play = (socket) =>
        socket.receive(
          provider === "Cartesia"
            ? { type: "chunk", data: "AAAA" }
            : { audio: "AAAA" },
        );
      play(ws);
      assert.equal(events.at(-1).event, "pcm");
      await route({ ...req, id: 2, kind: "open" });
      assert.ok(ws.writes.at(-1).cancel || ws.writes.at(-1).close_context);
      play(ws);
      assert.equal(events.length, 2);
      sockets[1].emit("open");
      play(sockets[1]);
      sockets[1].emit("error", Error());
      assert.equal(events.at(-1).event, "error");
      play(sockets[1]);
      assert.equal(events.length, 5);
    },
  );
const { spoken, unheard } = languages;
test("missing credentials never open a socket", async () => {
  let error;
  await create(
    async () => null,
    (_, e) => (error = e),
  )({ kind: "open", provider: "Deepgram", lane: "mic", id: 1 });
  assert.equal(error.event, "error");
});
test("Cartesia preview uses the unsaved key and voice for one request only", async () => {
  const { route, sockets, events } = fixture();
  const preview = {
    lane: "out",
    id: 1,
    provider: "Cartesia",
    voice: "test-voice-id",
  };
  await route({ ...preview, kind: "open", preview: true, testKey: "draft" });
  await route({ ...preview, kind: "finish", data: "Hello!" });
  sockets[0].emit("open");
  assert.equal(sockets[0].opts.headers["X-API-Key"], "draft");
  assert.equal(sockets[0].writes[0].voice.id, preview.voice);
  assert.equal(sockets[0].writes[0].continue, false);
  sockets[0].receive({ type: "chunk", data: "AAAAAA==" });
  sockets[0].receive({ done: true });
  assert.deepEqual(
    events.map((m) => m.event),
    ["ready", "pcm", "done"],
  );
  await route({ ...preview, id: 2, kind: "open" });
  assert.equal(sockets[1].opts.headers["X-API-Key"], "FAKE_KEY");
  await route({ kind: "reset" });
});

test("Gemini 3.8 Flash streams ordered PCM before the reply finishes", async (t) => {
  const { route, events } = fixture();
  const req = { lane: "out", id: 7 };
  const requests = [];
  const packet =
    'data: {"event_type":"step.delta","delta":{"type":"audio","data":"AQACAQ=="}}\r\n\r\n';
  let stream;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({ url, options, body: JSON.parse(options.body) });
    return new Response(
      new ReadableStream({
        start(controller) {
          stream = controller;
        },
      }),
    );
  });
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  t.after(() => route({ kind: "reset" }));
  await route({ ...req, kind: "open", provider: "Gemini" });
  await route({ ...req, kind: "write", data: "One." });
  await route({ ...req, kind: "finish", data: "Two." });
  await tick();
  assert.equal(requests.length, 1);
  const { url, options, body } = requests[0];
  assert.equal(
    url,
    "https://generativelanguage.googleapis.com/v1beta/interactions",
  );
  assert.equal(options.headers["x-goog-api-key"], "FAKE_KEY");
  assert.equal(body.model, "gemini-3.8-flash-tts");
  assert.equal(body.generation_config.speech_config[0].voice, "Kore");
  assert.equal(body.stream, true);
  assert.equal(body.store, false);
  stream.enqueue(Buffer.from(packet.slice(0, 25)));
  stream.enqueue(Buffer.from(packet.slice(25)));
  await tick();
  assert.deepEqual([...events.at(-1).data], [1, 0, 2, 1]);
  stream.close();
  await tick();
  assert.equal(requests[1].body.input[0].content[0].text, "Two.");
  stream.enqueue(Buffer.from(packet + packet));
  stream.close();
  await tick();
  assert.deepEqual(
    events.map((m) => m.event),
    ["ready", "pcm", "pcm", "pcm", "done"],
  );
  assert.deepEqual(
    events.map((m) => m.offset),
    [0, 0, 2, 4, 6],
  );
});

test("Gemini preview cancellation aborts the request and discards queued text", async (t) => {
  const { route, events } = fixture();
  let signal;
  const mock = t.mock.method(globalThis, "fetch", async (_, opts) => {
    signal = opts.signal;
    return new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(Error())),
    );
  });
  const req = { lane: "out", id: 2 };
  await route({
    ...req,
    kind: "open",
    provider: "Gemini",
    preview: true,
    testKey: "fixture",
    voice: "Puck",
  });
  await route({ ...req, kind: "write", data: "Test" });
  await route({ ...req, kind: "finish", data: "Discard" });
  await route({ ...req, kind: "close" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(signal.aborted, true);
  assert.equal(mock.mock.callCount(), 1);
  assert.deepEqual(
    events.map((m) => m.event),
    ["ready"],
  );
});

test("Gemini rejects empty audio streams", async (t) => {
  const { route, events } = fixture();
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("data: [DONE]\n\n"),
  );
  const req = { lane: "out", id: 4 };
  await route({ ...req, kind: "open", provider: "Gemini" });
  await route({ ...req, kind: "finish", data: "Test" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    events.map((m) => m.event),
    ["ready", "error"],
  );
});

test("a chat listens for its own language, and an empty one detects it", () => {
  const rows = (n) => Array.from({ length: n }, () => ({ text: "Chào em" }));
  assert.equal(spoken({ rows: [] }, "Gemini"), "auto");
  assert.equal(unheard({ rows: [] }), 0, "nothing to go by yet");
  assert.equal(unheard({ rows: rows(4) }), 4);
  const heard = { rows: rows(7), heard: { code: "vi", lines: 4 } };
  assert.equal(spoken(heard, "Gemini"), "vi");
  assert.equal(unheard(heard), 0, "no request for every message");
  assert.equal(unheard({ ...heard, rows: rows(8) }), 8);
  const picked = { ...heard, rows: rows(40), language: "ja" };
  assert.equal(spoken(picked, "Gemini"), "ja", "their choice wins");
  assert.equal(unheard(picked), 0);
  assert.equal(spoken({ ...picked, language: "lo" }, "Deepgram"), "vi");
  assert.equal(spoken({ heard: { code: "auto" } }, "Gemini"), "auto");
});
test("transcription language reaches every service, and automatic sends none", async () => {
  const open = async (provider, language) => {
    const { sockets, route } = fixture();
    await route({ lane: "mic", id: 1, provider, language, kind: "open" });
    sockets[0].emit("open");
    return {
      url: sockets[0].url,
      codes:
        sockets[0].writes[0]?.setup?.inputAudioTranscription?.languageCodes,
    };
  };
  for (const auto of [undefined, "auto", "klingon", "constructor"]) {
    const { url } = await open("Deepgram", auto);
    assert.match(url, /model=flux-general-multi-v1\.5&encoding/);
    assert.ok(!(await open("ElevenLabs", auto)).url.includes("language_code"));
    assert.deepEqual((await open("Gemini", auto)).codes, []);
  }
  assert.match((await open("Deepgram", "vi")).url, /&language_hint=vi&/);
  assert.match((await open("Deepgram", "zh")).url, /&language_hint=zh-CN&/);
  assert.match((await open("Deepgram", "en")).url, /model=flux-general-en&/);
  assert.match((await open("ElevenLabs", "vi")).url, /&language_code=vi&/);
  assert.deepEqual((await open("Gemini", "vi")).codes, ["vi-VN"]);
  // Deepgram has no Lao, so a choice made for another service is ignored.
  assert.ok(!(await open("Deepgram", "lo")).url.includes("language_hint"));
});

test("Deepgram listens but never speaks", async () => {
  const { sockets, events, route } = fixture();
  await route({ lane: "out", id: 1, provider: "Deepgram", kind: "open" });
  assert.equal(sockets.length, 0);
  assert.equal(events.at(-1).event, "error");
});
