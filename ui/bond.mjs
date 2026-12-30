import bonds from "../desktop/bonds.cjs";
import { confirmAction } from "./confirm.mjs";
const $ = (id) => document.getElementById(id);

// Each character's own color, taken from their hair or outfit.
const colors = {
  yumi: "#ffb3cb",
  mizune: "#a9d3fb",
  zera: "#ffb066",
  yukina: "#b9e2ee",
  ryo: "#7cc0ea",
  zyrelle: "#86d3ae",
  miyura: "#cfbdf2",
};
const shape =
  "M12 20.5C7 16.9 2.5 13 2.5 8.4 2.5 5.4 4.8 3.2 7.5 3.2c1.9 0 3.5 1 4.5 2.7 1-1.7 2.6-2.7 4.5-2.7 2.7 0 5 2.2 5 5.2 0 4.6-4.5 8.5-9.5 12.1z";
// Five hearts, one per level. Each fills from the bottom while its level lasts.
function drawHearts(box, score) {
  if (!box.childElementCount)
    box.innerHTML =
      `<svg viewBox="0 0 24 24"><path d="${shape}" /><path class="fill" d="${shape}" /><path class="line" d="${shape}" /></svg>`.repeat(
        5,
      );
  [...box.children].forEach((heart, i) => {
    const part = Math.max(0, Math.min(1, score / 20 - i));
    heart.style.setProperty("--empty", (1 - part) * 100 + "%");
    heart.classList.toggle("now", part > 0 && (part < 1 || i === 4));
  });
}

// The hearts beside a character's name, and the card listing what they remember.
export function bondView({ name, image, send }) {
  let id, shown;
  const row = document.createElement("template");
  row.innerHTML = `<li><span><strong></strong><span></span></span>
    <button type="button" class="icon"><svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M6 6l12 12M18 6 6 18" /></svg></button></li>`;
  $("bondReset").onclick = async () => {
    const target = id;
    $("bondCard").hidePopover();
    if (
      await confirmAction(
        "Start over with " + name() + "?",
        name() +
          " will forget everything about you, and your hearts return to zero. Your chats stay.",
        "Start over",
      )
    )
      send("forget", { id: target, all: true });
  };
  return {
    show(character, bond = bonds.create()) {
      if (id !== character) $("bondCard").hidePopover();
      id = character;
      const { score, memories } = bond,
        level = bonds.levelOf(score),
        next = bonds.levels[level + 1];
      for (const box of document.querySelectorAll(".hearts"))
        drawHearts(box, score);
      // Pop the growing heart when the score rises in front of the user.
      const rose = shown?.character === character && score > shown.score;
      shown = { character, score };
      if (rose) {
        $("bond").classList.remove("rose");
        void $("bond").offsetWidth;
        $("bond").classList.add("rose");
      }
      $("bondCard").style.setProperty("--tint", colors[character] || "#f5b82a");
      $("bondPortrait").src = image(character);
      $("bondScore").textContent = score;
      const label = `${bonds.levels[level].name}, ${score} of 100. See what ${name()} remembers`;
      $("bond").title = label;
      $("bond").setAttribute("aria-label", label);
      $("bondLevel").textContent = bonds.levels[level].name;
      $("bondNext").textContent = next
        ? `${next.at - score} more to ${next.name}`
        : "As close as it gets";
      $("bondTitle").textContent = "What " + name() + " remembers";
      $("bondEmpty").textContent = memories.length
        ? ""
        : "Nothing yet. Tell " + name() + " your name to get started.";
      $("bondReset").hidden = !score && !memories.length;
      $("bondList").replaceChildren(
        ...memories.map(({ about, text }) => {
          const item = row.content.firstElementChild.cloneNode(true),
            forget = item.querySelector("button");
          item.querySelector("strong").textContent = about;
          item.querySelector("span > span").textContent = text;
          forget.title = "Forget " + about;
          forget.setAttribute("aria-label", forget.title);
          forget.onclick = () => {
            send("forget", { id: character, about });
            $("bondLevel").focus();
          };
          return item;
        }),
      );
    },
  };
}
