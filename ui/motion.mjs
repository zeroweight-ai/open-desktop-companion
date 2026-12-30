// Tie generated frames to the actual AudioBufferSource start times, including
// gaps introduced by underruns. Only send the next second of scheduled audio.
export class MotionTrack {
  constructor(id, send, style = () => undefined) {
    this.id = id;
    this.send = send;
    this.style = style;
    this.frames = new Map();
    this.spans = [];
    this.pending = [];
    this.total = 0;
    this.sent = 0;
    this.played = 0;
  }
  schedule(buffer, when, rate = buffer.sampleRate) {
    if (!rate || this.ended || this.closed) return;
    this.rate = rate;
    this.spans.push({
      when,
      until: when + buffer.duration,
      offset: this.total,
    });
    this.pending.push({ pcm: buffer.getChannelData(0), cursor: 0 });
    this.total += buffer.length;
  }
  finish() {
    this.ended = true;
  }
  pump() {
    if (!this.rate || this.flushed || this.closed) return;
    const frame = this.rate / 25;
    // All normal Web Audio rates (including 44.1 and 48 kHz) divide by 25.
    if (!Number.isInteger(frame)) return;
    while (this.sent - this.played < this.rate) {
      const available = this.total - this.sent;
      const end = !!this.ended && available <= 16 * frame;
      const n = end
        ? available
        : Math.min(16, Math.floor(available / frame)) * frame;
      if (!end && !n) return;
      const pcm = new Float32Array(n);
      for (let i = 0; i < n;) {
        const part = this.pending[0];
        const take = Math.min(part.pcm.length - part.cursor, n - i);
        pcm.set(part.pcm.subarray(part.cursor, part.cursor + take), i);
        i += take;
        part.cursor += take;
        if (part.cursor === part.pcm.length) this.pending.shift();
      }
      this.sent += n;
      this.send({
        id: this.id,
        pcm,
        rate: this.rate,
        preview: this.sent - this.played < this.rate * 0.6,
        end,
        style: this.style(),
      });
      if (end) {
        this.flushed = true;
        return;
      }
    }
  }
  receive({ id, start, frames }) {
    if (id !== this.id || this.closed) return;
    const first = Math.floor((this.played * 25) / this.rate);
    frames.forEach((f, i) => {
      if (start + i >= first) this.frames.set(start + i, f);
    });
  }
  at(time) {
    if (this.closed) return;
    while (this.spans.length && this.spans[0].until <= time) {
      const span = this.spans.shift();
      this.played =
        span.offset + Math.round((span.until - span.when) * this.rate);
    }
    const span = this.spans[0];
    if (span && time >= span.when)
      this.played = span.offset + Math.floor((time - span.when) * this.rate);
    this.pump();
    const index = Math.floor((this.played * 25) / this.rate);
    for (const key of this.frames.keys())
      if (key < index) this.frames.delete(key);
    if (span && time >= span.when) return this.frames.get(index);
  }
  close() {
    this.closed = true;
    this.frames.clear();
    this.spans = [];
    this.pending = [];
    this.send({ id: this.id, stop: true });
  }
}
