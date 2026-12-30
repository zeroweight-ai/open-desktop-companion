import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { MotionWorker } from "../desktop/motion.cjs";

test(
  "VTubify test speech drives both CPU models and emits live OAC parameters",
  { timeout: 45000 },
  async (t) => {
    const wav = fs.readFileSync(
      (process.env.ZW_ANIMATION_DIR ||
        "../Marketing/Youtube/VTubify/tools/vtube_animation") +
        "/assets/audio/tts2.wav",
    );
    const header = wav.indexOf("data") + 8;
    const rate = wav.readUInt32LE(24);
    assert.equal(rate, 44100);
    const data = Float32Array.from({ length: rate * 3 }, (_, i) =>
      wav.readFloatLE(header + i * 4),
    );
    const packets = [];
    await new Promise((resolve, reject) => {
      const w = new MotionWorker((msg) => {
        if (msg.kind === "error") return reject(Error("ONNX worker failed"));
        if (msg.kind === "ready") {
          try {
            assert.deepEqual(msg.providers, [
              ["CPUExecutionProvider"],
              ["CPUExecutionProvider"],
            ]);
          } catch (e) {
            reject(e);
            return;
          }
          const block = rate * 0.2;
          for (let pos = 0; pos < data.length; pos += block) {
            w.push({
              id: "clip",
              rate,
              pcm: data.slice(pos, pos + block),
              preview: true,
              end: pos + block >= data.length,
              style: pos < data.length / 2 ? "neutral" : "happy",
            });
          }
        } else {
          packets.push(msg);
          if (packets.length === 15) resolve();
        }
      });
      t.after(() => w.quit());
      w.warm();
    });
    assert.equal(packets[0].count, 0);
    assert.equal(packets[0].frames.length, 5);
    const final = packets.flatMap((p) => p.frames.slice(0, p.count));
    assert.equal(final.length, 75);
    for (const name of [
      "HeadYaw",
      "BodyPitch",
      "MouthOpen",
      "MouthForm",
      "BrowYL",
      "GazeX",
    ]) {
      const values = final.map((f) => f.params[name]);
      assert.ok(values.every(Number.isFinite), name);
      assert.ok(Math.max(...values) - Math.min(...values) > 0.001, name);
    }
  },
);
