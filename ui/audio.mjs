import { guessCue } from "./reactions.mjs";
import {
  Transcript,
  PauseModel,
  interruption,
  sentences,
  spoken,
} from "./core.mjs";
import { MotionTrack } from "./motion.mjs";
import { LipTrack } from "./lips.mjs";
// Read the lips this far ahead, to cover the trip to the character's window.
const lipLead = 0.05;
const bridge = window.zw;
function radio(a, kind, data) {
  bridge.send("radio", {
    lane: a.lane,
    id: a.id,
    kind,
    data,
    ...(kind === "open" ? a.config : {}),
  });
}
const idleMs = 30000;
const loaded = new WeakSet();
export async function captureNode(ctx) {
  if (!loaded.has(ctx)) {
    await ctx.audioWorklet.addModule("mic.js");
    loaded.add(ctx);
  }
  const module = await WebAssembly.compile(
    await (await fetch("aec.wasm")).arrayBuffer(),
  );
  return new AudioWorkletNode(ctx, "microphone", {
    numberOfInputs: 2,
    channelCount: 1,
    channelCountMode: "explicit",
    processorOptions: { module },
  });
}
// Runs on the next screen frame. Windows slows those down while the chat window
// is hidden or covered, and this window moves the avatar's lips, so a timer steps
// in when a frame is late. Returns a function that cancels both.
function everyFrame(run) {
  const cancel = () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
  };
  const go = () => {
    cancel();
    run();
  };
  const frame = requestAnimationFrame(go),
    timer = setTimeout(go, 20);
  return cancel;
}
export class AudioSession {
  constructor(ui) {
    this.ui = ui;
    this.pauses = new PauseModel();
  }
  // A separate provider stream per message lets even finish-only engines
  // speak a tool notice before the agent returns. Keep queued rows live.
  split = new WeakMap();
  reply(row, final = false) {
    if (!row.text || this.out?.report) return;
    const queued = this.queue.find((item) => item.row === row);
    if (queued) {
      queued.final = final;
      return;
    }
    const offset = this.split.get(row) || 0;
    const text = row.text.slice(offset);
    if (!text.trim()) return;
    if (this.out?.finished) {
      this.queue.push({ row, final });
      return;
    }
    if (!this.out) this.begin();
    this.out.row = row;
    this.out.rowOffset = offset;
    if (!offset) this.out.cue = row.cue;
    // Finish the first sentence immediately on providers that buffer writes.
    // The remainder uses one stream, even for a long multi-sentence message.
    if (
      !offset &&
      !final &&
      ["OpenRouter", "ElevenLabs"].includes(this.out.config.provider)
    ) {
      const chunk = sentences(text, true);
      if (!chunk) return;
      this.split.set(row, chunk.length);
      this.feed(chunk, true);
      if (text.slice(chunk.length).trim()) this.queue.push({ row, final });
      return;
    }
    this.feed(text, final);
  }
  // Queued rows carry their cue until playback. A late tag can also
  // arrive after the first sentence has started or finished playing.
  cueFor(row) {
    if (this.queue.some((item) => item.row === row) && this.out?.row !== row)
      return;
    if (this.out?.row === row && !this.out.playing) this.out.cue = row.cue;
    else this.ui.react?.(row.cue);
  }
  // Inline cues use offsets in the original row. Provider word timings take
  // priority, with proportional timing once the complete audio is available.
  playInlineCues(a, elapsed) {
    const cues = a.row?.inlineCues;
    if (!cues) return;
    while (a.nextCue < cues.length) {
      const { offset, cue } = cues[a.nextCue];
      const local = offset - a.rowOffset;
      if (local >= a.sent) break;
      if (local >= 0) {
        const prefix = spoken(a.row.text.slice(a.rowOffset, offset));
        const before = prefix.replace(/\s/g, "").length;
        const duration = a.until - a.start;
        const due = a.complete
          ? (duration * prefix.length) / Math.max(1, a.spokenLength)
          : prefix.length / 15;
        if (a.alignedLength > before ? a.playedLength <= before : elapsed < due)
          break;
        a.feeling = cue;
        this.ui.react?.(cue);
      }
      a.nextCue++;
    }
  }
  queue = [];
  // True through the pauses between words, unlike the loudness. A longer wait
  // for more speech, such as during a tool call, counts as not speaking.
  get speaking() {
    const a = this.out;
    return !!a?.playing && a.ctx.currentTime < a.until + 0.8;
  }
  stopOutput(result = "stopped", detail = "") {
    if (result !== "done") this.queue.length = 0;
    const a = this.out;
    this.out = null;
    if (a) {
      radio(a, "close");
      a.motion?.close();
      clearTimeout(a.timer);
      clearTimeout(a.deadline);
      a.nextFrame?.();
      for (const n of a.nodes) n.stop();
      a.gain.disconnect?.();
      a.analyser.disconnect?.();
      if (this.mic?.ctx !== a.ctx) a.ctx.close();
      this.ui.pose(0);
      this.ui.caption("");
      if (a.report) {
        if (result === "done" && !a.started)
          a.report(
            "error",
            "No audible sample detected. Check your voice and audio output.",
          );
        else a.report(result, detail);
      }
    }
    if (result === "done" && this.queue.length) {
      const next = this.queue.shift();
      this.reply(next.row, next.final);
    }
  }
  failOutput(message) {
    const test = this.out?.report;
    this.stopOutput("error", message);
    if (!test) {
      this.ui.failed?.();
      this.ui.notice(message, "tts");
    }
  }
  testVoice(options, report) {
    this.begin(options, report);
    this.feed("Hi! This is how I sound in ZeroWeight AI.", true);
  }
  begin(options, report) {
    if (this.out) this.stopOutput();
    const { tts, voices } = options || this.ui.settings();
    const mic = this.mic;
    const ctx =
      mic?.ctx ||
      new AudioContext({ sampleRate: 48000, latencyHint: "interactive" });
    const a = (this.out = {
      id: crypto.randomUUID(),
      lane: "out",
      config: { provider: tts, voice: voices?.[tts] },
      report,
      ctx,
      seq: 0,
      until: 0,
      nodes: new Set(),
      offset: 0,
      words: [],
      playedLength: 0,
      alignedLength: 0,
      spokenLength: 0,
      nextCue: 0,
      sent: 0,
      lips: new LipTrack(),
    });
    if (this.ui.motionEnabled?.())
      a.motion = new MotionTrack(
        a.id,
        (data) => bridge.send("motion", data),
        () =>
          this.ui.motionStyle?.(a.feeling || a.cue || guessCue(a.row?.text)),
      );
    a.gain = ctx.createGain();
    a.analyser = ctx.createAnalyser();
    a.analyser.fftSize = 512;
    a.gain.connect(a.analyser).connect(ctx.destination);
    if (mic?.node && mic.ctx === ctx) a.gain.connect(mic.node, 0, 1);
    const samples = new Float32Array(512);
    const update = () => {
      if (a !== this.out) return;
      a.analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const x of samples) sum += x * x;
      const raw = Math.min(1, Math.sqrt(sum / samples.length) * 7);
      const value = raw < 0.01 ? 0 : 0.65 * raw + 0.35 * (a.value || 0);
      const time = ctx.getOutputTimestamp().contextTime;
      while (a.start && a.words.length && a.words[0].start <= time - a.start) {
        const { word } = a.words.shift();
        a.playedLength += word.trim().length;
        this.ui.caption(word);
      }
      // Tie gestures to scheduled output, independent of the loudness gate.
      if (time >= a.start && !a.playing) {
        a.playing = true;
        const cue = a.cue || guessCue(a.row?.text);
        if (cue) this.ui.react?.(cue);
      }
      if (a.playing) this.playInlineCues(a, time - a.start);
      if (time >= a.start && value && !a.started) {
        a.started = true;
        this.ui.mark("playback");
        a.report?.("playing");
      }
      const frame = a.motion?.at(time);
      const lips = a.start
        ? a.lips.at(time + lipLead, a.start, frame)
        : undefined;
      const { speaking } = this;
      if (
        value ||
        a.value ||
        lips?.MouthOpen ||
        frame !== a.lastFrame ||
        speaking !== a.speaking
      )
        this.ui.pose(value, frame, lips);
      a.speaking = speaking;
      a.lastFrame = frame;
      a.value = value;
      a.nextFrame = everyFrame(update);
    };
    update();
    if (report) {
      a.deadline = setTimeout(() => {
        if (this.out === a)
          this.failOutput(
            "Test timed out. Check your connection and audio output.",
          );
      }, 35000);
      bridge.send("radio", {
        lane: a.lane,
        id: a.id,
        kind: "open",
        ...a.config,
        preview: true,
        method: options.method,
        testKey: options.testKey,
      });
    } else radio(a, "open");
  }
  feed(text, final = false) {
    const a = this.out;
    if (!a || a.finished) return;
    let rest = text.slice(a.sent);
    if (!final) {
      // Speak as soon as there is a sentence. Later ones wait until there is
      // enough for a natural delivery, and go out together if several are ready.
      rest = sentences(rest);
      if (!rest || (a.sent && rest.length < 24)) return;
    }
    const clean = spoken(rest);

    a.sent += rest.length;
    if (clean || final) {
      a.spokenLength += clean.length + 1;
      this.ui.mark("synthesis");
      radio(a, final ? "finish" : "write", clean + " ");
      a.finished = final;
    }
  }
  duck(on) {
    const a = this.out;
    if (a) a.gain.gain.setTargetAtTime(on ? 0.18 : 1, a.ctx.currentTime, 0.015);
  }
  receive(m) {
    if (m.lane === "mic") return this.asr(m);
    const a = this.out;
    if (!a || m.id !== a.id || m.seq <= a.seq) return;
    a.seq = m.seq;
    const { ctx } = a;
    if (m.event === "error") {
      this.failOutput(m.data);
      return;
    }
    if (m.event === "alignment") {
      const { words, start, chars, charStartTimesMs, base = 0 } = m.data;
      const list = words || chars,
        times = (start || charStartTimesMs?.map((t) => t / 1000))?.map(
          (t) => t + base,
        );
      if (list && times) {
        a.lips.spell(list, times);
        for (let i = 0; i < list.length && a.words.length < 4096; i++) {
          const word = words ? list[i] + " " : list[i];
          a.alignedLength += word.trim().length;
          a.words.push({ word, start: times[i] });
        }
      }
    }
    if (m.event === "pcm" && m.data.length >= 2) {
      if (m.offset !== a.offset || m.data.length % 2) {
        this.failOutput("Audio discontinuity. Continuing in text.");
        return;
      }
      const rate = m.rate ?? 24000;
      const raw = new DataView(m.data.buffer, m.data.byteOffset, m.data.length);
      const buf = ctx.createBuffer(1, Math.floor(raw.byteLength / 2), rate);
      const pcm = buf.getChannelData(0);
      for (let i = 0; i < pcm.length; i++)
        pcm[i] = raw.getInt16(i * 2, true) / 32768;
      const node = ctx.createBufferSource();
      node.buffer = buf;
      node.connect(a.gain);
      if (!a.start) {
        this.ui.mark("pcm");
      }
      const when =
        a.until >= ctx.currentTime && a.until
          ? a.until
          : ctx.currentTime + 0.05;
      a.start ??= when;
      a.nodes.add(node);
      node.onended = () => {
        a.nodes.delete(node);
        if (this.out === a) radio(a, "played", m.offset);
      };
      if (a !== this.out) return;
      node.start(when);
      a.until = when + buf.duration;
      a.offset += pcm.length;
      a.motion?.schedule(buf, when, rate);
      a.lips.push(pcm, when, rate);
    }
    if (m.event === "done") {
      a.complete = true;
      a.motion?.finish();
      const finish = () => {
        if (this.out !== a) return;
        const remaining = a.until - ctx.currentTime;
        if (remaining > 0) a.timer = setTimeout(finish, remaining * 1000 + 120);
        else this.stopOutput("done");
      };
      a.timer = setTimeout(
        finish,
        Math.max(0, a.until - ctx.currentTime) * 1000 + 120,
      );
    }
  }
  async listen() {
    if (this.mic) return;
    const { asr, language } = this.ui.settings();
    const a = (this.mic = {
      lane: "mic",
      id: crypto.randomUUID(),
      config: { provider: asr, language },
      t: new Transcript(),
      last: 0,
      frames: [],
      level: 0,
    });
    this.ui.listening(true);
    try {
      if (!(await bridge.ask("permission", "microphone"))) throw Error();
      if (a !== this.mic) return;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false,
        },
      });
      if (this.mic !== a) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      a.stream = stream;
      const track = stream.getAudioTracks()[0];
      track.onended = () => {
        if (a === this.mic) this.closeMic();
      };
      if (!track.getSettings().echoCancellation) throw Error();
      const ctx = (a.ctx =
        this.out?.ctx ||
        new AudioContext({
          sampleRate: 48000,
          latencyHint: "interactive",
        }));
      const node = await captureNode(ctx);
      if (this.mic !== a) {
        node.port.close();
        return;
      }
      a.node = node;
      node.onprocessorerror = () => {
        if (this.mic === a) {
          this.closeMic();
          this.ui.notice("The microphone stopped. Tap to talk again.");
        }
      };
      node.port.onmessage = ({ data }) => this.capture(a, data);
      a.source = ctx.createMediaStreamSource(stream);
      a.source.connect(node);
      node.connect(ctx.destination);
      this.out?.gain.connect(node, 0, 1);
      bridge.send("handsFree", true);
      if (a.config.provider === "OpenRouter") {
        a.id = null;
        this.ui.micState?.("idle");
      } else {
        this.ui.micState?.("connecting");
        this.watchIdle(a);
        radio(a, "open");
      }
    } catch {
      if (a === this.mic) {
        this.closeMic();
        this.ui.notice(
          "ZeroWeight AI can’t use your microphone. Allow it, then tap to talk again.",
          "microphone",
        );
      }
    }
  }
  // Listens for another language from now on. Words already being said finish
  // with the old one.
  speak(language) {
    const a = this.mic;
    if (!a || a.released || a.config.language === language) return;
    a.config.language = language;
    this.reopen(a);
  }
  reopen(a) {
    a.stale = false;
    // Without an open lane, the next one picks up the change by itself.
    if (!a.node || !a.id || a.config.provider === "OpenRouter") return;
    if (a.speaking || a.t.text) return void (a.stale = true);
    radio(a, "close");
    clearTimeout(a.idleTimer);
    clearTimeout(a.timer);
    a.id = crypto.randomUUID();
    a.t = new Transcript();
    this.ui.micState?.("connecting");
    this.watchIdle(a);
    radio(a, "open");
  }
  watchIdle(a) {
    a.activity = performance.now();
    const check = () => {
      if (this.mic !== a || !a.id) return;
      const remaining = idleMs - (performance.now() - a.activity);
      if (remaining > 0) {
        a.idleTimer = setTimeout(check, remaining);
        return;
      }
      radio(a, "close");
      a.id = null;
      a.speaking = false;
      clearTimeout(a.timer);
      if (a.t.text) this.ui.draft(a.t.text);
      a.t = new Transcript();
      a.last = 0;
      this.ui.live("");
      this.ui.micState?.("idle");
    };
    a.idleTimer = setTimeout(check, idleMs);
  }
  capture(a, { frame, samples, voice, playback }) {
    if (this.mic !== a || a.released || a.transcribing) return;
    let energy = 0;
    for (const s of frame) energy += s * s;
    const speech = voice && energy / 160 > 65 ** 2;
    a.level = speech ? Math.min(10, a.level + 1) : 0;
    a.frames.push(frame);
    // Keep 300 ms locally while the network lane is closed.
    if (!a.id && a.frames.length > 30) a.frames.shift();
    // Brief residual echo is common when the render path changes.
    const threshold = playback ? 6 : 3;
    if (!speech) a.speaking = false;
    if (a.level >= threshold || a.speaking) {
      if (!a.speaking) {
        a.speaking = true;
        this.ui.mark("onset");
        if (a.last && a.t.text) this.pauses.observe(performance.now() - a.last);
      }
      if (!a.id) {
        a.id = crypto.randomUUID();
        if (a.config.provider === "OpenRouter") a.recorded = 0;
        else this.watchIdle(a);
        this.ui.micState?.("reconnecting");
        radio(a, "open");
        // The host queues these bytes and subsequent packets until provider ready.
        this.flush(a);
      }
      a.activity = a.last = performance.now();
      a.sample = samples;
      this.duck(true);
      clearTimeout(a.restore);
      a.restore = setTimeout(() => this.duck(false), 350);
    }
    if (a.id && a.frames.length >= 8) this.flush(a);
    // Whisper accepts whole utterances. End each on local silence, or at the recording limit.
    if (
      a.id &&
      a.config.provider === "OpenRouter" &&
      (a.recorded + a.frames.length >= 6000 ||
        performance.now() - a.last > (this.ui.settings().patient ? 1500 : 850))
    ) {
      this.finishRecording(a);
    }
  }
  flush(a) {
    if (!a.frames.length) return;
    if (a.config.provider === "OpenRouter") a.recorded += a.frames.length;
    const data = new Int16Array(a.frames.length * 160);
    a.frames.forEach((frame, i) => data.set(frame, 160 * i));
    a.frames = [];
    radio(a, "write", new Uint8Array(data.buffer));
  }
  finishRecording(a) {
    if (a.transcribing) return;
    this.flush(a);
    a.transcribing = true;
    radio(a, "finish");
    this.ui.live("Transcribing…");
  }
  finishListening() {
    const a = this.mic;
    if (!a || a.released) return;
    if (!a.node || !a.id || (!a.last && !a.t.text)) return this.closeMic();
    // Nothing was said since the last message, only noise. Just stop.
    if (
      !a.t.text &&
      a.config.provider !== "OpenRouter" &&
      performance.now() - a.last > 1200
    )
      return this.closeMic();
    a.released = true;
    clearTimeout(a.timer);
    clearTimeout(a.idleTimer);
    this.disconnect(a);
    bridge.send("handsFree", false);
    this.ui.listening(false);
    if (a.t.parts.length && !a.t.partial && performance.now() - a.last > 300)
      return this.commit(a);
    this.finishRecording(a);
    a.deadline = setTimeout(
      () => {
        if (this.mic !== a) return;
        // The service never finalized it, so send the words shown so far.
        if (a.t.text) return this.commit(a);
        // Stopping is deliberate, so silence isn't a problem to report.
        this.closeMic();
      },
      a.config.provider === "OpenRouter" ? 31000 : a.t.text ? 2600 : 1500,
    );
  }
  disconnect(a) {
    a.stream?.getTracks().forEach((t) => t.stop());
    a.source?.disconnect();
    if (a.node) {
      if (this.out && this.out.ctx === a.ctx) this.out.gain.disconnect(a.node);
      a.node.port.postMessage("close");
      a.node.port.close();
      a.node.disconnect();
      a.node = null;
    }
    if (a.ctx !== this.out?.ctx) a.ctx?.close();
    a.ctx = null;
  }
  closeMic(preserve = true) {
    const a = this.mic;
    if (!a) return;
    this.mic = null;
    clearTimeout(a.timer);
    clearTimeout(a.deadline);
    clearTimeout(a.restore);
    clearTimeout(a.idleTimer);
    this.disconnect(a);
    a.frames = [];
    if (a.id) radio(a, "close");
    if (!a.released) bridge.send("handsFree", false);
    this.duck(false);
    if (preserve && a.t.text) this.ui.draft(a.t.text);
    a.t.clear();
    this.ui.live("");
    this.ui.listening(false);
  }
  commit(a) {
    if (this.mic !== a || !a.t.text) return;
    const text = a.t.text;
    const lastVoice = a.last;
    a.t.clear();
    if (a.released) this.closeMic(false);
    else {
      a.last = 0;
      a.speaking = false;
      if (a.stale) this.reopen(a);
    }
    this.ui.live("");
    this.duck(false);
    this.ui.submit(text, "voice", false, lastVoice);
  }
  asr(m) {
    const a = this.mic;
    if (!a?.id || a.id !== m.id || !a.t.apply(m)) return;
    if (m.event === "error") {
      const stopping = a.released;
      this.closeMic();
      if (!stopping) this.ui.notice(m.data, "asr");
      return;
    }
    if (m.event === "ready") {
      if (!a.released) this.ui.micState?.("connected");
      return;
    }
    clearTimeout(a.timer);
    const text = a.t.text;
    if (text.length > 8000) {
      this.closeMic();
      return;
    }
    this.ui.live(text);
    if (
      a.config.provider === "OpenRouter" &&
      m.event === "final" &&
      !a.released
    ) {
      radio(a, "close");
      a.id = null;
      a.transcribing = false;
      a.t = new Transcript();
      a.t.parts = [text];
      a.level = 0;
      a.speaking = false;
      this.ui.micState?.("idle");
    }
    const action = interruption(text);
    if (this.out || this.ui.busy()) {
      if (action === "cue") {
        this.duck(false);
        if (["end", "final"].includes(m.event)) {
          if (a.released) return this.closeMic(false);
          a.t.clear();
          this.ui.live("");
        }
        return;
      }
      if (action === "take" || action === "stop") this.ui.stop();
    }
    if (action === "stop") {
      if (["end", "final"].includes(m.event)) {
        if (a.released) return this.closeMic(false);
        a.t.clear();
        this.ui.live("");
      }
      return;
    }
    if (!text || !["end", "final"].includes(m.event)) return;
    this.ui.mark("stable");
    if (a.released || a.config.provider === "OpenRouter") {
      if (a.config.provider === "Gemini")
        a.timer = setTimeout(() => this.commit(a), 260);
      else this.commit(a);
      return;
    }
    const gap = this.pauses.delay(text, this.ui.settings().patient);
    const wait = () => {
      if (a !== this.mic) return;
      const remaining = gap - (performance.now() - a.last);
      if (remaining > 0) a.timer = setTimeout(wait, remaining);
      else this.commit(a);
    };
    if (m.event === "end" && gap <= 800 && performance.now() - a.last > 100)
      this.commit(a);
    else
      a.timer = setTimeout(
        wait,
        m.event === "end"
          ? 100
          : Math.max(50, gap - (performance.now() - a.last)),
      );
  }
}
