import test from "node:test";
import assert from "node:assert/strict";
import checkKey from "../desktop/keycheck.cjs";
import { isConnected, keyPages, withVoice } from "../ui/providers.mjs";

const answer =
  (status, body = "") =>
  async () =>
    new Response(body, { status });

test("only a clear rejection marks a key invalid", async () => {
  const key = "test-key-1234";
  for (const provider of Object.keys(keyPages)) {
    assert.equal(await checkKey(provider, key, answer(200)), "ok");
    assert.equal(await checkKey(provider, key, answer(401)), "invalid");
    assert.equal(await checkKey(provider, key, answer(403)), "ok");
    assert.equal(await checkKey(provider, key, answer(503)), "ok");
  }
  assert.equal(
    await checkKey("Gemini", key, answer(400, '"reason":"API_KEY_INVALID"')),
    "invalid",
  );
  assert.equal(
    await checkKey("ElevenLabs", key, answer(401, "missing_permissions")),
    "ok",
  );
});

test("a key check reports lost connections and never sends pasted prose", async () => {
  const offline = async () => {
    throw Error();
  };
  assert.equal(await checkKey("OpenAI", "test-key-1234", offline), "offline");
  let sent = 0;
  const send = async () => (sent++, new Response());
  for (const value of ["", null, "short", "two words here", "key\r\nX: 1 long"])
    assert.equal(await checkKey("OpenAI", value, send), "invalid");
  assert.equal(sent, 0);
  await assert.rejects(checkKey("Unknown", "test-key-1234", send));
});

test("one key turns on listening and speaking without touching what works", () => {
  const settings = {
    llm: "OpenAI",
    asr: "Deepgram",
    tts: "ElevenLabs",
    methods: { llm: "account" },
    voices: { Gemini: "Puck" },
  };
  const connections = { keys: ["Gemini"], accounts: ["OpenAI"], models: [] };
  const both = withVoice(settings, "Gemini", { tts: false, asr: false });
  for (const role of ["llm", "tts", "asr"])
    assert.equal(isConnected(connections, both, role), true);
  assert.equal(both.voices.Gemini, "Puck");
  assert.equal(settings.tts, "ElevenLabs");
  assert.equal(
    withVoice(settings, "Gemini", { tts: true, asr: false }).tts,
    "ElevenLabs",
  );
  // Cartesia speaks but cannot listen.
  assert.equal(
    withVoice(settings, "Cartesia", { tts: false, asr: false }).asr,
    "Deepgram",
  );
});
