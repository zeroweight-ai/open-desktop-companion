import test from "node:test";
import assert from "node:assert/strict";
import reach from "../desktop/reach.cjs";
import bonds from "../desktop/bonds.cjs";
import companion from "../desktop/companion.cjs";
import profiles from "../desktop/characters.cjs";
import { notes } from "../desktop/notes.cjs";

const minute = 60000,
  hour = 60 * minute,
  day = 24 * hour;
const at = (d, h, m = 0) => new Date(2027, 0, d, h, m).getTime();
// A repeatable stand-in for Math.random.
function seeded(seed = 7) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}
function world(ids = Object.keys(profiles.defaults), score = 50) {
  const state = {
    settings: { characters: structuredClone(profiles.defaults) },
    bonds: {},
  };
  for (const id of ids)
    state.bonds[id] = { ...bonds.create(), score, last: at(1, 12) };
  return state;
}
function run(state, { from, to, answer, write, present = () => true, reply }) {
  let now = from;
  const sent = [],
    asked = [];
  const manager = reach.manager({
    state: () => state,
    clock: () => now,
    random: seeded(),
    stamp: companion.stamp,
    save() {},
    present: () => present(now),
    ask: async (messages) => {
      asked.push(messages);
      if (answer) return answer(messages);
      return `{"who": "${messages[1].content.match(/^- (\w+)\./m)[1]}"}`;
    },
    write: write || (async () => "Hey, thought of you."),
    deliver(id, text) {
      sent.push({ id, text, at: now });
      return true;
    },
  });
  return (async () => {
    for (; now < to; now += minute) {
      await manager.tick();
      if (reply?.(now, sent)) reach.heard(state, now, seeded());
    }
    return { sent, asked };
  })();
}

test("a week with seven characters stays calm, even for someone who always answers", async () => {
  for (const [setting, most] of [
    ["few", 2],
    ["more", 4],
  ]) {
    const state = world();
    state.settings.reach = setting;
    const { sent, asked } = await run(state, {
      from: at(4, 0),
      to: at(11, 0),
      reply: (now, sent) => sent.at(-1)?.at === now,
    });
    assert.ok(sent.length >= 5, setting + " wrote " + sent.length);
    const perDay = Object.groupBy(sent, (m) => new Date(m.at).getDate());
    for (const messages of Object.values(perDay)) {
      assert.ok(messages.length <= most);
      assert.equal(new Set(messages.map((m) => m.id)).size, messages.length);
    }
    for (const [i, m] of sent.entries()) {
      const h = new Date(m.at).getHours();
      assert.ok(h >= 8 && h < 23, "quiet hours");
      if (i) assert.ok(m.at - sent[i - 1].at >= hour);
    }
    assert.ok(asked.length <= 7 * (most + 3), "few manager requests");
    assert.ok(new Set(sent.map((m) => m.id)).size >= 3, "they take turns");
  }
});

test("unanswered messages space out, then stop until the user writes", async () => {
  const state = world();
  state.settings.reach = "more";
  const { sent } = await run(state, { from: at(4, 0), to: at(24, 0) });
  assert.equal(sent.length, 3);
  assert.ok(sent[1].at - sent[0].at >= 20 * hour);
  assert.ok(sent[2].at - sent[1].at >= 48 * hour);
  reach.heard(state, at(24, 9), seeded());
  assert.ok((await run(state, { from: at(25, 0), to: at(27, 0) })).sent.length);
});

test("nobody writes when off, private, away, never met or set to never", async () => {
  const span = { from: at(4, 0), to: at(7, 0) };
  const cases = [
    (state) => (state.settings.reach = "off"),
    (state) => (state.settings.incognito = true),
    (state) => (state.bonds = {}),
    (state) =>
      Object.values(state.settings.characters).forEach(
        (p) => (p.reach = "never"),
      ),
  ];
  for (const change of cases) {
    const state = world();
    change(state);
    const { sent, asked } = await run(state, span);
    assert.equal(sent.length + asked.length, 0);
  }
  const { sent } = await run(world(), { ...span, present: () => false });
  assert.equal(sent.length, 0);
});

test("personality and closeness decide who tends to write", () => {
  const count = {};
  const random = seeded();
  for (let i = 0; i < 600; i++) {
    const state = world();
    state.bonds.yumi.score = 5;
    state.reach = { streak: 0, tries: 0, log: [], next: 0 };
    const [first] = reach.shortlist(state, at(4, 19), random);
    count[first.id] = (count[first.id] || 0) + 1;
  }
  assert.ok(count.kinako > count.mizune, "eager over moderate");
  assert.ok(count.mizune > 1.5 * count.yukina, "moderate over reserved");
  assert.ok(count.kinako > 2 * count.yumi, "a friend over someone just met");
});

test("a promised follow-up comes first, once, and only when it is due", async () => {
  const state = world(["mizune", "kinako"]);
  assert.ok(
    bonds.note(
      state.bonds.mizune,
      { kind: "later", about: "2027-01-05 18", text: "00: ask about the exam" },
      at(4, 9),
    ),
  );
  const why = [];
  const { sent } = await run(state, {
    from: at(5, 17),
    to: at(5, 20),
    write: async (id, reason) => {
      why.push([id, reason]);
      return "How did the exam go?";
    },
  });
  const [id, reason] = why.find(([, reason]) =>
    /ask about the exam/.test(reason),
  );
  assert.equal(id, "mizune");
  assert.match(reason, /ask about the exam/);
  assert.ok(sent.find((m) => m.id === "mizune").at >= at(5, 18));
  assert.equal(why.filter(([, r]) => /exam/.test(r)).length, 1);
  assert.deepEqual(state.bonds.mizune.plans, []);
});

test("plans need a real future date, and survive the notes filter", () => {
  const bond = bonds.create(),
    seen = [];
  const listen = notes((kind, value) => seen.push([kind, value]));
  for (const token of [
    "Good luck!\n[lat",
    "er 2027-01-05 18:0",
    "0: ask about it]",
  ])
    listen("delta", token);
  listen("done");
  assert.equal(
    seen
      .filter(([kind]) => kind === "delta")
      .map(([, v]) => v)
      .join("")
      .trim(),
    "Good luck!",
  );
  const note = seen.find(([kind]) => kind === "note")[1];
  assert.ok(bonds.note(bond, note, at(4, 9)));
  assert.equal(bond.plans[0].at, at(5, 18));
  for (const about of ["tomorrow", "2026-01-05 18", "2029-01-05 18"])
    assert.equal(
      bonds.note(bond, { kind: "later", about, text: "00: x" }, at(4, 9)),
      false,
    );
  assert.equal(bonds.upcoming(bond, at(9, 9)).length, 0, "old plans fade");
  assert.match(
    bonds.describe(bond, at(4, 10)),
    /plan to bring up.*ask about it/,
  );
});

test("an unclear or failed manager means silence, and a pass sends nothing", async () => {
  const span = { from: at(4, 7), to: at(4, 23) };
  for (const answer of ["", "Kinako!", '{"who": null}', '{"who": "Bob"}']) {
    const { sent, asked } = await run(world(), {
      ...span,
      answer: () => answer,
    });
    assert.equal(sent.length, 0);
    assert.ok(asked.length > 0 && asked.length <= 5, "tries are limited");
  }
  const { sent } = await run(world(), { ...span, write: async () => "" });
  assert.equal(sent.length, 0);
});

test("the manager never sees memories", async () => {
  const state = world();
  for (const bond of Object.values(state.bonds)) {
    bond.memories.push({ about: "secret", text: "surprise party", at: 1 });
    bond.plans = [{ at: at(4, 9), text: "ask about the surprise party" }];
  }
  const { asked } = await run(state, { from: at(4, 8), to: at(4, 12) });
  assert.ok(asked.length);
  assert.doesNotMatch(JSON.stringify(asked), /surprise/);
});

test("a real hurt is kept until forgiven, or a day passes", async () => {
  const state = world(["mizune"]),
    bond = state.bonds.mizune;
  const hurt = { kind: "hurt", about: "angry", text: "called me useless" };
  assert.ok(bonds.note(bond, hurt, at(4, 9)));
  assert.equal(bonds.upset(bond, at(4, 20)).emotion, "angry");
  const told = (now) => bonds.snapshot("chat", bond, [{ text: "Hi" }], now);
  assert.match(told(at(4, 9)), /still angry[\s\S]*called me useless/);
  const { sent } = await run(state, { from: at(4, 9), to: at(4, 22) });
  assert.equal(sent.length, 0, "no messages while upset");
  assert.ok(bonds.note(bond, { kind: "forgive", about: "", text: "it" }));
  assert.doesNotMatch(told(at(4, 9, 5)), /useless/, "the prompt lets go too");
  assert.equal(
    bonds.note(bond, { kind: "forgive", about: "", text: "it" }),
    false,
  );
  bonds.note(bond, { ...hurt, about: "sad" }, at(4, 9));
  assert.equal(bonds.upset(bond, at(4, 10)).emotion, "sad");
  assert.equal(bonds.upset(bond, at(5, 10)), undefined);
});

test("quiet hours cross midnight", () => {
  assert.equal(reach.quietNow("23-8", at(4, 23, 30)), true);
  assert.equal(reach.quietNow("23-8", at(4, 7, 59)), true);
  assert.equal(reach.quietNow("23-8", at(4, 8)), false);
  assert.equal(reach.quietNow("0-9", at(4, 23)), false);
  assert.equal(reach.quietNow("none", at(4, 3)), false);
});

test("a message sent first keeps chats valid for every service", () => {
  const [note, message, answer] = companion.timed([
    { role: "assistant", text: "Morning!", at: at(4, 9), reach: true },
    { role: "user", text: "Hi", at: at(4, 9, 5) },
  ]);
  assert.equal(note.role, "user");
  assert.match(note.text, /reached out to them on your own/);
  assert.deepEqual(message, { role: "assistant", text: "Morning!" });
  assert.equal(answer.text, "Hi");
});
