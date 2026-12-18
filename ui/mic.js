import { instantiate } from "@ai-ecoverse/wasm-webrtc-audio-processing";

// 7.2 kHz windowed sinc before 48 -> 16 kHz decimation.
const taps = Float32Array.from({ length: 49 }, (_, i) => {
  const k = i - 24;
  return k === 0
    ? 0.3
    : (Math.sin(0.3 * Math.PI * k) / (Math.PI * k)) *
        (0.5 + 0.5 * Math.cos((Math.PI * k) / 24));
});
// Catch delayed playback leaking through during AEC convergence. Compare the
// cleaned block to the last 320 ms of render audio, independent of gain and
// polarity. Only suppress a close waveform match so a user can interrupt.
class EchoGuard {
  history = new Float32Array(5120 + 160);
  remaining = 0;
  matches(frame, reference) {
    const h = this.history;
    h.copyWithin(0, 160);
    let peak = 0;
    for (let i = 0; i < 160; i++) {
      const x = reference[3 * i];
      h[5120 + i] = x;
      peak = Math.max(peak, Math.abs(x));
    }
    if (peak > 0.001) this.remaining = 33;
    if (!this.remaining) return false;
    this.remaining--;
    let power = 0;
    for (let i = 0; i < 160; i += 4) power += frame[i] ** 2;
    if (power < 40 * 12 ** 2) return false;
    for (let p = 5120; p >= 0; p--) {
      let dot = 0,
        energy = 0;
      for (let i = 0; i < 160; i += 4) {
        const x = h[p + i];
        dot += frame[i] * x;
        energy += x * x;
      }
      if (energy > 1e-7 && dot * dot > 0.6 * power * energy) {
        let fullPower = 0;
        dot = energy = 0;
        for (let i = 0; i < 160; i++) {
          const x = h[p + i];
          dot += frame[i] * x;
          fullPower += frame[i] ** 2;
          energy += x * x;
        }
        if (dot * dot > 0.64 * fullPower * energy) return true;
      }
    }
    return false;
  }
}
class Microphone extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();
    if (processorOptions?.module) {
      this.apm = instantiate(processorOptions.module).create({
        sampleRate: 48000,
        noiseSuppression: "moderate",
        vad: 2,
      });
      this.guard = new EchoGuard();
      this.reference = new Float32Array(480);
      this.history = new Float32Array(528);
      this.cleaned = this.history.subarray(48);
      this.port.onmessage = () => {
        this.apm.destroy();
        this.closed = true;
      };
    }
    this.input = new Float32Array(this.apm ? 480 : 160);
    this.frame = new Int16Array(160);
    this.n = this.samples = 0;
  }
  process(inputs) {
    if (this.closed) return false;
    const mic = inputs[0][0],
      ref = inputs[1]?.[0];
    if (mic)
      for (let i = 0; i < mic.length; i++) {
        this.input[this.n] = mic[i];
        if (this.apm) this.reference[this.n] = ref?.[i] ?? 0;
        if (++this.n === this.input.length) {
          this.n = 0;
          // The wrapper returns the previous block and reports VAD for the new block.
          const voice = this.voice;
          if (this.apm) {
            this.apm.cancel(this.input, this.reference, this.cleaned);
            const stats = this.apm.stats();
            if (stats.errors) throw Error("Audio processing failed");
            this.voice = stats.voice;
          }
          for (let j = 0; j < 160; j++) {
            let x = this.input[j];
            if (this.apm) {
              x = 0;
              for (let k = 0; k < taps.length; k++)
                x += taps[k] * this.history[3 * j + k];
            }
            this.frame[j] = Math.max(-32768, Math.min(32767, x * 32768));
          }
          this.history?.copyWithin(0, 480);
          if (this.guard?.matches(this.frame, this.reference))
            this.frame.fill(0);
          this.samples += 160;
          this.port.postMessage({
            frame: this.frame,
            samples: this.samples,
            voice: !!voice,
            playback: !!this.guard?.remaining,
          });
        }
      }
    return true;
  }
}
registerProcessor("microphone", Microphone);
