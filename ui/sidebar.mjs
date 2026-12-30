import { paint } from "./colors.mjs";
import chats from "../desktop/chats.cjs";
import { confirmAction } from "./confirm.mjs";
const $ = (id) => document.getElementById(id);
const wide = window.matchMedia("(min-width: 1080px)");
export const confirmDelete = (chat) =>
  confirmAction(
    "Delete “" + chats.titleFor(chat) + "”?",
    "Its messages will be gone for good.",
    "Delete chat",
  );
export function sidebar({
  select,
  create,
  rename,
  remove,
  defaultCharacter,
  characterName,
  image,
  characters,
}) {
  const list = $("chatList"),
    filter = $("chatSearch"),
    menu = $("chatMenu");
  let book,
    editing,
    collapsed = false;
  function toggle(open) {
    const desktop = wide.matches && document.body.dataset.layout === "full";
    if (desktop) collapsed = !open;
    document.body.classList.toggle("sidebarOpen", open);
    document.body.classList.toggle("drawer", !desktop && open);
    $("sidebarToggle").setAttribute("aria-expanded", String(open));
    $("sidebar").inert = !open;
    $("workspace").inert = !desktop && open;
    if (!desktop && open) filter.focus();
    if (!open && $("sidebar").contains(document.activeElement))
      $("sidebarToggle").focus();
  }
  function layout() {
    toggle(
      wide.matches && document.body.dataset.layout === "full" && !collapsed,
    );
  }
  function dismiss() {
    if (document.body.classList.contains("drawer")) toggle(false);
  }
  function edit(chat) {
    editing = chat;
    $("chatTitle").value = chats.titleFor(chat);
    menu.showModal();
    $("chatTitle").select();
  }
  menu.onclose = () => {
    editing = null;
    $("chatTitle").value = "";
  };
  $("editChat").onsubmit = (e) => {
    e.preventDefault();
    const title = $("chatTitle").value.trim();
    if (!title) return;
    menu.close();
    rename(editing, title);
  };
  $("dismissEdit").onclick = () => menu.close();
  $("deleteChat").onclick = async () => {
    const chat = editing;
    menu.close();
    if (await confirmDelete(chat)) remove(chat);
  };
  function showPreview(open, chat, preview) {
    const name = open.querySelector("strong");
    name.textContent = chat.title;
    const line = open.querySelector("small");
    line.textContent = preview || (chat.title ? "" : "New chat");
    if (chat.unread)
      line.setAttribute("aria-label", "New message: " + line.textContent);
    open.title = [chat.title, line.textContent].filter(Boolean).join("\n");
  }
  function draw() {
    const query = filter.value.trim().toLocaleLowerCase();
    list.replaceChildren();
    for (const chat of book.chats) {
      const preview = chats.previewFor(chat);
      const title = chat.title || preview || "New chat";
      if (
        query &&
        !title.toLocaleLowerCase().includes(query) &&
        !chat.rows.some((row) => row.text.toLocaleLowerCase().includes(query))
      )
        continue;
      const row = $("chatRow").content.firstElementChild.cloneNode(true);
      const open = row.querySelector(".openChat");
      showPreview(open, chat, preview);
      const img = open.querySelector("img");
      paint(img, chat.character).src = image(chat.character);
      img.alt = characterName(chat.character);
      if (chat.id === book.activeChat)
        open.setAttribute("aria-current", "page");
      open.onclick = () => {
        dismiss();
        select(chat);
      };
      row.classList.toggle("unread", !!chat.unread);
      const more = row.querySelector(".chatMore");
      more.setAttribute("aria-label", "Rename or delete " + title);
      more.onclick = () => edit(chat);
      list.append(row);
    }
    if (!list.childElementCount) {
      const clear = document.createElement("button");
      clear.textContent = "Clear search";
      clear.className = "quiet";
      clear.onclick = () => {
        filter.value = "";
        draw();
        filter.focus();
      };
      list.append("No chats match.", clear);
    }
  }
  const chooser = $("createChat");
  $("newChat").onclick = () => {
    const choices = chooser.querySelector(".characterChoices");
    choices.replaceChildren();
    for (const id of Object.keys(characters())) {
      const option = document.createElement("button"),
        img = new Image();
      option.type = "button";
      option.value = id;
      option.className = "choice";
      paint(img, id).src = image(id);
      img.alt = "";
      option.append(img, characterName(id));
      option.onclick = () => {
        chooser.close();
        filter.value = "";
        dismiss();
        create(id);
      };
      choices.append(option);
    }
    chooser.showModal();
    for (const option of choices.children)
      if (option.value === defaultCharacter()) option.focus();
  };
  $("cancelCreate").onclick = () => chooser.close();
  $("sidebarToggle").onclick = () =>
    toggle(!document.body.classList.contains("sidebarOpen"));
  $("collapse").onclick = () => toggle(false);
  $("shade").onclick = dismiss;
  wide.addEventListener("change", layout);
  document.addEventListener("keydown", (e) => {
    if (document.querySelector("dialog[open]") || e.isComposing) return;
    if (e.key === "Escape") dismiss();
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "o") {
      e.preventDefault();
      $("newChat").click();
    }
  });
  filter.oninput = draw;
  return {
    layout,
    dismiss,
    stream(text) {
      const open = list.querySelector(".openChat[aria-current]");
      if (!open) return;
      const preview = text
        .trimStart()
        .slice(0, 256)
        .replace(/\s+/g, " ")
        .slice(0, 96);
      if (preview && open.querySelector("small").textContent !== preview)
        showPreview(open, chats.activeChat(book), preview);
    },
    update(value) {
      if (book !== value) filter.value = "";
      book = value;
      const current = chats.activeChat(book);
      $("chatCharacter").textContent = characterName(current.character);
      $("currentPortrait").src = image(current.character);
      draw();
    },
  };
}
