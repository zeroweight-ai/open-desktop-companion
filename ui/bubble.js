// A message from a character who wrote first, beside the companion.
import { paint } from "./colors.mjs";
const bridge = window.zw,
  bubble = document.getElementById("bubble");
let timer;
const leave = () => bridge.send("bubbleClose");
// Long messages stay longer. Pointing at the bubble keeps it.
function wait() {
  clearTimeout(timer);
  const length = document.getElementById("text").textContent.length;
  timer = setTimeout(leave, 14000 + length * 60);
}
bridge.on((kind, v) => {
  if (kind === "side") {
    document.body.classList.toggle("flip", v.flip);
    document.body.classList.toggle("tail", v.tail);
  }
  if (kind !== "message") return;
  const portrait = bubble.querySelector("img");
  paint(portrait, v.character).src = v.portrait;
  bubble.querySelector("strong").textContent = v.name;
  document.getElementById("text").textContent = v.text;
  wait();
  document.fonts.ready.then(() =>
    bridge.send("bubbleSize", bubble.offsetHeight),
  );
});
document.getElementById("open").onclick = () => bridge.send("bubbleOpen");
document.getElementById("close").onclick = leave;
bubble.onpointerenter = () => clearTimeout(timer);
bubble.onpointerleave = wait;
bridge.send("bubbleReady");
