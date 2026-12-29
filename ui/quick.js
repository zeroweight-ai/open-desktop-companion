const field = document.getElementById("input");
function sendMessage() {
  const text = field.value.trim();
  if (text) {
    window.zw.send("quickMessage", text);
    field.value = "";
  }
  field.focus();
}
document.getElementById("send").onclick = sendMessage;
field.onkeydown = (event) => {
  if (event.isComposing || event.keyCode === 229) return;
  if (event.key === "Escape") window.zw.send("dismiss");
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendMessage();
  }
};
window.onfocus = () => field.focus();
window.zw.on((kind, value) => {
  if (kind === "draft") field.value = value;
});
field.oninput = () => window.zw.send("draft", field.value);

// CSS sizes the field to its contents, including soft wraps and restored drafts.
new ResizeObserver(([entry]) => {
  window.zw.send("quickHeight", Math.ceil(entry.borderBoxSize[0].blockSize));
}).observe(document.getElementById("composer"));
