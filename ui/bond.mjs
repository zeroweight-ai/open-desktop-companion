import bonds from "../desktop/bonds.cjs";
import { paint } from "./colors.mjs";
import { confirmAction } from "./confirm.mjs";
const $ = (id) => document.getElementById(id);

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

const day = new Intl.DateTimeFormat("en", { month: "long", day: "numeric" });
// The hearts beside a character's name, their card, and the dialog for managing
// what they remember.
export function bondView({ name, image, send }) {
  let id,
    plans = [],
    shown,
    memories = [];
  const dialog = $("memories"),
    search = $("memorySearch"),
    list = $("memoryList");
  const row = document.createElement("template");
  row.innerHTML = `<li><span><strong></strong><span></span></span>
    <button type="button" class="icon"><svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M6 6l12 12M18 6 6 18" /></svg></button></li>`;
  function draw() {
    const query = search.value.trim().toLocaleLowerCase(),
      top = list.scrollTop;
    // Their name leads, then the newest.
    const planned = plans.map(({ at, text }) => ({
      about: "Plans to ask " + day.format(at),
      text,
      plan: at,
    }));
    const named = memories.filter(({ about }) => about === "name"),
      rest = memories.filter(({ about }) => about !== "name").reverse(),
      found = [...named, ...planned, ...rest].filter(({ about, text }) =>
        (about + " " + text).toLocaleLowerCase().includes(query),
      );
    list.replaceChildren(
      ...found.map(({ about, text, plan }) => {
        const item = row.content.firstElementChild.cloneNode(true),
          forget = item.querySelector("button");
        item.querySelector("strong").textContent = about;
        item.querySelector("span > span").textContent = text;
        forget.title = "Forget " + about;
        forget.setAttribute("aria-label", forget.title);
        forget.onclick = () => {
          send("forget", { id, about, plan });
          $("memoriesTitle").focus();
        };
        return item;
      }),
    );
    list.scrollTop = top;
    search.hidden = !memories.length && !plans.length;
    $("memoryEmpty").textContent = found.length
      ? ""
      : memories.length || plans.length
        ? "No memories match."
        : "Nothing yet. Tell " + name() + " your name to get started.";
  }
  search.oninput = draw;
  $("openMemories").onclick = () => {
    $("bondCard").hidePopover();
    search.value = "";
    draw();
    dialog.showModal();
    list.scrollTop = 0;
    $("memoriesTitle").focus();
  };
  $("closeMemories").onclick = () => dialog.close();
  $("bondReset").onclick = async () => {
    const target = id;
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
      if (id !== character) {
        $("bondCard").hidePopover();
        dialog.close();
      }
      id = character;
      memories = bond.memories;
      plans = bonds.upcoming(bond);
      const { score } = bond,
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
      for (const part of ["workspace", "sidebar"]) paint($(part), character);
      $("bondPortrait").src = image(character);
      $("bondScore").textContent = score;
      const label = `${bonds.levels[level].name}, ${score} of 100. See what ${name()} remembers`;
      $("bond").title = label;
      $("bond").setAttribute("aria-label", label);
      $("bondLevel").textContent = bonds.levels[level].name;
      $("bondNext").textContent = next
        ? `${next.at - score} more to ${next.name}`
        : "As close as it gets";
      const upset = bonds.upset(bond);
      $("bondUpset").hidden = !upset;
      if (upset) {
        $("bondUpset").firstElementChild.textContent =
          upset.emotion === "sad" ? "Hurt because you…" : "Upset because you…";
        $("bondUpset").lastElementChild.textContent = upset.text;
      }
      $("memoriesTitle").textContent = "What " + name() + " remembers";
      $("bondCount").textContent = memories.length + plans.length || "";
      $("bondReset").hidden = !score && !memories.length;
      draw();
    },
  };
}
