const WS = require("ws");
const { codeFor } = require("./languages.cjs");
const dg = "wss://api.deepgram.com/";
const eleven = "wss://api.elevenlabs.io/v1/";
function config({ lane, provider: p, manual, voice, language }, secret) {
  // Without a code every service detects the language by itself.
  const code = codeFor(p, language);
  const headers =
    p === "Deepgram"
      ? { Authorization: "Token " + secret }
      : p === "ElevenLabs"
        ? { "xi-api-key": secret }
        : p === "Cartesia"
          ? { "X-API-Key": secret, "Cartesia-Version": "2026-08-14" }
          : { "x-goog-api-key": secret };
  const url =
    lane === "mic"
      ? {
          Deepgram:
            dg +
            // The unversioned multilingual name still serves ten languages.
            "v2/listen?model=" +
            (code === "en"
              ? "flux-general-en"
              : "flux-general-multi-v1.5" +
                (code ? "&language_hint=" + code : "")) +
            "&encoding=linear16&sample_rate=16000&eager_eot_threshold=0.6&eot_threshold=0.8",
          ElevenLabs:
            eleven +
            "speech-to-text/realtime?model_id=scribe_v2_realtime&audio_format=pcm_16000" +
            (code ? "&language_code=" + code : "") +
            "&commit_strategy=" +
            (manual ? "manual" : "vad"),
          Gemini:
            "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent",
        }[p]
      : {
          Cartesia:
            "wss://api.cartesia.ai/tts/websocket?cartesia_version=2026-08-14",
          Deepgram:
            dg +
            "v1/speak?model=" +
            encodeURIComponent(voice || "aura-2-thalia-en") +
            "&encoding=linear16&sample_rate=24000",
          ElevenLabs:
            eleven +
            "text-to-speech/" +
            encodeURIComponent(voice) +
            "/multi-stream-input?model_id=eleven_flash_v2_5&output_format=pcm_24000&sync_alignment=true",
        }[p];
  if (
    !url ||
    !secret ||
    (lane === "out" && p !== "Deepgram" && !/^[\w-]{8,80}$/.test(voice || ""))
  )
    throw Error();
  return { url, headers };
}
function transcript(p, m) {
  if (p === "Deepgram") {
    const kind = {
      StartOfTurn: "start",
      Update: "partial",
      EagerEndOfTurn: "likely",
      TurnResumed: "resume",
      EndOfTurn: "end",
    }[m.event];
    if (kind) return [kind, m.transcript || "", m.turn_index];
  } else if (p === "ElevenLabs") {
    if (m.message_type === "partial_transcript") return ["partial", m.text];
    if (m.message_type === "committed_transcript") return ["final", m.text];
  } else {
    const c = m.serverContent;
    if (c?.inputTranscription) return ["final", c.inputTranscription.text];
    if (c?.interimInputTranscription)
      return ["partial", c.interimInputTranscription.text];
  }
}
function create(key, emit, Socket = WS) {
  const active = {},
    flush = [];
  function close(lane, cancel = true) {
    const a = active[lane];
    if (!a) return;
    delete active[lane];
    clearTimeout(a.timer);
    if (a.ws?.readyState === 1 && cancel && lane === "out") {
      a.json(
        a.provider === "Cartesia"
          ? { context_id: a.context, cancel: true }
          : a.provider === "Deepgram"
            ? { type: "Clear" }
            : { context_id: a.context, close_context: true },
      );
    }
    a.ws?.close();
    a.controller?.abort();
  }
  return async function route(v) {
    const { kind, lane, id } = v;
    if (kind === "reset") {
      close("mic");
      close("out");
      return;
    }
    if (!["mic", "out"].includes(lane)) return;
    if (kind !== "open") {
      const a = active[lane];
      if (!a || a.id !== id) return;
      if (kind === "close") return close(lane);
      if (a.ready) a.write(v);
      else if (a.queue.length < 160) a.queue.push(v);
      else a.fail();
      return;
    }
    close(lane);
    const p = v.provider,
      context = crypto.randomUUID();
    const a = (active[lane] = { id, lane, provider: p, queue: [], context });
    let seq = 0;
    const current = () => active[lane] === a;
    let offset = 0;
    const send = (event, data, index, rate) => {
      if (!current()) return;
      const pending = emit("radio", {
        rate,
        v: 1,
        lane,
        id,
        event,
        data,
        index,
        seq: ++seq,
        time: performance.now(),
        offset,
      });
      if (event === "pcm") {
        offset += data.length / 2;
        if (pending?.then && a.ws) {
          a.ws.pause();
          pending.then(() => {
            if (current()) a.ws.resume();
          });
        }
      }
      return pending;
    };
    a.fail = () => {
      if (current()) {
        send(
          "error",
          "Couldn’t reach " + p + ". Check your internet and " + p + " key.",
        );
        close(lane);
      }
    };
    function timeout(ms) {
      clearTimeout(a.timer);
      a.timer = setTimeout(a.fail, ms);
    }
    timeout(12000);
    try {
      const secret =
        v.preview && lane === "out" && v.method !== "account" && v.testKey
          ? v.testKey
          : await key(p, v.method);
      if (!current()) return;
      if (!secret) throw Error();
      if (p === "OpenRouter" || (p === "Gemini" && lane === "out")) {
        a.write =
          p === "Gemini"
            ? require("./gemini-tts.cjs")(
                a,
                secret,
                v.voice,
                send,
                timeout,
                () => close(lane, false),
              )
            : require("./router-audio.cjs")(a, secret, send, timeout);
        a.ready = true;
        timeout(65000);
        send("ready");
        for (const msg of a.queue.splice(0)) a.write(msg);
        return;
      }
      const { url, headers } = config(v, secret);
      if (!current()) return;
      const ws = (a.ws = new Socket(url, {
        headers,
        maxPayload: 4000000,
        handshakeTimeout: 10000,
      }));
      const json = (a.json = (obj) => ws.send(JSON.stringify(obj)));
      const ready = () => {
        a.ready = true;
        timeout(45000);
        send("ready");
        for (const item of a.queue.splice(0)) a.write(item);
      };
      ws.on("error", a.fail);
      ws.on("close", a.fail);
      ws.on("open", () => {
        if (!current()) return;
        if (p === "Gemini")
          return json({
            setup: {
              model: "models/gemini-transcribe-live-1",
              generationConfig: { responseModalities: ["TEXT"] },
              inputAudioTranscription: {
                languageCodes: [codeFor(p, v.language)].filter(Boolean),
              },
            },
          });
        if (p === "ElevenLabs" && lane === "out")
          json({ context_id: context, text: " " });
        ready();
      });
      a.write = ({ kind, data }) => {
        if (!current()) return;
        if (
          ws.bufferedAmount > (lane === "mic" ? 640000 : 256000) ||
          ws.readyState !== 1
        )
          return a.fail();
        if (lane === "mic") {
          const end = kind === "finish";
          const bytes = end ? Buffer.alloc(3200) : Buffer.from(data);
          if (p === "Deepgram") {
            if (end) {
              for (let i = 0; i < 15; i++) ws.send(Buffer.alloc(2560));
            } else ws.send(bytes);
          } else if (p === "Gemini")
            json({
              realtimeInput: end
                ? { audioStreamEnd: true }
                : {
                    audio: {
                      data: bytes.toString("base64"),
                      mimeType: "audio/pcm;rate=16000",
                    },
                  },
            });
          else
            json({
              message_type: "input_audio_chunk",
              audio_base_64: bytes.toString("base64"),
              sample_rate: 16000,
              commit: end,
            });
          return;
        }
        timeout(20000);
        const final = kind === "finish",
          text = data || " ";
        if (p === "Cartesia")
          json({
            model_id: "sonic-3",
            context_id: context,
            voice: { mode: "id", id: v.voice },
            language: "en",
            transcript: text,
            continue: !final,
            add_timestamps: true,
            output_format: {
              container: "raw",
              encoding: "pcm_s16le",
              sample_rate: 24000,
            },
          });
        if (p === "ElevenLabs")
          json({ context_id: context, text, flush: final });
        if (p === "Deepgram") {
          if (data) json({ type: "Speak", text });
          while (flush.length && performance.now() - flush[0] > 60000)
            flush.shift();
          a.finished = final;
          // Deepgram stays silent until told to flush, at most 20 times a
          // minute. Voice sentences as they arrive, but keep some flushes for
          // the replies after this one.
          if (final || flush.length < 12) {
            if (flush.length >= 20) return a.fail();
            a.flushes = (a.flushes || 0) + 1;
            flush.push(performance.now());
            json({ type: "Flush" });
          }
        }
      };
      ws.on("message", (bytes, binary) => {
        if (!current()) return;
        timeout(lane === "mic" ? 45000 : 20000);
        try {
          if (binary && lane === "out" && p === "Deepgram")
            return send("pcm", new Uint8Array(bytes));
          const m = JSON.parse(bytes.toString());
          if (m.error || /error/i.test(m.type || m.message_type))
            return a.fail();
          if (m.setupComplete) return ready();
          if (lane === "mic") {
            const event = transcript(p, m);
            if (event) send(...event);
            return;
          }
          if ((m.context_id || m.contextId || context) !== context) return;
          const audio = m.audio || (m.type === "chunk" && m.data);
          // ElevenLabs counts from this chunk, Cartesia from the first one.
          const base = p === "ElevenLabs" ? offset / 24000 : 0;
          if (audio) send("pcm", new Uint8Array(Buffer.from(audio, "base64")));
          if (m.word_timestamps || m.alignment)
            send("alignment", { ...(m.word_timestamps || m.alignment), base });
          if (m.type === "Flushed" && (--a.flushes > 0 || !a.finished)) return;
          if (m.done || m.type === "Flushed" || m.is_final || m.isFinal) {
            if (p === "ElevenLabs")
              json({ context_id: context, close_context: true });
            send("done");
            close(lane, false);
          }
        } catch {
          a.fail();
        }
      });
    } catch {
      a.fail();
    }
  };
}
module.exports = Object.assign(create, { config, transcript });
