import { languages, codeFor, spoken } from "../desktop/languages.cjs";
const $ = (id) => document.getElementById(id);
// Most people look for one of these, so they lead the list.
const common = "en vi zh ja ko es fr de pt id th hi ar ru".split(" ");
const names = new Intl.DisplayNames(["en"], { type: "language" });
function nativeName(code) {
  const name = new Intl.DisplayNames([code], {
    type: "language",
    fallback: "none",
  }).of(code);
  return name && name[0].toLocaleUpperCase(code) + name.slice(1);
}
function flag(code) {
  const img = new Image(24, 24);
  img.alt = "";
  img.className = "flag";
  img.src = "flags/" + code + ".svg";
  return img;
}

// The button under the microphone, and the list it opens.
export function languagePicker({ settings, chat, save }) {
  const dialog = $("languages"),
    search = $("languageSearch"),
    list = $("languageList");
  // A language the current service lacks falls back to automatic.
  const chosen = () => {
    const { language } = chat();
    return codeFor(settings().asr, language) ? language : "auto";
  };
  function draw() {
    const code = spoken(chat(), settings().asr);
    const label =
      code === "auto"
        ? "Auto-detect"
        : (chosen() === "auto" ? "Auto: " : "") + nativeName(code);
    $("languageName").textContent = label;
    $("languageFlag").replaceChildren(flag(code));
    $("language").setAttribute("aria-label", "Spoken language: " + label);
  }
  function option(code, title, detail) {
    const button = document.createElement("button"),
      text = document.createElement("span"),
      small = document.createElement("small");
    button.type = "button";
    button.dataset.code = code;
    button.setAttribute("aria-pressed", code === chosen());
    text.append(title);
    if (detail && detail !== title) {
      small.textContent = detail;
      text.append(small);
    }
    button.append(flag(code), text);
    button.onclick = () => choose(code);
    return button;
  }
  function render() {
    const { asr } = settings();
    const query = search.value.trim().toLowerCase();
    const plain = (text) =>
      text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
    const rows = Object.keys(languages[asr] || {}).map((code) => ({
      code,
      name: names.of(code),
      native: nativeName(code) || names.of(code),
    }));
    const rank = ({ code }) =>
      common.includes(code) ? common.indexOf(code) : common.length;
    rows.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
    const matches = rows.filter(({ code, name, native }) =>
      [code, name, native].some(
        (text) =>
          text.toLowerCase().includes(query) ||
          plain(text).includes(plain(query)),
      ),
    );
    list.replaceChildren(
      ...(query
        ? []
        : [
            option(
              "auto",
              "Auto-detect",
              "Goes by this chat, or by what it hears",
            ),
          ]),
      ...matches.map(({ code, name, native }) => option(code, native, name)),
    );
    $("languageEmpty").hidden = !!list.childElementCount;
  }
  function choose(code) {
    const changed = code !== chosen();
    dialog.close();
    if (!changed) return;
    save(code);
    draw();
  }
  $("language").onclick = () => {
    search.value = "";
    render();
    dialog.showModal();
    list.scrollTop = 0;
    search.focus();
  };
  $("closeLanguages").onclick = () => dialog.close();
  search.oninput = render;
  draw();
  return { draw };
}
