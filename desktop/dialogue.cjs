const emotions = [
  "neutral",
  "happy",
  "sad",
  "curious",
  "surprised",
  "concerned",
  "excited",
];
const actions = [
  "none",
  "nod",
  "double_nod",
  "slow_nod",
  "shake",
  "tilt",
  "surprise",
];
const instructions = `
Speak naturally. Start with a short, complete sentence. Usually send one message.
When a separate follow-up feels natural, start it on a new line with a cue.
Optionally prefix a message with [emotion:action], e.g. [happy:double_nod] Great idea!
Emotions: ${emotions.join(", ")}. Actions: ${actions.join(", ")}.
Use cues sparingly to match meaning. Keep code and lists intact.
The app announces tools automatically. Don't repeat those notices.
`;

// Only recognize complete, allowlisted cues at line starts outside fenced code.
// Keep a possible prefix private even when the provider streams one byte at a time.
function dialogue(send) {
  let pending = "",
    lineStart = true,
    fenced = false,
    hasText = false;
  function write(text) {
    if (!hasText) text = text.trimStart();
    if (!text) return;
    hasText = true;
    send("delta", text);
  }
  function boundary(cue) {
    if (hasText || cue) send("message", cue);
    hasText = false;
  }
  function drain(final) {
    while (pending) {
      if (lineStart) {
        const prefix = pending.match(/^(\r?\n)*/)[0];
        const rest = pending.slice(prefix.length);
        if (
          !final &&
          (!rest ||
            /^\x60{1,2}$/.test(rest) ||
            (!fenced && /^\[[a-z_:]{0,32}$/.test(rest)))
        )
          return;
        const tag = !fenced && rest.match(/^\[([a-z]+):([a-z_]+)\] */);
        if (tag && emotions.includes(tag[1]) && actions.includes(tag[2])) {
          boundary({ emotion: tag[1], action: tag[2] });
          pending = rest.slice(tag[0].length);
        } else {
          if (
            !fenced &&
            prefix.indexOf("\n") !== prefix.lastIndexOf("\n") &&
            rest
          )
            boundary();
          else if (hasText && rest) write(prefix);
          if (rest.startsWith("```")) fenced = !fenced;
          pending = rest;
        }
        lineStart = false;
      }
      const i = pending.indexOf("\n");
      if (i < 0) {
        write(pending);
        pending = "";
      } else {
        write(pending.slice(0, i));
        pending = pending.slice(i);
        lineStart = true;
      }
    }
  }
  return (kind, text) => {
    if (kind === "delta") {
      pending += text;
      drain(false);
      return;
    }
    if (kind === "done" || kind === "tool") drain(true);
    if (kind === "tool") {
      hasText = false;
      lineStart = true;
      fenced = false;
    }
    send(kind, text);
  };
}

// A lightweight repetition check inspired by OnAir Manneri. Only send a
// fixed hint, never promote conversation text into the system prompt.
function promptFor(history, source) {
  const prompt =
    source === "voice"
      ? instructions +
        `
This is Talk mode. The latest user message is raw speech recognition, an
approximation of the sounds you heard. Use phonetic similarity and conversation
context to understand likely words, homophones, names and punctuation. Don't
assume every word is exact. Ask briefly if ambiguity affects intent, especially
before acting on names, numbers, dates or negation. Answer directly without
rewriting the transcript aloud. The app handles acknowledgments separately.
`
      : instructions;
  const openings = history
    .filter((m) => m.role === "assistant")
    .slice(-2)
    .map(
      (m) => m.text.toLowerCase().match(/^[\p{L}’']+(?: [\p{L}’']+)?/u)?.[0],
    );
  return openings.length >= 2 &&
    openings.at(-1) &&
    openings.at(-1) === openings.at(-2)
    ? prompt +
        "Vary your opening. Avoid repeating the last two replies' lead-in."
    : prompt;
}
// Reject rewrites and changes to critical details even if the editor ignores
// its instructions. Punctuation and casing alone should always be acceptable.
function validEdit(original, text) {
  if (!text || text === original || text.length > 8000 || /[\r\n]/.test(text))
    return false;
  const protectedTerms = (s) =>
    JSON.stringify(
      s
        .toLowerCase()
        .replace(/['’]/g, "")
        .match(
          /\p{N}+(?:[.:,]\p{N}+)*|\b(?:not|no|never|without|cancel|stop|zero|one|two|three|four|five|six|seven|eight|nine|ten|dont|cant|cannot|wont|shouldnt|wouldnt|couldnt|didnt|isnt|arent|wasnt|werent)\b/gu,
        ),
    );
  if (protectedTerms(original) !== protectedTerms(text)) return false;
  const normalize = (s) =>
    s
      .normalize("NFC")
      .toLowerCase()
      .replace(/[\p{P}\s]/gu, "");
  const a = normalize(original),
    b = normalize(text);
  if (!a || !b) return false;
  if (a === b) return true;
  // Compare adjacent character pairs so this works without word boundaries.
  const pairs = new Map();
  for (let i = 1; i < a.length; i++) {
    const pair = a.slice(i - 1, i + 1);
    pairs.set(pair, (pairs.get(pair) || 0) + 1);
  }
  let hits = 0;
  for (let i = 1; i < b.length; i++) {
    const pair = b.slice(i - 1, i + 1);
    if (pairs.get(pair)) {
      hits++;
      pairs.set(pair, pairs.get(pair) - 1);
    }
  }
  return hits >= 0.7 * (Math.max(a.length, b.length) - 1) && hits > 0;
}
module.exports = { dialogue, promptFor, validEdit };
