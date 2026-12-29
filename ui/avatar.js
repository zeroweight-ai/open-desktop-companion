import { AvatarFit } from "./avatar-fit.mjs";
import { readOac } from "@vtubify/format";
import { Avatar } from "@vtubify/runtime";
import { AvatarView } from "@vtubify/renderer-webgl";
import { reaction, HeadMotion } from "./reactions.mjs";
let cue, cueStart;
const canvas = document.querySelector("canvas"),
  bridge = window.zw;
const name = location.search.slice(1).split("&")[0];
let pose = {},
  visible = true,
  drag = false,
  x = -1,
  y = -1,
  hit = false,
  last = 0;
bridge.on((kind, value) => {
  if (kind === "micState") {
    const badge = document.getElementById("mic");
    badge.hidden = !value;
    badge.dataset.state = value?.state || "";
    badge.setAttribute("aria-label", value?.label || "");
  }
  if (kind === "pose") {
    if (value.cue?.id !== pose.cue?.id) {
      cue = value.cue;
      cueStart = performance.now();
    }
    pose = value;
  }
  if (kind === "visible") visible = value;
});
canvas.onpointermove = (e) => {
  x = e.clientX;
  y = e.clientY;
  if (drag) bridge.send("drag");
};
canvas.onpointerdown = (e) => {
  if (!hit || e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  drag = true;
  bridge.send("down");
};
canvas.onlostpointercapture = () => {
  if (drag) bridge.send("up");
  drag = false;
};
canvas.oncontextmenu = () => {
  if (hit) bridge.send("menu");
};
async function start() {
  const imported = await bridge.ask("avatarData", name);
  const avatar = new Avatar(
    readOac(
      imported ||
        new Uint8Array(
          await (
            await fetch(name === "mizune" ? "../mizune.oac" : "../yumi.oac")
          ).arrayBuffer(),
        ),
      { validate: false },
    ),
  );
  const view = new AvatarView(canvas, avatar, {
    background: null,
    maxTextureSize: 2048,
    pixelRatio: Math.min(1, 1.5 / devicePixelRatio),
  });
  await view.whenReady();
  const gl = canvas.getContext("webgl2"),
    pixel = new Uint8Array(4);
  let tilt = 0;
  const probe = new Set();
  let nodPhase = 0,
    singleDip = false;
  const idle = { ...avatar.behaviors.options };
  const height = view.frame()[3];
  const fit = new AvatarFit(view.frame());
  const initial = fit.measure(
    avatar.positions,
    [0, 0],
    innerWidth,
    innerHeight,
  );
  bridge.send("avatarSize", { name, ...initial.size });
  const head = new HeadMotion();
  // Keep the low-amplitude idle sway continuous through audio gaps.
  let lastMotion,
    weight = 0;
  const drift = (v) => Math.max(-0.1, Math.min(0.1, v * 0.012)) * height;
  function frame(now) {
    requestAnimationFrame(frame);
    if (
      !visible ||
      now - last <
        (cue || pose.motion || weight || pose.mouth || pose.listening ? 30 : 64)
    )
      return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    avatar.resetParameters();
    tilt += ((pose.thinking ? -8 : pose.listening ? 6 : 0) - tilt) * 0.2;
    avatar.setParameter("HeadRoll", tilt);
    avatar.setParameter("GazeY", pose.thinking ? 0.35 : 0);
    avatar.setParameter(
      "HeadPitch",
      pose.listening ? 3 * Math.sin(now / 330) : 0,
    );
    avatar.setParameter("MouthOpen", pose.mouth || 0);
    avatar.setParameter("MouthForm", pose.listening ? 0.3 : 0);
    // The model owns blinks and head movement during playback. Preserve engine
    // breathing, arm gestures and secondary physics as in the video renderer.
    if (pose.motion) lastMotion = pose.motion;
    weight = pose.motion
      ? Math.min(1, weight + dt * 10)
      : Math.max(0, weight - dt * 6);
    avatar.behaviors.options.autoBlink = weight ? false : idle.autoBlink;
    let pan = [0, 0];
    if (lastMotion && weight) {
      for (const [id, target] of Object.entries(lastMotion.params)) {
        const index = avatar.parameterIndex(id);
        if (index < 0 || !Number.isFinite(target)) continue;
        const base = avatar.inputs[index];
        // Stop mouth immediately at a gap or cancel, easing only the pose.
        const amount = id.startsWith("Mouth") ? Number(!!pose.motion) : weight;
        avatar.setParameter(id, base + (target - base) * amount);
      }
      pan = [
        -weight * drift(lastMotion.offset.x),
        weight * drift(lastMotion.offset.y),
      ];
    } else {
      lastMotion = null;
    }
    const elapsed = now - cueStart;
    const offsets = cue && reaction(cue, elapsed, cue.strength);
    if (cue && !offsets && elapsed >= 0) cue = null;
    const targets = {};
    for (const id of Object.keys(head.angles))
      targets[id] = avatar.inputs[avatar.parameterIndex(id)] ?? 0;
    const previousYaw = head.angles.HeadYaw;
    head.step(dt, targets, pan, elapsed, offsets?.HeadYaw);
    for (const [id, angle] of Object.entries(head.angles))
      avatar.setParameter(id, angle);
    const pitchBeforeCue = avatar.inputs[avatar.parameterIndex("HeadPitch")];
    if (offsets) {
      for (const [id, delta] of Object.entries(offsets)) {
        if (id === "HeadYaw") continue;
        const index = avatar.parameterIndex(id);
        if (index >= 0) avatar.setParameter(id, avatar.inputs[index] + delta);
      }
    }
    const steps = Math.max(1, Math.ceil(dt * 60));
    // Distribute the turn across physics steps so hair and accessories
    // don't receive a full frame of displacement in one substep.
    for (let i = 1; i <= steps; i++) {
      avatar.setParameter(
        "HeadYaw",
        previousYaw + ((head.angles.HeadYaw - previousYaw) * i) / steps,
      );
      avatar.update(dt / steps);
    }
    const framing = fit.measure(
      avatar.positions,
      head.pan,
      innerWidth,
      innerHeight,
    );

    view.options.pan = framing.pan;
    view.options.zoom = framing.zoom;
    view.render();
    if (canvas.dataset.ready && cue?.action === "nod") {
      const dip = pitchBeforeCue - avatar.getParameter("HeadPitch");
      if (dip > 16) singleDip = true;
      if (singleDip && dip < 4) {
        singleDip = false;
        bridge.send("singleNod");
      }
    }
    if (canvas.dataset.ready && cue?.action === "double_nod" && nodPhase < 4) {
      const dip = pitchBeforeCue - avatar.getParameter("HeadPitch");
      if (nodPhase % 2 ? dip < 4 : dip > 10) nodPhase++;
      if (nodPhase === 4) bridge.send("doubleNod");
    }
    if (canvas.dataset.ready && pose.motion && probe.size < 5) {
      probe.add(avatar.getParameter("HeadYaw"));
      if (probe.size === 5) bridge.send("animated", probe.size);
    }
    if (location.search.includes("&test") && !canvas.dataset.ready) {
      const pixels = new Uint8Array(canvas.width * canvas.height * 4);
      gl.readPixels(
        0,
        0,
        canvas.width,
        canvas.height,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        pixels,
      );
      let count = 0;
      for (let i = 3; i < pixels.length; i += 4) {
        if (pixels[i] <= 20) continue;
        const point = (i - 3) / 4,
          col = point % canvas.width;
        if (
          col < 2 ||
          col >= canvas.width - 2 ||
          point < 2 * canvas.width ||
          point >= (canvas.height - 2) * canvas.width
        ) {
          bridge.send("clipped", name);
          return;
        }
        count++;
      }
      canvas.dataset.ready = String(count);
      bridge.send("rendered", [
        name,
        count,
        pixels.length / 4,
        [Math.round(innerWidth / 2), Math.round(innerHeight / 2)],
      ]);
    }
    if (!drag) {
      pixel[3] = 0;
      if (x >= 0 && y >= 0 && x < innerWidth && y < innerHeight)
        gl.readPixels(
          Math.floor((x * canvas.width) / innerWidth),
          canvas.height - 1 - Math.floor((y * canvas.height) / innerHeight),
          1,
          1,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          pixel,
        );
      if (canvas.dataset.ready) canvas.dataset.hit = String(pixel[3] > 20);
      if (hit !== pixel[3] > 20) {
        hit = !hit;
        bridge.send("hit", hit);
      }
    }
  }
  requestAnimationFrame(frame);
}
start().catch(() => bridge.send("broken"));
