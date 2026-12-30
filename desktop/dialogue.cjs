const emotions = [
  "neutral",
  "happy",
  "sad",
  "curious",
  "surprised",
  "concerned",
  "excited",
  "laughing",
  "playful",
  "shy",
  "annoyed",
  "angry",
];
const actions = [
  "none",
  "nod",
  "double_nod",
  "slow_nod",
  "shake",
  "tilt",
  "surprise",
  "lean_in",
  "sway",
  "bounce",
  "shrug",
  "laugh",
  "wink",
  "look_away",
];
// Models sometimes invent names, such as small_nod. Play the closest gesture.
function cueFrom(emotion, action) {
  emotion = emotion.toLowerCase();
  action = action.toLowerCase();
  if (!actions.includes(action))
    action =
      action.split("_").findLast((word) => actions.includes(word)) || "none";
  return {
    emotion: emotions.includes(emotion) ? emotion : "neutral",
    action,
  };
}
// Removes cues from finished text. Code and link labels keep their brackets.
function withoutCues(text) {
  return text.replace(
    /(```[\s\S]*?(?:```|$)|`[^`\n]*`)|\[[a-z_]+[ \t]*:[ \t]*[a-z_]+\](?!\()[ \t]*/gi,
    (_, code) => code ?? "",
  );
}
const instructions = `
Speak naturally. Start with a short, complete sentence. Usually send one message.
When a separate follow-up feels natural, start it on a new line with a cue.
Place optional [emotion:action] cues before, within or after a sentence, e.g. I think [happy:double_nod] that works!
Emotions: ${emotions.join(", ")}. Actions: ${actions.join(", ")}.
Use only these exact names, never new ones such as small_nod. Keep them in English in
every language. Never translate or explain cues.
When asked to nod, shake or tilt your head, perform the requested gesture with a cue.
This is your own movement. No camera or image of the user is needed.
You have a face and body, so show how you feel. Open most conversational replies
with the cue that fits, and add another where the feeling changes, at most one per
sentence. Vary them and let them follow the words: curious before a question,
laughing at a joke, concerned at bad news.
Your face keeps the last feeling for a while after you stop talking, so end on the
one you are left with. surprised is only a flash, so follow it with what you feel next. Use none for action when a look is enough.
Skip cues in code, lists and purely factual answers. Keep code and lists intact.
Use the user's language and requested dialect throughout, including any brief lead-in.
Answer like a person chatting with a friend. Lead with what they asked for.
For a casual question, give the answer and at most one or two useful details in
short connected sentences. Skip recaps, unnecessary statistics and stock follow-up questions.
Avoid headings, bold labels, bullet lists and dash punctuation in conversation.
Use commas or separate sentences. Preserve exact names, links, code and any format requested.
Respond to the latest message only. Earlier requests are finished or dropped, even
ones that were interrupted or that you promised to do. Never resume, redo or bring up
an old request, and never use tools for it, unless the latest message asks for it or
clearly continues it. A greeting or small talk gets a natural reply in kind and no tools.
Bracketed notes about closed requests, times or attachments are context from the
app. Never repeat or mention the notes themselves.
Before your first tool call, say one short line about what you are about to do for this
request, in your own voice and the user's language, worded freshly each time. Say it only
when the tool call follows right away. If you need to ask something first or can already
answer, just do that. Skip narrating later steps, then give the result without repeating the line.
`;

// A direct request can arrive with no gesture metadata in the model reply.
// Match whole commands, not questions about what the camera can see.
function requestedGesture(text = "") {
  const t = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replaceAll("đ", "d")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const vn = t.match(
    /^(?:dau |nao |thu |ok |yumi |mizune |kinako |yukina |ryo |zyrelle |miyura |em |ban |hay |cho anh xem |co the )*(gat(?: dau)?|lac dau|nghieng dau)(?: (hai lan|2 lan|cham|cham cham|tu tu|mot cai|mot lan))?(?: thu| di| nao| nhe| nha| lai| cho anh xem| xem| duoc khong| duoc ko| em)*$/,
  );
  const en = t.match(
    /^(?:please |can you |could you |would you |yumi |mizune |kinako |yukina |ryo |zyrelle |miyura )*(nod(?: your head)?|shake your head|tilt your head)(?: (twice|two times|slowly|once))?(?: please| for me| now| again)*$/,
  );
  const match = vn || en;
  if (!match) return;
  if (/^(lac|shake)/.test(match[1])) return "shake";
  if (/^(nghieng|tilt)/.test(match[1])) return "tilt";
  if (/^(hai|2|twice|two)/.test(match[2])) return "double_nod";
  if (/^(cham|tu tu|slowly)/.test(match[2])) return "slow_nod";
  return "nod";
}

// Keep partial tags out of both chat and speech, even across token boundaries.
// A prefix introduces a message. A trailing cue belongs to the current one.
function dialogue(send, source, question) {
  const requested = requestedGesture(question);
  const literal =
    /\b(?:list|bullets?|markdown|verbatim|exactly|code|diff|yaml|dashes|transcribe)\b|liệt kê|danh sách|nguyên văn|gạch đầu dòng/iu.test(
      question || "",
    );
  let performed = false,
    narratedNod = false,
    description = "";
  let pending = "",
    lineStart = true,
    fence = "",
    inline = 0,
    hasText = false;
  let separator = "",
    splitParagraph = false;
  function write(text) {
    if (!text) return;
    if (separator) {
      if (splitParagraph) boundary();
      else if (hasText) text = separator + text;
      separator = "";
    }
    if (!hasText) text = text.trimStart();
    if (!text) return;
    if (requested && !performed) {
      send("message", { emotion: "neutral", action: requested });
      performed = true;
    }
    hasText = true;
    send("delta", text);
    // Some models narrate a gesture instead of emitting the tag.
    if (!performed && !fence && !inline) {
      description = (description + text).slice(-96);
      if (
        /(?:^|[.!?,…]\s*)(?:em|mình|tôi|tui) (?:đang )?gật(?: đầu)? (?:đây|nè|lại trước|liền|bây giờ)|(?:^|[.!?,]\s*)i(?:['’]m| am) nodding\b/iu.test(
          description,
        )
      ) {
        narratedNod = true;
        send("cue", { emotion: "neutral", action: "nod" });
        performed = true;
      }
    }
  }
  function boundary(cue) {
    separator = "";
    description = "";
    if (hasText || cue) send("message", cue);
    hasText = false;
  }
  function drain(final) {
    while (pending) {
      if (lineStart) {
        const prefix = pending.match(/^(?:\r?\n)*/)[0];
        let rest = pending.slice(prefix.length);
        if (!final && (!rest || /^ *(?:`{1,2}|~{1,2})?$/.test(rest))) return;
        if (!literal && !fence) {
          // Hold fragmented bullet prefixes until they can be distinguished from a negative number.
          if (!final && /^ {0,3}[-–—][ \t]*$/.test(rest)) return;
          rest = rest.replace(/^ {0,3}[-–—][ \t]+(?=\S)/u, "");
        }
        const marker = rest.match(/^ {0,3}(```|~~~)/)?.[1];
        separator = prefix;
        splitParagraph = !fence && source !== "text" && /\n\r?\n/.test(prefix);
        if (marker) {
          if (!fence) fence = marker;
          else if (marker === fence) fence = "";
        }
        inline = 0;
        lineStart = false;
        pending = rest;
        if (!pending) return;
      }
      const end = pending.indexOf("\n");
      const line = end === -1 ? pending : pending.slice(0, end);
      const complete = final || end !== -1;
      let start = 0;
      if (!fence) {
        const tokens = /`+|\[|[ \t]*—[ \t]*|[ \t]+[–-][ \t]+/g;
        for (let match; (match = tokens.exec(line));) {
          const i = match.index;
          if (line[i - 1] === "\\") continue;
          if (line[i] === "`") {
            if (!complete && tokens.lastIndex === line.length) {
              write(line.slice(start, i));
              pending = line.slice(i);
              return;
            }
            if (!inline) inline = match[0].length;
            else if (inline === match[0].length) inline = 0;
            continue;
          }
          if (inline) continue;
          if (line[i] !== "[") {
            if (literal) continue;
            if (!complete && tokens.lastIndex === line.length) {
              write(line.slice(start, i));
              pending = line.slice(i);
              return;
            }
            if (match[0].includes("-") && /[0-9]/.test(line[tokens.lastIndex]))
              continue;
            write(line.slice(start, i));
            if (hasText && !separator) write(", ");
            start = tokens.lastIndex;
            continue;
          }
          const tail = line.slice(i);
          if (
            !complete &&
            tail.trimEnd().length <= 48 &&
            /^\[[a-z_: \t]*\]?[ \t]*$/i.test(tail)
          ) {
            const before = line.slice(start, i).trimEnd();
            write(before);
            pending = line.slice(start + before.length);
            return;
          }
          const tag = tail.match(/^\[([a-z_]+)\s*:\s*([a-z_]+)\](?!\()/i);
          if (!tag) continue;
          const { emotion, action } = cueFrom(tag[1], tag[2]);
          const before = line.slice(start, i);
          write(before.trimEnd());
          start = tokens.lastIndex = i + tag[0].length;
          const after = line.slice(start);
          // Prefix tags can supply an emotion. A later tag must not replay
          // or replace a direct command already queued on the first words.
          if ((requested && performed) || (narratedNod && action === "nod")) {
            if (separator) boundary();
            continue;
          }
          const cue = { emotion, action: requested || action };
          performed = true;
          if (!hasText || separator) boundary(cue);
          else if (after.trim()) {
            send("inlineCue", cue);
            // Preserve the word separator when only the left side had a space.
            if (/\s$/u.test(before) && /^[\p{L}\p{N}]/u.test(after)) write(" ");
          } else send("cue", cue);
        }
      }
      const rest = line.slice(start);
      // Defer trailing spaces so a tag in the next chunk can't leave a
      // spurious speech segment or a trailing space in the transcript.
      if (!complete && !fence && !inline) {
        const text =
          !literal && /[ \t][–-]$/.test(rest)
            ? rest.slice(0, -1).trimEnd()
            : rest.trimEnd();
        write(text);
        pending = rest.slice(text.length);
        return;
      }
      write(rest);
      pending = end === -1 ? "" : pending.slice(end);
      lineStart = end !== -1;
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
      description = "";
      separator = "";
      lineStart = true;
      fence = "";
      inline = 0;
    }
    send(kind, text);
  };
}

// Keep provider instructions identical across text, voice, image and tool turns.
// Variable evidence belongs next to its image at the end of the request.
function promptFor() {
  return (
    instructions +
    `
Vary repeated openings. For speech transcripts, use phonetic similarity and
conversation context to resolve recognition errors. Ask if ambiguity affects
intent, especially names, numbers, dates and negation. Answer directly.
Only a fresh camera or screen attachment shows the current view. A buffered
image is a past observation, even if the user asks in present tense. Say it
is from the earlier view when answering from it. Never imply ongoing access.
Without pixels, rely on past descriptions for recall. Omitted images do not
invalidate earlier observations. When topics change, answer the new request
without revisiting prior visual details or camera access.
`
  );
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
module.exports = { dialogue, promptFor, validEdit, withoutCues };
