import { Conversation, Transcript, pause } from "../ui/core.mjs";
import { writeFileSync } from "node:fs";
import { strict as assert } from "node:assert";
// Synthetic English event fixtures. The waveform is a timing marker, not human audio.
const openings = [
  "Set it for",
  "How about",
  "I was thinking",
  "Can we meet",
  "Make a note for",
  "Maybe try",
  "What about",
  "Remember",
  "Would it work on",
  "Change that to",
];
const endings = [
  "Monday",
  "Tuesday",
  "Friday",
  "Sunday",
  "Saturday",
  "the first of May",
  "the tenth of June",
  "tomorrow",
  "next week",
  "the fifteenth",
];
export function fixtures() {
  return openings.flatMap((opening, i) =>
    endings.map((end, j) => {
      const slow = (i + j) % 2 === 1,
        gap = slow ? 720 : 260,
        word = slow ? 410 : 205;
      const first = word * opening.split(" ").length;
      const last = first + gap + word * end.split(" ").length;
      return {
        id: i * 10 + j,
        slow,
        first,
        last,
        gap,
        opening,
        final: opening + " " + end + "?",
        revision:
          j === 9 ? opening + " the fiftieth?" : opening + " " + end + "?",
      };
    }),
  );
}
export function simulate(f, adaptive) {
  let now = 0;
  const c = new Conversation(() => now),
    t = new Transcript();
  let seq = 0,
    lastSample = 0;
  function event(time, event, data) {
    now = time;
    t.apply({ seq: ++seq, event, data });
  }
  for (let ms = 0; ms < f.last; ms += 10) {
    const pcm = new Int16Array(160);
    if (ms < f.first || ms >= f.first + f.gap) pcm.fill(1200);
    if (pcm[0]) lastSample = (ms + 10) * 16;
  }
  event(f.first, "partial", f.opening);
  const clipped = f.gap > (adaptive ? pause(t.text) : 400);
  event(f.first + f.gap, "resume", "");
  event(f.last, "partial", f.revision);
  event(f.last + 100, "end", f.final);
  now = f.last + (adaptive ? 100 : 400);
  const id = c.start(t.text, "voice");
  now += 230;
  c.accept({ id, kind: "delta", seq: 1, text: "Okay." });
  now += 190;
  c.mark("pcm");
  now += 50;
  c.mark("playback");
  assert.equal(c.rows[0].text, f.final);
  assert.equal(c.rows.length, 1);
  return [
    f.id,
    f.slow ? "slow" : "fast",
    adaptive ? "adaptive" : "fixed",
    lastSample,
    Number(clipped),
    now - lastSample / 16,
  ];
}
const rows = fixtures().flatMap((f) => [simulate(f, false), simulate(f, true)]);
writeFileSync(
  "docs/replay.csv",
  "fixture,pace,policy,last_sample_16khz,early_candidate,simulated_ms\n" +
    rows.map((r) => r.join(",")).join("\n") +
    "\n",
);
for (const policy of ["fixed", "adaptive"]) {
  const group = rows.filter((r) => r[2] === policy);
  const times = group.map((r) => r[5]).sort((a, b) => a - b);
  console.log(
    "Synthetic",
    policy,
    group.length,
    "early candidates",
    group.filter((r) => r[4]).length,
    "p50",
    times[49],
    "p95",
    times[94],
  );
}
