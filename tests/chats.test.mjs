import test from "node:test";
import assert from "node:assert/strict";
import chats from "../desktop/chats.cjs";
import { Conversation } from "../ui/core.mjs";

test("legacy histories migrate once and only preset progress rows disappear", () => {
  const book = chats.initialize(
    {
      history: {
        yumi: [
          { role: "user", text: "Hello\n world" },
          { role: "assistant", text: "Give me a moment.", progress: true },
          { role: "assistant", text: "Give me a moment." },
        ],
        mizune: [{ role: "user", text: "Another topic" }],
      },
    },
    "mizune",
  );
  const selected = chats.activeChat(book);
  assert.equal(selected.character, "mizune");
  const yumi = book.chats.find((chat) => chat.character === "yumi");
  assert.equal(chats.titleFor(yumi), "Give me a moment.");
  assert.equal(yumi.rows.length, 2);
  assert.equal(yumi.rows[1].character, "yumi");
  assert.equal(yumi.rows[1].text, "Give me a moment.");
  assert.ok(
    chats.update(book, {
      chat: selected,
      activeId: selected.id,
      deleted: yumi.id,
    }),
  );
  const loaded = chats.initialize(JSON.parse(JSON.stringify(book)), "yumi");
  assert.equal(loaded.chats.length, 1);
  assert.equal(loaded.activeChat, selected.id);
});

test("renaming an inactive chat preserves selection and deletion requires a replacement", () => {
  const book = chats.initialize({}, "yumi");
  const original = chats.activeChat(book);
  const other = chats.newChat("mizune");
  other.updated = original.updated + 1;
  assert.ok(chats.update(book, { chat: other, activeId: other.id }));
  assert.ok(
    chats.update(book, {
      chat: { ...original, title: "Trip" },
      activeId: other.id,
    }),
  );
  assert.equal(chats.titleFor(book.chats[1]), "Trip");
  assert.equal(chats.activeChat(book), other);
  assert.equal(
    chats.update(book, {
      chat: original,
      activeId: other.id,
      deleted: other.id,
    }),
    false,
  );
  assert.ok(
    chats.update(book, {
      chat: original,
      activeId: original.id,
      deleted: other.id,
    }),
  );
  assert.deepEqual(book.chats, [original]);
});

test("a saved chat cannot switch characters, even before its first message", () => {
  const book = chats.initialize({}, "yumi");
  const original = chats.activeChat(book);
  assert.equal(
    chats.update(book, {
      chat: { ...original, character: "mizune" },
      activeId: original.id,
    }),
    false,
  );
  assert.equal(chats.activeChat(book).character, "yumi");
});

test("switching sessions rejects late replies and keeps the original speaker on interrupted turns", () => {
  const c = new Conversation();
  const old = chats.newChat("yumi");
  c.rows = old.rows;
  c.character = old.character;
  const id = c.start("Hello", "voice");
  c.accept({ id, seq: 1, kind: "delta", text: "Hi" });
  c.stop();
  const next = chats.newChat("mizune");
  c.rows = next.rows;
  c.character = next.character;
  const now = c.start("New message", "text");
  assert.equal(c.accept({ id, seq: 2, kind: "delta", text: "late" }), false);
  assert.equal(old.rows.at(-1).character, "yumi");
  assert.equal(old.rows.at(-1).interrupted, true);
  assert.equal(c.active.text, "");
  c.accept({ id: now, seq: 1, kind: "tool" });
  assert.equal(c.active.character, "mizune");
});

test("previews follow the latest nonempty message even after renaming", () => {
  const chat = chats.newChat("yumi");
  assert.equal(chats.titleFor(chat), "New chat");
  chat.rows.push({ role: "user", text: "First question" });
  assert.equal(chats.titleFor(chat), "First question");
  chat.title = "Plans";
  chat.rows.push(
    { role: "assistant", text: "See you\n tomorrow" },
    { role: "assistant", text: "  " },
  );
  assert.equal(chats.previewFor(chat), "See you tomorrow");
  assert.equal(chats.titleFor(chat), "Plans");
  chat.rows.push({ role: "user", text: "Where?" });
  assert.equal(chats.previewFor(chat), "Where?");
});
