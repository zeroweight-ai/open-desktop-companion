import test from "node:test";
import assert from "node:assert/strict";
import voices from "../desktop/voices.cjs";

const audio = new ArrayBuffer(32);
const clone = { name: "Example", format: "wav", audio, consent: true };
const reply = (data) => Response.json(data);

test("Cartesia pages use the saved key and distinguish organization voices", async () => {
  const result = await voices(
    { provider: "Cartesia", cursor: "previous" },
    (p) => p + "-key",
    (url, options) => {
      assert.equal(url.searchParams.get("starting_after"), "previous");
      assert.equal(options.headers.Authorization, "Bearer Cartesia-key");
      return reply({
        data: [{ id: "owned-voice", is_owner: true, name: "A" }],
        has_more: true,
        next_page: "next",
      });
    },
  );
  assert.equal(result.cursor, "next");
  assert.equal(result.items[0].custom, true);
});
test("ElevenLabs uses draft key and surfaces verification", async () => {
  const request = { provider: "ElevenLabs", draftKey: "draft" };
  const result = await voices(request, assert.fail, (url, options) => {
    assert.equal(options.headers["xi-api-key"], "draft");
    return reply({
      voices: [
        { voice_id: "voice-123", name: "A", category: "premade" },
        { voice_id: "voice-456", name: "B", category: "cloned" },
      ],
    });
  });
  assert.deepEqual(
    result.items.map((v) => v.custom),
    [false, true],
  );
  const added = await voices(
    { ...request, clone },
    assert.fail,
    (url, { body }) => {
      assert.equal(body.get("files").size, 32);
      return reply({ voice_id: "voice-123", requires_verification: true });
    },
  );
  assert.equal(added.verification, true);
});
test("Gemini requires consent audio and sends both recordings only on creation", async () => {
  const request = { provider: "Gemini", draftKey: "draft", clone };
  await assert.rejects(voices(request, assert.fail, assert.fail));
  const result = await voices(
    { ...request, clone: { ...clone, recording: audio } },
    assert.fail,
    (url, { body }) => {
      const { voice } = JSON.parse(body);
      assert.ok(voice.replicated.source_audio.data);
      assert.ok(voice.replicated.consent_audio.data);
      return reply({ id: "voice_test" });
    },
  );
  assert.equal(result.id, "voice_test");
});
test("invalid uploads never reach a provider", async () => {
  let sent = false;
  for (const change of [
    { consent: false },
    { audio: new ArrayBuffer(0) },
    { format: "exe" },
  ]) {
    await assert.rejects(
      voices(
        {
          provider: "Cartesia",
          draftKey: "draft",
          clone: { ...clone, ...change },
        },
        assert.fail,
        () => {
          sent = true;
        },
      ),
    );
  }
  assert.equal(sent, false);
});
test("a refused voice list says why", async () => {
  const list = (send) =>
    voices({ provider: "ElevenLabs", draftKey: "draft" }, assert.fail, send);
  const answer = (status, code) => () =>
    Response.json({ detail: { status: code } }, { status });
  for (const [send, message] of [
    [answer(401, "missing_permissions"), "access"],
    [answer(403, "insufficient_permissions"), "access"],
    [answer(401, "invalid_api_key"), "key"],
    [answer(500, "oops"), "service"],
    [() => Promise.reject(TypeError("fetch failed")), "offline"],
  ])
    await assert.rejects(list(send), { message });
});
