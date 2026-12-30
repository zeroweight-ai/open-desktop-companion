import test from "node:test";
import assert from "node:assert/strict";
import { LipTrack, shapeOf } from "../ui/lips.mjs";
const rate = 24000;
// A crude voice: a 120 Hz buzz whose harmonics peak at the given frequencies.
function vowel(peaks, seconds = 0.5) {
  const out = new Float32Array(rate * seconds);
  for (let hz = 120; hz < 4000; hz += 120) {
    const gain = peaks.reduce(
      (sum, [at, level]) => sum + level * Math.exp(-(((hz - at) / 120) ** 2)),
      0.0005,
    );
    for (let i = 0; i < out.length; i++)
      out[i] += 0.1 * gain * Math.sin((2 * Math.PI * hz * i) / rate);
  }
  return out;
}
const ah = vowel([
    [750, 1],
    [1200, 0.8],
  ]),
  ee = vowel([
    [300, 1],
    [2400, 0.4],
  ]),
  oo = vowel([
    [320, 1],
    [700, 0.4],
  ]);
const middle = (pcm) => pcm.slice(4000, 5024);
function play(pcm, { from = 0, until = pcm.length / rate, ...rest } = {}) {
  const lips = new LipTrack();
  lips.push(pcm, 1, rate);
  if (rest.letters) lips.spell(rest.letters, rest.starts);
  const out = [];
  for (let t = from; t < until; t += 1 / 60)
    out.push({ t, ...lips.at(1 + t, 1, rest.generated) });
  return out;
}
test("vowels get their own mouth shapes", () => {
  const a = shapeOf(middle(ah), rate),
    i = shapeOf(middle(ee), rate),
    u = shapeOf(middle(oo), rate);
  assert.ok(a.open > i.open + 0.3 && a.open > u.open + 0.3);
  assert.ok(i.form > 0.5, "ee is wide");
  assert.ok(u.form < -0.5, "oo is round");
});
test("the mouth opens and closes with each syllable, quiet or loud", () => {
  for (const volume of [0.3, 1]) {
    const pcm = new Float32Array(rate);
    for (const start of [0.2, 0.6])
      pcm.set(
        ah.subarray(0, rate * 0.2).map((v) => v * volume),
        start * rate,
      );
    const frames = play(pcm);
    const at = (t) => frames.find((f) => f.t >= t).MouthOpen;
    assert.equal(at(0.1), 0);
    assert.ok(at(0.27) > 0.4 && at(0.67) > 0.4);
    assert.ok(at(0.52) < 0.05, "closed between syllables");
    assert.ok(at(0.95) < 0.05, "closed at the end");
  }
});
test("the motion model colors speech but never moves the lips in silence", () => {
  const generated = { params: { MouthOpen: 1, MouthForm: 1 } };
  for (const f of play(new Float32Array(rate), { generated }))
    assert.equal(f.MouthOpen, 0);
  const plain = play(oo).at(-10),
    styled = play(oo, { generated }).at(-10);
  assert.ok(styled.MouthOpen > plain.MouthOpen);
  assert.ok(styled.MouthForm > plain.MouthForm);
});
test("spoken letters close the lips on m, b and p", () => {
  const shut = play(ah, { letters: ["a", "m", "a"], starts: [0, 0.2, 0.3] });
  const plain = play(ah);
  const at = (frames) => frames.find((f) => f.t >= 0.28).MouthOpen;
  assert.ok(at(shut) < 0.5 * at(plain));
});
