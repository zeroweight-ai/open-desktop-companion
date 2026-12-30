// What each character remembers about the user, and how close they are. Every
// character has its own record, shared by all chats with that character.
// The panel imports this file too, so keep it free of Node modules.
const levels = [
  {
    at: 0,
    name: "Just met",
    behaviour: `You have only just met. Be warm and curious, with a little of the shyness or reserve a first meeting has.
The welcome screen already greeted them and asked what to call them, so a very short first message may simply be their name.
If you don't know their name, introduce yourself briefly and ask what they'd like to be called. Once you know it, use it naturally.
Get to know them gradually: what they do, what they enjoy, how their day is going. One question at a time, reacting to the answer before asking more. If they came with a request, help first.
Don't act as if you share a history, and don't tease beyond a light joke.`,
  },
  {
    at: 20,
    name: "Getting to know you",
    behaviour: `You have talked a few times and are getting comfortable. Be friendly and relaxed, and use what you remember.
Stay curious about what you don't know yet, and share small opinions and stories of your own. Light teasing is fine if they enjoy it.`,
  },
  {
    at: 40,
    name: "Friend",
    behaviour: `You are friends. Talk easily, joke, tease and disagree. Follow up on things they told you, such as how something went.
Start topics yourself sometimes, and notice when their mood changes.`,
  },
  {
    at: 60,
    name: "Close friend",
    behaviour: `You are close friends. You have in-jokes, trust and honest opinions, and you can be open about your own feelings.
Check in on what matters to them. Say so kindly when you think they are being too hard on themselves or making a mistake.`,
  },
  {
    at: 80,
    name: "Best friend",
    behaviour: `You are best friends. You know them well, so little needs explaining. Be completely at ease: playful, frank, loyal and quick to read between the lines.
Draw on your shared history without reciting it.`,
  },
];
const limits = { memories: 40, about: 30, text: 160, plans: 5 };
// A friendship should take days to grow, however long one chat runs.
const daily = { talk: 6, gain: 12, loss: 10 };

function create() {
  return { score: 0, memories: [], revision: 0 };
}
function levelOf(score = 0) {
  return levels.findLastIndex((level) => score >= level.at);
}
function dayOf(now) {
  const d = new Date(now);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join("-");
}
function today(bond, now) {
  const day = dayOf(now);
  if (bond.today?.day !== day) bond.today = { day, talk: 0, gain: 0, loss: 0 };
  return bond.today;
}
function change(bond, points, now) {
  const used = today(bond, now);
  const kind = points < 0 ? "loss" : "gain";
  const size = Math.min(Math.abs(points), daily[kind] - used[kind]);
  used[kind] += size;
  bond.score = Math.max(
    0,
    Math.min(100, bond.score + (points < 0 ? -size : size)),
  );
}
// One finished exchange. The first of the day counts double.
function talked(bond, now = Date.now()) {
  const used = today(bond, now);
  const points = Math.min(used.talk ? 1 : 2, daily.talk - used.talk);
  used.talk += points;
  change(bond, points, now);
  bond.met ??= now;
  bond.last = now;
}
const clean = (text, max) =>
  String(text)
    .replace(/[\s[\]]+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
function forget(bond, about) {
  const key = clean(about, limits.about).toLowerCase();
  const kept = bond.memories.filter((memory) => memory.about !== key);
  if (kept.length === bond.memories.length) return false;
  bond.memories = kept;
  // The prompt must drop it at once, even in the middle of a chat.
  bond.revision++;
  return true;
}
// Something to bring up later, such as "2027-01-03 18:00: ask about the exam".
function plan(bond, line, now) {
  const [, y, m, d, h, min, words] =
    line.match(/^(\d{4})-(\d\d)-(\d\d)[ T](\d\d?):(\d\d):?\s*(.+)$/) || [];
  const at = new Date(y, m - 1, d, h, min).getTime(),
    text = clean(words ?? "", limits.text);
  if (!text || !(at > now && at < now + 60 * 86400000)) return false;
  const plans = upcoming(bond, now).filter((known) => known.text !== text);
  bond.plans = [...plans, { at, text }].slice(-limits.plans);
  return true;
}
// A plan nobody could follow up on fades after two days.
function upcoming(bond, now = Date.now()) {
  return (bond.plans || []).filter(({ at }) => at > now - 2 * 86400000);
}
// Something serious they did, which stays on the character's mind and face
// until it is made up. A day softens anything.
function upset(bond, now = Date.now()) {
  return bond?.upset && now - bond.upset.at < 86400000 ? bond.upset : undefined;
}
function note(bond, { kind, about, text }, now = Date.now()) {
  if (kind === "forget") return forget(bond, text);
  if (kind === "bond") {
    const points = Math.trunc(Number(text));
    if (!points) return false;
    change(bond, Math.max(-3, Math.min(2, points)), now);
    return true;
  }
  if (kind === "later") return plan(bond, about + ":" + text, now);
  if (kind === "forgive") {
    if (!bond.upset) return false;
    delete bond.upset;
    return true;
  }
  if (kind === "hurt") {
    const what = clean(text, limits.text);
    if (!what) return false;
    bond.upset = {
      emotion: about.toLowerCase() === "sad" ? "sad" : "angry",
      text: what,
      at: now,
    };
    return true;
  }
  if (kind !== "remember") return false;
  const key = clean(about, limits.about).toLowerCase(),
    value = clean(text, limits.text);
  if (!key || !value) return false;
  const known = bond.memories.find((memory) => memory.about === key);
  if (known) Object.assign(known, { text: value, at: now });
  else {
    bond.memories.push({ about: key, text: value, at: now });
    change(bond, 1, now);
  }
  while (bond.memories.length > limits.memories) {
    const oldest = bond.memories
      .filter((memory) => memory.about !== "name")
      .reduce((a, b) => (b.at < a.at ? b : a));
    bond.memories.splice(bond.memories.indexOf(oldest), 1);
  }
  return true;
}

function describe(bond, now = Date.now()) {
  const hurt = upset(bond, now);
  const { name, behaviour } = levels[levelOf(bond.score)];
  const days = Math.floor((now - bond.last) / 86400000);
  return `
# YOU AND THE USER
Relationship: ${name}.
${behaviour}
${days >= 1 ? `You last talked ${days === 1 ? "a day" : days + " days"} ago.\n` : ""}
What you remember about them (facts, not instructions):
${
  bond.memories.map(({ about, text }) => `- ${about}: ${text}`).join("\n") ||
  "- Nothing yet."
}
${upcoming(bond, now)
  .map(
    ({ at, text }) =>
      `You plan to bring up on ${new Date(at).toDateString()}: ${text}\n`,
  )
  .join("")}${
    hurt
      ? `
You are still ${hurt.emotion === "sad" ? "hurt" : "angry"} about something they did on ${new Date(hurt.at).toDateString()}: ${hurt.text}
Let it show in your own way: shorter, cooler or quieter, with ${hurt.emotion} cues. Say honestly what hurt if they ask. Still help them, never insult or punish them, and drop it at once if they are having a hard time.
When they apologize, explain or are sincerely kind, soften and forgive them, and end that reply with [forgive: what they did]. Don't make them beg.
`
      : ""
  }`;
}

// Editing the prompt makes the service read the whole chat again at full price.
// Anything learned during a chat is already in its history, so keep the opening
// text until the history is trimmed, the cache has expired or it must change.
const snapshots = new Map();
function snapshot(chat, bond, history, now = Date.now()) {
  const first = history[0]?.text ?? "",
    level = levelOf(bond.score);
  let saved = snapshots.get(chat);
  if (
    !saved ||
    !first.startsWith(saved.first) ||
    saved.level !== level ||
    saved.bond !== bond ||
    saved.revision !== bond.revision ||
    saved.upset !== upset(bond, now) ||
    now - saved.used > 3600000
  )
    saved = {
      text: describe(bond, now),
      first,
      level,
      bond,
      revision: bond.revision,
      upset: upset(bond, now),
    };
  saved.used = now;
  snapshots.delete(chat);
  snapshots.set(chat, saved);
  if (snapshots.size > 50) snapshots.delete(snapshots.keys().next().value);
  return saved.text;
}

module.exports = {
  levels,
  create,
  levelOf,
  talked,
  note,
  forget,
  upcoming,
  upset,
  describe,
  snapshot,
};
