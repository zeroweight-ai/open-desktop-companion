const $ = (id) => document.getElementById(id);
const visible = (id) => $(id).getClientRects().length > 0;

export function tour({ name, done }) {
  const dialog = $("tour"),
    spot = $("tourSpot"),
    card = $("tourCard");
  let steps = [],
    index = 0;
  const list = () => [
    [
      "composer",
      "Type to chat",
      "Use + or drag in pictures and files. You can share your screen too.",
    ],
    [
      "talk",
      "Or just talk",
      "Tap once and speak. " + name() + " answers out loud.",
    ],
    [
      "view",
      "Make some room",
      "Shrink or hide the chat here. Click " + name() + " to bring it back.",
    ],
    visible("newChat")
      ? ["newChat", "Start fresh anytime", "Your past chats stay in this list."]
      : [
          "sidebarToggle",
          "Find your chats",
          "Past chats and new ones live here.",
        ],
  ];
  function place() {
    const box = $(steps[index][0]).getBoundingClientRect(),
      gap = 6,
      margin = 16;
    Object.assign(spot.style, {
      left: box.left - gap + "px",
      top: box.top - gap + "px",
      width: box.width + gap * 2 + "px",
      height: box.height + gap * 2 + "px",
    });
    const below = box.bottom + gap + 12;
    const top =
      below + card.offsetHeight + margin < innerHeight
        ? below
        : box.top - gap - 12 - card.offsetHeight;
    const left = box.left + box.width / 2 - card.offsetWidth / 2;
    card.style.top = Math.max(margin, top) + "px";
    card.style.left =
      Math.max(margin, Math.min(innerWidth - card.offsetWidth - margin, left)) +
      "px";
  }
  function draw() {
    const last = index === steps.length - 1;
    $("tourTitle").textContent = steps[index][1];
    $("tourText").textContent = steps[index][2];
    $("tourCount").textContent = index + 1 + " of " + steps.length;
    $("tourSkip").hidden = last;
    $("tourNext").textContent = last ? "Start chatting" : "Next";
    place();
    $("tourNext").focus();
  }
  $("tourNext").onclick = () => {
    if (index === steps.length - 1) return dialog.close();
    index++;
    draw();
  };
  $("tourSkip").onclick = () => dialog.close();
  dialog.onclose = () => done();
  window.addEventListener("resize", () => {
    if (dialog.open) place();
  });
  return {
    start() {
      if (dialog.open) return;
      steps = list().filter(([id]) => visible(id));
      if (!steps.length) return;
      index = 0;
      dialog.showModal();
      draw();
    },
    close: () => dialog.close(),
  };
}
