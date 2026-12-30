import { AvatarFit } from "./avatar-fit.mjs";
import { readOac } from "@vtubify/format";
import { Avatar } from "@vtubify/runtime";
import { AvatarView } from "@vtubify/renderer-webgl";
import { paint } from "./colors.mjs";
import { Performer, moveBody } from "./performer.mjs";
let cue;
const performer = new Performer({
  calm: matchMedia("(prefers-reduced-motion: reduce)").matches,
});
const canvas = document.querySelector("canvas"),
  bridge = window.zw,
  plate = document.getElementById("plate");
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
      if (cue) performer.react(cue);
    }
    performer.hold(value.upset);
    pose = value;
  }
  if (kind === "plate") {
    document.body.classList.toggle("lifted", !!value);
    if (value) {
      paint(plate, name);
      plate.firstElementChild.textContent = value;
    }
  }
  if (kind === "idle") performer.setIdle(value);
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
  performer.setIdle(await bridge.ask("idle", name));
  const imported = await bridge.ask("avatarData", name);
  const avatar = new Avatar(
    readOac(
      imported ||
        new Uint8Array(
          await (await fetch("../" + name + ".oac")).arrayBuffer(),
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
  const probe = new Set();
  let nodPhase = 0,
    singleDip = false;
  // The performer owns blinks and idling. The engine still adds breathing, arm
  // movement, ears and hair physics.
  avatar.behaviors.options.autoBlink = false;
  avatar.behaviors.options.idleSway = false;
  const fit = new AvatarFit(view.frame());
  const initial = fit.measure(
    avatar.positions,
    innerWidth,
    canvas.clientHeight,
  );
  bridge.send("avatarSize", { name, ...initial.size });
  let lastYaw = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    // Lips need every frame. Everything else looks smooth at half the rate.
    if (!visible || now - last < (pose.lips ? 14 : 30)) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const { params, root, basePitch } = performer.step(dt, pose);
    avatar.resetParameters();
    for (const [id, value] of Object.entries(params))
      avatar.setParameter(id, value);
    const yaw = params.HeadYaw;
    const steps = Math.max(1, Math.ceil(dt * 60));
    // Distribute the turn across physics steps so hair and accessories
    // don't receive a full frame of displacement in one substep.
    for (let i = 1; i <= steps; i++) {
      avatar.setParameter("HeadYaw", yaw + (lastYaw - yaw) * (1 - i / steps));
      avatar.update(dt / steps);
    }
    lastYaw = yaw;
    moveBody(avatar.positions, root, fit.body);
    const framing = fit.measure(
      avatar.positions,
      innerWidth,
      canvas.clientHeight,
    );

    view.options.pan = framing.pan;
    view.options.zoom = framing.zoom;
    view.render();
    if (canvas.dataset.ready && cue?.action === "nod") {
      const dip = basePitch - avatar.getParameter("HeadPitch");
      if (dip > 16) singleDip = true;
      if (singleDip && dip < 4) {
        singleDip = false;
        bridge.send("singleNod");
      }
    }
    if (canvas.dataset.ready && cue?.action === "double_nod" && nodPhase < 4) {
      const dip = basePitch - avatar.getParameter("HeadPitch");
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
        [Math.round(innerWidth / 2), Math.round(canvas.clientHeight / 2)],
      ]);
    }
    if (!drag) {
      pixel[3] = 0;
      if (x >= 0 && y >= 0 && x < innerWidth && y < canvas.clientHeight)
        gl.readPixels(
          Math.floor((x * canvas.width) / innerWidth),
          canvas.height -
            1 -
            Math.floor((y * canvas.height) / canvas.clientHeight),
          1,
          1,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          pixel,
        );
      // The plate can be dragged too.
      if (document.body.classList.contains("lifted")) {
        const box = plate.getBoundingClientRect();
        if (y >= box.top)
          pixel[3] =
            x >= box.left && x <= box.right && y <= box.bottom ? 255 : 0;
      }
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
