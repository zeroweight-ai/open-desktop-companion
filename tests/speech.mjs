// Speech-like sound made in code, so tests need no recording: a buzzing voice
// shaped into changing vowels, with syllables, pauses and soft consonants.
const vowels = [
  [730, 1090, 2440],
  [270, 2290, 3010],
  [570, 840, 2410],
  [530, 1840, 2480],
  [300, 870, 2240],
];
export function speech(rate, seconds) {
  const out = new Float32Array(Math.round(rate * seconds));
  const state = [0, 1, 2].map(() => [0, 0]);
  let phase = 0,
    seed = 1,
    peak = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate,
      syllable = Math.floor(t * 4.5),
      part = t * 4.5 - syllable;
    seed = (seed * 16807) % 2147483647;
    const noise = seed / 1073741823.5 - 1;
    // Every seventh syllable is a pause.
    const loud = syllable % 7 === 6 ? 0 : Math.sin(Math.PI * part) ** 0.6;
    phase += (190 + 35 * Math.sin(t * 2.1) + 12 * Math.sin(t * 9)) / rate;
    if (phase >= 1) phase -= 1;
    const source = (1 - 2 * phase + 0.08 * noise) * loud;
    let sample = 0;
    vowels[(syllable * 3) % vowels.length].forEach((formant, k) => {
      const r = Math.exp((-Math.PI * (70 + 30 * k)) / rate),
        s = state[k];
      const y =
        source * (1 - r) +
        2 * r * Math.cos((2 * Math.PI * formant) / rate) * s[0] -
        r * r * s[1];
      s[1] = s[0];
      s[0] = y;
      sample += y / (k + 1);
    });
    if (part < 0.12 && loud) sample += 0.02 * noise;
    out[i] = sample;
    peak = Math.max(peak, Math.abs(sample));
  }
  return out.map((v) => (0.6 * v) / peak);
}
