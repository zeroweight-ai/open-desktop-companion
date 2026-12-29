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
  assert.equal(profiles.instructions(settings.characters.yumi), "");
  const invalid = chats.newChat("missing");
  assert.equal(
    chats.update(book, { chat: invalid, activeId: invalid.id }),
    false,
  );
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
