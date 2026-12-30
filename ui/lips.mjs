// Mouth shapes from the sound itself. Audio arrives before it plays, so the
// lips can be read slightly ahead and land on time. Three sources combine:
//   loudness   opens and shuts the mouth on every syllable
//   visemes    vowel color gives the shape: wide (ee), open (ah) or round (oo),
//              refined by the spoken letters when a voice service sends timings
//   generator  the motion model adds its delivery, but only while there is sound
const size = 1024;
const cos = new Float32Array(size / 2),
  sin = new Float32Array(size / 2),
  hann = new Float32Array(size);
for (let i = 0; i < size / 2; i++) {
  cos[i] = Math.cos((2 * Math.PI * i) / size);
  sin[i] = Math.sin((2 * Math.PI * i) / size);
}
for (let i = 0; i < size; i++)
  hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));

// In-place radix-2 transform. Returns the power of each bin.
function spectrum(re) {
  const im = new Float32Array(size);
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let span = 2; span <= size; span *= 2) {
    const half = span / 2,
      step = size / span;
    for (let from = 0; from < size; from += span)
      for (let k = 0; k < half; k++) {
        const c = cos[k * step],
          s = -sin[k * step],
          a = from + k,
          b = a + half;
        const x = re[b] * c - im[b] * s,
          y = re[b] * s + im[b] * c;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
  }
  return re.map((v, i) => v * v + im[i] * im[i]);
}
export function bands(samples, rate) {
  const power = spectrum(samples.map((v, i) => v * hann[i]));
  const sum = (low, high) => {
    let total = 0;
    const last = Math.min(size / 2, Math.round((high * size) / rate));
    for (let i = Math.round((low * size) / rate); i < last; i++)
      total += power[i];
    return total;
  };
  return { sum };
}

// How each written vowel looks: [open, form], where form runs from round (-1)
// to wide (1). Consonants that press the lips together shut the mouth.
const letters = {
  a: [0.9, 0.05],
  e: [0.55, 0.5],
  i: [0.3, 0.9],
  y: [0.3, 0.8],
  o: [0.6, -0.65],
  u: [0.35, -0.95],
  w: [0.3, -0.9],
};
const shut = /[mbp]/;

const clamp = (v, low = 0, high = 1) => Math.max(low, Math.min(high, v));
const sigmoid = (v) => 1 / (1 + Math.exp(-v));
const decibels = (v) => 10 * Math.log10(v + 1e-12);

// The shape of one instant of sound, independent of how loud it is.
export function shapeOf(samples, rate) {
  const { sum } = bands(samples, rate);
  const low = sum(200, 450),
    mid = sum(450, 700),
    high = sum(700, 1100),
    upper = sum(1100, 1700),
    front = sum(1700, 3500),
    hiss = sum(4000, 9000);
  const voiced = low + mid + high + upper + front;
  if (!voiced) return { open: 0, form: 0 };
  // Teeth-together sounds such as s and sh are loud but barely open.
  if (hiss > 1.2 * voiced) return { open: 0.12, form: 0.35 };
  const jaw = sigmoid(
    (decibels((high + upper + 0.35 * mid) / (low + 1e-12)) + 3) / 3,
  );
  // Either the upper part of the voice stands out, or nearly everything is in
  // the lowest band with some brightness left, as in a deep "ee".
  const deep =
    sigmoid((decibels(low / voiced) + 2.5) * 2) *
    sigmoid((decibels(front / voiced) + 16.5) / 1.5);
  const wide = Math.max(
    deep,
    // A trace of brightness, as in a breathy "oo", doesn't count.
    sigmoid((decibels(front / (upper + 1e-12)) - 4) / 3.5) *
      sigmoid((decibels(front / voiced) + 21) / 0.8),
  );
  const round = (1 - wide) * sigmoid(-(decibels(upper / voiced) + 9.5) / 1.8);
  return {
    open: (0.35 + 0.65 * jaw) * (1 - 0.3 * round),
    form: wide * (1 - 0.5 * jaw) - round,
  };
}

export class LipTrack {
  chunks = [];
  marks = [];
  peak = 0.06;
  open = 0;
  form = 0;

  push(pcm, when, rate) {
    this.chunks.push({ pcm, when, rate, until: when + pcm.length / rate });
    this.rate = rate;
  }
  // Spoken letters with their start times in seconds from the first sample.
  // Whole words spread their letters over the time until the next word.
  spell(items, starts) {
    items.forEach((item, i) => {
      const text = item.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
      const next = starts[i + 1] ?? starts[i] + 0.09 * text.length;
      const step = Math.min(0.14, (next - starts[i]) / text.length);
      [...text].forEach((letter, k) => {
        if (letters[letter] || shut.test(letter))
          this.marks.push({
            letter,
            exact: items[i].trim().length === 1,
            from: starts[i] + k * step,
            until: starts[i] + (k + 1) * step,
          });
      });
    });
  }
  read(center, count) {
    const out = new Float32Array(count);
    const from = center - count / 2 / this.rate;
    for (const { pcm, when, rate, until } of this.chunks) {
      if (until <= from || when >= from + count / rate) continue;
      const shift = Math.round((from - when) * rate);
      for (
        let i = Math.max(0, -shift);
        i < count && i + shift < pcm.length;
        i++
      )
        out[i] = pcm[i + shift];
    }
    return out;
  }
  // `time` is on the audio clock, `origin` is when the speech began, and
  // `generated` is the motion model's frame for this moment.
  at(time, origin, generated) {
    const dt = clamp(time - (this.last ?? time - 0.016), 0.001, 0.1);
    this.last = time;
    while (this.chunks.length && this.chunks[0].until < time - 0.1)
      this.chunks.shift();
    while (this.marks.length && this.marks[0].until < time - origin - 0.1)
      this.marks.shift();
    let level = 0,
      shape = { open: 0, form: 0 };
    if (this.chunks.length) {
      const window = this.read(time, size);
      const near = Math.round(0.011 * this.rate);
      let energy = 0;
      for (let i = size / 2 - near; i < size / 2 + near; i++)
        energy += window[i] ** 2;
      const loudness = Math.sqrt(energy / (2 * near));
      // Compare with this voice's own recent peak, so quiet voices move too.
      this.peak = Math.max(0.03, loudness, this.peak * Math.exp(-dt / 5));
      level = clamp((loudness / this.peak - 0.05) / 0.55);
      if (level) shape = shapeOf(window, this.rate);
    }
    let open = level ** 0.65 * shape.open,
      form = shape.form;
    const spoken = this.marks.find(
      (m) => m.from <= time - origin && time - origin < m.until,
    );
    if (spoken && level) {
      // Letter times are exact. Letters inside a timed word are estimates.
      const trust = spoken.exact ? 0.6 : 0.3;
      const look = letters[spoken.letter];
      if (look) {
        form += (look[1] - form) * trust;
        open *= 1 + trust * (look[0] - 0.6);
      } else open *= 1 - trust * 1.4;
    }
    const model = generated?.params;
    if (model) {
      open =
        0.85 * open + 0.15 * (model.MouthOpen || 0) * Math.min(1, 3 * level);
      form = 0.7 * form + 0.3 * (model.MouthForm || 0);
    }
    // Lips open fast and close almost as fast. The shape glides between sounds.
    const ease = (seconds) => 1 - Math.exp(-dt / seconds);
    this.open += (open - this.open) * ease(open > this.open ? 0.016 : 0.028);
    this.form += ((level ? form : 0) - this.form) * ease(0.045);
    if (this.open < 0.015) this.open = 0;
    return {
      MouthOpen: clamp(this.open),
      MouthForm: clamp(this.form, -1, 1),
      MouthFunnel: clamp(-this.form) * Math.min(1, 4 * this.open),
    };
  }
}
