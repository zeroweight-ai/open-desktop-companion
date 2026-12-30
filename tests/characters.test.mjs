import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import avatars from "../desktop/avatars.cjs";
import profiles from "../desktop/characters.cjs";
import chats from "../desktop/chats.cjs";

test("custom characters keep their chat ID and isolate prompt, knowledge and voice", () => {
  const id = crypto.randomUUID();
  const profile = {
    name: "Nova",
    prompt: "Be brief.",
    knowledge: "Today is a holiday.",
    voice: { provider: "Deepgram", id: "aura-2-luna-en" },
  };
  const settings = {
    characters: { ...profiles.defaults, [id]: profile },
    tts: "Gemini",
    voices: { Gemini: "Kore" },
  };
  const book = chats.initialize({ settings }, "yumi");
  const chat = chats.newChat(id);
  assert.ok(chats.update(book, { chat, activeId: chat.id }));
  profile.name = "Renamed";
  assert.equal(chats.activeChat(book).character, id);
  assert.equal(profiles.speech(settings, id).voices.Deepgram, profile.voice.id);
  assert.equal(profiles.speech(settings, "yumi").tts, "Gemini");
  assert.match(profiles.instructions(profile), /Be brief.[\s\S]*holiday/);
  assert.match(
    profiles.instructions(settings.characters.yumi),
    /You are Yumi[\s\S]*Zera is an energetic/,
  );
  assert.equal(profiles.instructions({ name: "Blank" }), "");
  const invalid = chats.newChat("missing");
  assert.equal(
    chats.update(book, { chat: invalid, activeId: invalid.id }),
    false,
  );
});
test("new profiles start with Zera", () => {
  assert.equal(Object.keys(profiles.defaults)[0], "zera");
});
test("built-in characters have fitting Gemini voices by default", () => {
  const settings = {
    characters: structuredClone(profiles.defaults),
    tts: "Gemini",
    voices: { Gemini: "Kore" },
  };
  for (const id of Object.keys(profiles.defaults))
    assert.equal(
      profiles.speech(settings, id).voices.Gemini,
      id === "ryo" ? "Puck" : "Sulafat",
    );
  assert.equal(profiles.speech(settings, "custom").voices.Gemini, "Kore");
  // A chosen voice wins, and other services keep their own default.
  settings.characters.ryo.voice = { provider: "Gemini", id: "voice_mine" };
  assert.equal(profiles.speech(settings, "ryo").voices.Gemini, "voice_mine");
  settings.tts = "ElevenLabs";
  assert.equal(profiles.speech(settings, "yumi"), settings);
});
test("every built-in character has notes that fit the settings form", () => {
  for (const [id, { name, prompt, knowledge }] of Object.entries(
    profiles.defaults,
  )) {
    assert.ok(new RegExp("^You are \\**" + name + "\\b").test(prompt), id);
    assert.ok(prompt.length <= 6000, id);
    assert.ok(knowledge.length <= 16000, id);
    assert.ok(!knowledge.includes("- " + name + " is"), id);
  }
});
test("saved profiles gain new characters without losing changes", () => {
  const voice = { provider: "Gemini", id: "voice_1", name: "Mine" };
  const custom = { name: "Nova", avatar: "a" };
  const saved = {
    yumi: { name: "Yumi", prompt: "", knowledge: "", voice },
    mizune: { name: "Mizune", prompt: "Be brief." },
    nova: custom,
  };
  const next = profiles.upgrade(structuredClone(saved));
  assert.deepEqual(Object.keys(next), [
    ...Object.keys(profiles.defaults),
    "nova",
  ]);
  assert.deepEqual(next.yumi, { ...profiles.defaults.yumi, voice });
  assert.deepEqual(next.mizune, saved.mizune);
  assert.deepEqual(next.nova, custom);
  // Notes cleared after the upgrade stay cleared.
  next.yumi.prompt = next.yumi.knowledge = "";
  assert.equal(profiles.upgrade(next).yumi.prompt, "");
  const replaced = { yumi: { name: "Yumi", avatar: "b" } };
  assert.equal(profiles.upgrade(replaced).yumi.prompt, undefined);
  assert.deepEqual(profiles.upgrade(), profiles.defaults);
});
test("avatar storage copies files, rejects invalid paths and preserves a replaced avatar on rollback", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "zw-profile-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const store = avatars(home);
  const settings = {
    character: "yumi",
    characters: structuredClone(profiles.defaults),
  };
  const first = crypto.randomUUID();
  settings.characters.yumi.avatar = first;
  const uploads = { yumi: Uint8Array.of(1, 2, 3).buffer };
  store.stage(profiles.defaults, settings, uploads).commit();
  const next = structuredClone(settings);
  next.characters.yumi.avatar = "../outside";
  assert.throws(() => store.stage(settings.characters, next, uploads));
  next.characters.yumi.avatar = crypto.randomUUID();
  store.stage(settings.characters, next, uploads).rollback();
  assert.deepEqual([...(await store.read(first))], [1, 2, 3]);
  assert.throws(() => store.read("../outside"));
});
