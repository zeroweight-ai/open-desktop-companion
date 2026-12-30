// Each character's own color, taken from their hair or outfit. It tints
// their chat, its sidebar and portraits, while the rest of the app stays cream. Characters people add get the brand yellow.
const colors = {
  yumi: "#ffb3cb",
  mizune: "#a9d3fb",
  kinako: "#ffd166",
  yukina: "#b9e2ee",
  ryo: "#7cc0ea",
  zyrelle: "#86d3ae",
  miyura: "#cfbdf2",
};
export function paint(element, character) {
  const color = Object.hasOwn(colors, character)
    ? colors[character]
    : "#f5b82a";
  element.style.setProperty("--tint", color);
  return element;
}
