// Characters write private notes to the app inside their replies, such as
// [remember job: works as a nurse]. This removes them from the stream before
// anything is shown or spoken, even when a note is split across tokens.
const names = [
  "remember",
  "forget",
  "bond",
  "ask",
  "guide",
  "later",
  "hurt",
  "forgive",
];
const kinds = names.join("|");
const complete = new RegExp(
  `^\\[(${kinds})\\b([^\\[\\]\\n:]{0,60}):([^\\]\\n]{0,500})\\]`,
  "i",
);
const started = new RegExp(`^\\[(?:${kinds})\\b[^\\]\\n]{0,560}$`, "i");
const cut = new RegExp(
  `^\\[(?:${kinds})\\b[^\\[\\]\\n:]{0,60}:[^\\]\\n]*$`,
  "i",
);
function unfinished(text) {
  const word = text.match(/^\[([a-z]*)$/i)?.[1].toLowerCase();
  return word === undefined
    ? started.test(text)
    : names.some((name) => name.startsWith(word));
}

function notes(send) {
  let pending = "",
    said = "",
    skipSpace = false;
  function write(text) {
    if (skipSpace) text = text.trimStart();
    if (!text) return;
    skipSpace = false;
    said += text;
    send("delta", text);
  }
  function drain(final) {
    while (pending) {
      const at = pending.indexOf("[");
      write(at < 0 ? pending : pending.slice(0, at));
      pending = at < 0 ? "" : pending.slice(at);
      if (!pending) return;
      // Code samples keep their brackets.
      const code = said.split("```").length % 2 === 0;
      const match = !code && pending.match(complete);
      if (match) {
        pending = pending.slice(match[0].length);
        // Don't leave a double space or a blank line where the note was.
        skipSpace ||= !said || /\s$/.test(said);
        send("note", {
          kind: match[1].toLowerCase(),
          about: match[2].trim(),
          text: match[3].trim(),
        });
      } else if (!code && !final && unfinished(pending)) return;
      else if (!code && final && cut.test(pending)) pending = "";
      else {
        write("[");
        pending = pending.slice(1);
      }
    }
  }
  return (kind, value) => {
    if (kind === "delta") {
      pending += value;
      return drain(false);
    }
    drain(true);
    if (kind === "tool") {
      said = "";
      skipSpace = false;
    }
    send(kind, value);
  };
}
module.exports = { notes };
