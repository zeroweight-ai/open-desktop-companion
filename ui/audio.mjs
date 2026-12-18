import { Transcript, PauseModel, interruption, spoken } from "./core.mjs";
import { MotionTrack } from "./motion.mjs";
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
export async function captureNode(ctx, manual) {
  if (!loaded.has(ctx)) {
    await ctx.audioWorklet.addModule("mic.js");
    loaded.add(ctx);
  }
  if (manual) return new AudioWorkletNode(ctx, "microphone");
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
export class AudioSession {
  constructor(ui) {
    this.ui = ui;
    this.pauses = new PauseModel();
  }
  stopOutput(result = "stopped", detail = "") {
    const a = this.out;
    this.out = null;
    if (a) {
      radio(a, "close");
      a.motion?.close();
      clearTimeout(a.timer);
      clearTimeout(a.deadline);
      cancelAnimationFrame(a.raf);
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
  }
  failOutput(message) {
    const test = this.out?.report;
    this.stopOutput("error", message);
    if (!test) this.ui.notice(message);
  }
  testVoice(options, report) {
    this.begin(options, report);
    this.feed("Hi! This is how I sound in ZeroWeight.", true);
  }
  begin(options, report) {
    this.stopOutput();
    const { tts, voices } = options || this.ui.settings();
    const mic = this.mic;
    const ctx =
      (mic && !mic.config.manual && mic.ctx) ||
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
      sent: 0,
    });
    if (this.ui.motionEnabled?.())
      a.motion = new MotionTrack(a.id, (data) => bridge.send("motion", data));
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
        this.ui.caption(a.words.shift().word);
      }
      if (time >= a.start && value && !a.started) {
        a.started = true;
        this.ui.mark("playback");
        a.report?.("playing");
      }
      const frame = a.motion?.at(time);
      if (value || a.value || frame !== a.lastFrame) this.ui.pose(value, frame);
      a.lastFrame = frame;
      a.value = value;
      a.raf = requestAnimationFrame(update);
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
    const rest = text.slice(a.sent);
    if (!final && !/[!?。]\s$|[a-z]{4,}\.\s$/i.test(rest)) return;
    if (!final && rest.length < 24) return;
    const clean = spoken(rest);
    if (!final && /[<{`]/.test(rest)) return;
    a.sent = text.length;
    if (clean || final) {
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
      const { words, start, chars, charStartTimesMs } = m.data;
      const list = words || chars,
        times = start || charStartTimesMs?.map((t) => t / 1000);
      if (list && times)
        for (let i = 0; i < list.length && a.words.length < 4096; i++)
          a.words.push({
            word: words ? list[i] + " " : list[i],
            start: times[i],
          });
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
      if (!a.start) this.ui.mark("pcm");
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
    }
    if (m.event === "done") {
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
  async listen(manual) {
    if (this.mic) return;
    const a = (this.mic = {
      lane: "mic",
      id: crypto.randomUUID(),
      config: { provider: this.ui.settings().asr, manual },
      t: new Transcript(),
      last: 0,
      frames: [],
      level: 0,
    });
    this.ui.listening(true, manual);
    try {
      if (!(await bridge.ask("permission", "microphone"))) throw Error();
      if (a !== this.mic) return;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: manual,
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
      if (!manual && !track.getSettings().echoCancellation) throw Error();
      const ctx = (a.ctx =
        (!manual && this.out?.ctx) ||
        new AudioContext({
          sampleRate: manual ? 16000 : 48000,
          latencyHint: "interactive",
        }));
      const node = await captureNode(ctx, manual);
      if (this.mic !== a) {
        node.port.close();
        return;
      }
      a.node = node;
      node.onprocessorerror = () => {
        if (this.mic === a) {
          this.closeMic();
          this.ui.notice("Microphone processing stopped. Restart voice input.");
        }
      };
      node.port.onmessage = ({ data }) => this.capture(a, data);
      a.source = ctx.createMediaStreamSource(stream);
      a.source.connect(node);
      node.connect(ctx.destination);
      if (!manual) {
        this.out?.gain.connect(node, 0, 1);
        bridge.send("handsFree", true);
        this.ui.micState?.("connecting");
        this.watchIdle(a);
      }
      radio(a, "open");
    } catch {
      if (a === this.mic) {
        this.closeMic();
        this.ui.notice(
          "Microphone or echo control unavailable. Check permissions or use push-to-talk.",
        );
      }
    }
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
    if (this.mic !== a || a.released) return;
    let energy = 0;
    for (const s of frame) energy += s * s;
    const speech = a.config.manual
      ? energy / 160 > 850 ** 2
      : voice && energy / 160 > 65 ** 2;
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
        this.watchIdle(a);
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
  }
  flush(a) {
    if (!a.frames.length) return;
    const data = new Int16Array(a.frames.length * 160);
    a.frames.forEach((frame, i) => data.set(frame, 160 * i));
    a.frames = [];
    radio(a, "write", new Uint8Array(data.buffer));
  }
  release() {
    const a = this.mic;
    if (!a?.config.manual || a.released) return;
    if (!a.node) return this.closeMic();
    a.released = true;
    this.flush(a);
    this.disconnect(a);
    radio(a, "finish");
    this.ui.listening(false);
    this.ui.live("Finalizing…");
    if (a.t.parts.length && !a.t.partial && performance.now() - a.last > 300)
      return this.commit(a);
    a.deadline = setTimeout(
      () => {
        if (a === this.mic) {
          this.closeMic();
          this.ui.notice("No final transcript. Review any captured draft.");
        }
      },
      a.config.provider === "OpenRouter" ? 31000 : 2400,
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
    if (!a.config.manual) bridge.send("handsFree", false);
    this.duck(false);
    if (preserve && a.t.text) this.ui.draft(a.t.text);
    a.t.clear();
    this.ui.live("");
    this.ui.listening(false);
  }
  commit(a) {
    if (this.mic !== a || !a.t.text) return;
    const text = a.t.text;
    a.t.clear();
    if (a.config.manual) this.closeMic(false);
    this.ui.live("");
    this.duck(false);
    this.ui.submit(text, "voice");
  }
  asr(m) {
    const a = this.mic;
    if (!a?.id || a.id !== m.id || !a.t.apply(m)) return;
    if (m.event === "error") {
      this.closeMic();
      this.ui.notice(m.data);
      return;
    }
    if (m.event === "ready") {
      if (!a.config.manual) this.ui.micState?.("connected");
      return;
    }
    clearTimeout(a.timer);
    const text = a.t.text;
    if (text.length > 8000) {
      this.closeMic();
      return;
    }
    this.ui.live(text);
    const action = interruption(text);
    if (this.out || this.ui.busy()) {
      if (action === "cue") {
        this.duck(false);
        if (["end", "final"].includes(m.event)) {
          a.t.clear();
          this.ui.live("");
        }
        return;
      }
      if (action === "take" || action === "stop") this.ui.stop();
    }
    if (action === "stop") {
      if (["end", "final"].includes(m.event)) {
        a.t.clear();
        this.ui.live("");
      }
      return;
    }
    if (!text || !["end", "final"].includes(m.event)) return;
    this.ui.mark("stable");
    if (a.config.manual) {
      if (a.released) {
        if (a.config.provider === "Gemini")
          a.timer = setTimeout(() => this.commit(a), 260);
        else this.commit(a);
      }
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
