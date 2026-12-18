// OpenRouter accepts complete recordings. Keep audio in memory until release.
function wav(bytes) {
  const h = Buffer.alloc(44);
  h.write("RIFF");
  h.writeUInt32LE(bytes.length + 36, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(16000, 24);
  h.writeUInt32LE(32000, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(bytes.length, 40);
  return Buffer.concat([h, bytes]).toString("base64");
}
module.exports = function routerAudio(a, secret, send, timeout) {
  const mic = a.lane === "mic";
  const chunks = [];
  let length = 0,
    finished = false;
  a.controller = new AbortController();
  return async ({ kind, data }) => {
    if (finished || a.controller.signal.aborted) return;
    try {
      if (data) {
        length += data.length;
        if (length > (mic ? 32000 * 60 : 8000)) throw Error();
        chunks.push(mic ? Buffer.from(data) : data);
      }
      if (kind !== "finish") return;
      finished = true;
      timeout(30000);
      const body = mic
        ? {
            model: "openai/whisper-1",
            input_audio: { format: "wav", data: wav(Buffer.concat(chunks)) },
            language: "en",
          }
        : {
            model: "mistralai/voxtral-mini-tts-2603",
            input: chunks.join(""),
            voice: "en_paul_neutral",
            response_format: "mp3",
          };
      chunks.length = 0;
      const res = await fetch(
        "https://openrouter.ai/api/v1/audio/" +
          (mic ? "transcriptions" : "speech"),
        {
          method: "POST",
          headers: {
            Authorization: "Bearer " + secret,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
          signal: a.controller.signal,
          redirect: "error",
        },
      );
      if (!res.ok) throw Error();
      if (mic) {
        const { text } = await res.json();
        if (!text?.trim()) throw Error();
        send("final", text);
      } else {
        const { MPEGDecoder } = await import("mpg123-decoder");
        const decoder = new MPEGDecoder();
        await decoder.ready;
        let samples = 0;
        try {
          for await (const chunk of res.body) {
            timeout(30000);
            for (let pos = 0; pos < chunk.length; pos += 8192) {
              if (a.controller.signal.aborted) return;
              const { channelData, samplesDecoded, sampleRate } =
                decoder.decode(chunk.subarray(pos, pos + 8192));
              if (!samplesDecoded) continue;
              const bytes = Buffer.alloc(samplesDecoded * 2);
              const [left, right = left] = channelData;
              for (let i = 0; i < samplesDecoded; i++) {
                const value = Math.round((left[i] + right[i]) * 16384);
                bytes.writeInt16LE(
                  Math.max(-32768, Math.min(32767, value)),
                  i * 2,
                );
              }
              samples += samplesDecoded;
              await send("pcm", bytes, undefined, sampleRate);
            }
          }
          if (!samples) throw Error();
          send("done");
        } finally {
          decoder.free();
        }
      }
      clearTimeout(a.timer);
    } catch {
      a.fail();
    }
  };
};
