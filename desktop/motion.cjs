const { spawn } = require("node:child_process");
const path = require("node:path");
const { createInterface } = require("node:readline");
const { DEFAULT_RETARGET, retargetClip } = require("../dist/retarget.cjs");

function pose([x, y, z, w, tx, ty, tz]) {
  return { rotation: { x, y, z, w }, translation: { x: tx, y: ty, z: tz } };
}

// The reference retargeter operates on a clip. Replay a bounded prefix for its
// two-second brow baseline and blink filters. Never feed previews into history.
function retarget(history, meta, packet) {
  const rows = packet.frames.map((row) => ({
    blendshapes: Object.fromEntries(
      meta.names.map((name, i) => [name, row[i]]),
    ),
    pose: pose(row.slice(52)),
  }));
  const clip = history.concat(rows);
  const frames = retargetClip(
    clip,
    25,
    pose(meta.neutral),
    DEFAULT_RETARGET,
  ).slice(history.length);
  history.push(...rows.slice(0, packet.count));
  if (history.length > 75) history.splice(0, history.length - 75);
  return frames;
}

const styles = ["neutral", "happy", "sad", "angry"];

class MotionWorker {
  constructor(send, root = path.join(__dirname, "../dist")) {
    this.send = send;
    this.root = root;
  }
  warm() {
    if (this.child) return;
    const child = (this.child = spawn(
      path.join(
        this.root,
        process.platform === "win32"
          ? "python/python.exe"
          : "python/bin/python3",
      ),
      ["-IB", path.join(this.root, "motion_worker.py")],
      {
        cwd: this.root,
        windowsHide: true,
        stdio: ["pipe", "pipe", "ignore"],
        env: {
          SystemRoot: process.env.SystemRoot,
          ORT_DISABLE_TELEMETRY: "1",
          OPENBLAS_NUM_THREADS: "1",
          OMP_NUM_THREADS: "1",
          VECLIB_MAXIMUM_THREADS: "1",
        },
      },
    ));
    const fail = () => {
      if (child !== this.child) return;
      this.failedId = this.active;
      this.quit();
      this.send({ kind: "error" });
    };
    child.on("error", fail);
    child.on("exit", fail);
    child.stdin.on("error", fail);
    createInterface({ input: child.stdout }).on("line", (line) => {
      if (child !== this.child) return;
      try {
        const packet = JSON.parse(line);
        if (packet.kind === "ready") {
          this.meta = packet;
          this.send({ kind: "ready", providers: packet.providers });
        } else if (packet.kind === "error") fail();
        else if (packet.id === this.active) {
          const frames = retarget(this.history, this.meta, packet);
          this.send({ ...packet, frames });
        }
      } catch {
        fail();
      }
    });
  }
  push({ id, pcm, rate, preview, end, stop, style = "neutral" }) {
    if (stop) {
      if (id === this.active) this.cancel();
      return;
    }
    if (
      !id ||
      !(pcm instanceof Float32Array) ||
      !Number.isInteger(rate) ||
      rate < 8000 ||
      rate > 192000 ||
      pcm.length > rate ||
      !styles.includes(style)
    )
      return;
    if (id === this.failedId) return;
    this.warm();
    if (this.active !== id) {
      this.active = id;
      this.history = [];
      this.skipped = false;
    }
    if (this.skipped) return;
    if (this.child.stdin.writableLength > 2_000_000) {
      this.skipped = true;
      return;
    }
    const data = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    this.child.stdin.write(
      JSON.stringify({
        id,
        pcm: data.toString("base64"),
        rate,
        preview,
        end,
        style,
      }) + "\n",
    );
  }
  cancel() {
    if (this.active && this.child)
      this.child.stdin.write(
        JSON.stringify({ id: this.active, stop: true }) + "\n",
      );
    this.active = null;
    this.history = [];
  }
  quit() {
    const child = this.child;
    this.child = null;
    this.active = null;
    this.meta = null;
    this.history = [];
    child?.kill();
  }
}
module.exports = { MotionWorker };
