import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Transcript } from "../ui/core.mjs";
globalThis.window = { zw: {} };
const { AudioSession } = await import("../ui/audio.mjs");

test("worklet suppresses delayed avatar speech while detecting simultaneous near-end speech", async () => {
  let Mic;
  const frames = [];
  globalThis.AudioWorkletProcessor = class {
    port = { postMessage: (data) => frames.push(structuredClone(data)) };
  };
  globalThis.registerProcessor = (_, c) => (Mic = c);
  await import("../ui/mic.js");
  const module = await WebAssembly.compile(
    fs.readFileSync(
      "node_modules/@ai-ecoverse/wasm-webrtc-audio-processing/dist/webrtc-audio-processing.wasm",
    ),
  );
  const node = new Mic({ processorOptions: { module } });
  const wav = fs.readFileSync(
    (process.env.ZW_ANIMATION_DIR ||
      "../Marketing/Youtube/VTubify/tools/vtube_animation") +
      "/assets/audio/tts2.wav",
  );
  const header = wav.indexOf("data") + 8;
  const speech = (i) =>
    i < 0
      ? 0
      : wav.readFloatLE(
          header + 4 * Math.floor(((i % 144000) * 44100) / 48000),
        );
  let inputPower = 0;
  for (let i = 0; i < 48000 * 9; i += 128) {
    const ref = Float32Array.from({ length: 128 }, (_, j) =>
      speech(i + j - 48000),
    );
    const mic = Float32Array.from({ length: 128 }, (_, j) => {
      const pos = i + j;
      const echo =
        0.45 * speech(pos - 48000 - 3840) + 0.12 * speech(pos - 48000 - 4608);
      if (pos >= 144000 && pos < 288000) inputPower += echo ** 2;
      return echo + (pos >= 288000 ? speech(pos + 25200) : 0);
    });
    node.process([[mic], [ref]]);
  }
  const detected = ({ voice, frame }) =>
    voice && frame.reduce((s, x) => s + x * x, 0) > 160 * 65 ** 2;
  const echo = frames.slice(300, 600);
  const residual = echo.reduce(
    (sum, { frame }) => sum + frame.reduce((s, x) => s + (x / 32768) ** 2, 0),
    0,
  );
  assert.equal(frames.length, 900);
  assert.equal(frames.slice(0, 100).filter(detected).length, 0);
  assert.ok(residual < inputPower / 300);
  const audio = new AudioSession({ mark() {}, live() {}, listening() {} });
  window.zw.send = () => {};
  const a = (audio.mic = {
    id: null,
    lane: "mic",
    config: { manual: false },
    frames: [],
    level: 0,
    t: new Transcript(),
  });
  for (const f of frames.slice(0, 600)) audio.capture(a, f);
  assert.equal(a.id, null);
  for (const f of frames.slice(600)) audio.capture(a, f);
  assert.ok(a.id);
  audio.closeMic();
  assert.ok(frames.slice(600).filter(detected).length > 50);
  node.port.onmessage();
});
