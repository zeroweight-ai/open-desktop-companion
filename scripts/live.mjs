// Opt in explicitly. No real microphone, user text, photo or disk recording.
import create from "../desktop/speech.cjs";
import assert from "node:assert/strict";
const provider = process.argv[2];
const lane = process.argv[3];
assert.ok(
  process.argv.includes("--allow-billing"),
  "Pass --allow-billing for a paid provider test",
);
assert.ok(
  (lane === "mic"
    ? ["Deepgram", "Gemini", "ElevenLabs"]
    : ["Deepgram", "Cartesia", "ElevenLabs", "Gemini"]
  ).includes(provider) && ["mic", "out"].includes(lane),
);
const key = process.env.ZW_TEST_KEY;
assert.ok(key, "Set ZW_TEST_KEY for the selected provider only");
const id = crypto.randomUUID();
let samples = 0;
await new Promise((resolve, reject) => {
  const finish = (ok) => {
    clearTimeout(deadline);
    radio({ kind: "reset" });
    if (ok) resolve();
    else reject(Error("Provider test failed. Check key, model and voice."));
  };
  const radio = create(
    async () => key,
    (_, m) => {
      if (m.event === "error") finish(false);
      if (m.event === "pcm") samples += m.data.length / 2;
      if (m.event === "done") finish(samples > 0);
      if (m.event !== "ready") return;
      if (lane === "mic") {
        radio({ kind: "write", lane, id, data: new Uint8Array(2560) });
        setTimeout(() => finish(true), 1500);
      } else
        radio({ kind: "finish", lane, id, data: "Hello from ZeroWeight." });
    },
  );
  const deadline = setTimeout(() => finish(false), 20000);
  radio({
    kind: "open",
    lane,
    id,
    provider,
    voice: process.env.ZW_TEST_VOICE,
    manual: true,
  });
});
console.log(
  provider,
  lane,
  lane === "mic"
    ? "Socket accepted silence"
    : "Received PCM samples " + samples,
);
