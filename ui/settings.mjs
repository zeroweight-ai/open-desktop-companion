import { characterEditor } from "./characters.mjs";
import { confirmAction } from "./confirm.mjs";
import { signInProblem } from "./signin.mjs";
import {
  accounts,
  isConnected,
  keyPages,
  providers,
  voiceDefaults,
  firstModel,
  quickModels,
} from "./providers.mjs";
const $ = (id) => document.getElementById(id);
const names = {
  llm: "AI service",
  tts: "Voice",
  asr: "Listening",
};
const pressed = (id, on) => $(id).setAttribute("aria-pressed", on);
export function setup({ state, current, apply, audio, speechSettings }) {
  let tab,
    edit,
    keys,
    busy = false,
    version = 0;
  const connected = (s, role) => isConnected(state.connections, s, role);
  const allProviders = [...new Set(Object.values(providers).flat())].sort();
  const savedKey = (p) => state.connections.keys.includes(p);
  const hasKey = (p) => (Object.hasOwn(keys, p) ? !!keys[p] : savedKey(p));
  const available = (role) =>
    edit.methods[role] === "account"
      ? connected(edit, role)
      : hasKey(edit[role]);
  const ready = (role) =>
    connected(role === "tts" ? speechSettings() : current(), role);
  const error = (t) => ($("error").textContent = t);
  const editor = characterEditor({
    audio,
    providers: providers.tts,
    hasKey,
    draftKey: (p) => keys[p],
    setKey: (p, key) => (keys[p] = key),
    error,
    changed: () => draw(),
    async save() {
      if (!(await save())) return false;
      // Settings stays open, so later edits must not reach the saved copy.
      keys = {};
      apply(structuredClone(edit));
      return true;
    },
  });
  const ask = (kind, provider) =>
    window.zw.ask("connection", { kind, provider });
  let testing = false;
  const sampleLabel = "Play a sample";
  const result = $("testResult");
  function feedback(text) {
    result.textContent = text;
    $("testArea").scrollIntoView({ block: "nearest" });
  }
  function resetTest() {
    if (testing) audio.stopOutput();
    result.textContent = "";
    $("testVoice").textContent = sampleLabel;
  }
  $("testVoice").onclick = () => {
    if (testing) return audio.stopOutput();
    const tts = edit.tts,
      method = edit.methods.tts || "key";
    const testKey = method === "key" ? keys[tts] : undefined;
    const voice = edit.voices[tts] || voiceDefaults[tts];
    if (!available("tts")) {
      feedback(
        method === "account"
          ? "Connect your account first."
          : "Enter your " + tts + " API key first.",
      );
      return;
    }
    if (
      voice &&
      !(tts === "Gemini" ? /^[\w-]{2,80}$/ : /^[\w-]{8,80}$/).test(voice)
    ) {
      feedback("Check the voice ID, then try again.");
      return;
    }
    testing = true;
    feedback("Connecting to " + tts + "…");
    $("testVoice").textContent = "Stop";
    try {
      audio.testVoice(
        { tts, method, voices: { [tts]: voice }, testKey },
        (phase, detail) => {
          testing = phase === "playing";
          $("testVoice").textContent = testing ? "Stop" : sampleLabel;
          feedback(
            detail ||
              {
                playing: "Playing sample…",
                done: tts + " is working.",
                stopped: "Test stopped.",
              }[phase],
          );
        },
      );
    } catch {
      resetTest();
      testing = false;
      result.textContent =
        "Couldn’t play sound. Check your speakers, then try again.";
    }
  };
  function keyStatus(p) {
    if (Object.hasOwn(keys, p)) return keys[p] ? "Unsaved" : "Will be deleted";
    return savedKey(p) ? "Key saved" : "Not connected";
  }
  // The mask is editable, but only explicit edits enter the shared draft.
  function bindKey(field, p, badge) {
    const mask = "•".repeat(16);
    let masked = savedKey(p) && !Object.hasOwn(keys, p);
    field.value = masked ? mask : keys[p] || "";
    const update = () => {
      badge.textContent = keyStatus(p);
      badge.className = hasKey(p) ? "active" : "";
    };
    update();
    field.onfocus = field.onclick = () => {
      if (masked) field.select();
    };
    field.onbeforeinput = () => {
      if (masked) field.select();
    };
    field.oninput = () => {
      resetTest();
      if (masked) field.value = field.value.replaceAll("•", "");
      masked = false;
      const value = field.value.trim();
      if (value || savedKey(p)) keys[p] = value;
      else delete keys[p];
      update();
    };
  }
  function drawKeys() {
    for (const p of allProviders) {
      const label = document.createElement("label");
      const row = document.createElement("span");
      const badge = document.createElement("small");
      row.append(p, badge);
      const field = $("secret").cloneNode(false);
      field.id = "key-" + p;
      field.setAttribute("aria-label", p + " API key");
      bindKey(field, p, badge);
      label.append(row, field);
      $("keyList").append(label);
    }
  }
  function draw() {
    resetTest();
    $("testArea").hidden = tab !== "tts";
    error("");
    $("cost").hidden = true;
    const editing = editor.editing && tab === "characters";
    $("form").hidden = editing;
    $("characters").hidden = tab !== "characters";
    $("apply").hidden = editing;
    $("applyProfile").hidden = !editing;
    // Characters save on their own page, so their list has nothing to save.
    $("prefFoot").hidden = tab === "characters" && !editing;
    $("general").hidden = tab !== "other";
    $("service").hidden = !providers[tab];
    $("keyStore").hidden = tab !== "keys";
    $("keyList").replaceChildren();
    $("secret").value = "";
    for (const b of $("tabs").children)
      b.setAttribute("aria-pressed", b.dataset.tab === tab);
    $("prefBody").scrollTop = 0;
    if (tab === "keys") return drawKeys();
    if (tab === "other" || tab === "characters") return;
    const p = edit[tab],
      account = edit.methods[tab] === "account";
    const saved = connected(edit, tab);
    $("role").textContent = names[tab];
    $("badge").textContent = saved
      ? account
        ? "Connected"
        : "Key saved"
      : "Not connected";
    $("badge").className = saved ? "active" : "";
    $("provider").replaceChildren(
      ...providers[tab].map((v) => new Option(v, v)),
    );
    $("provider").value = p;
    $("account").textContent = "Sign in";
    $("account").disabled = !accounts.includes(p);
    $("account").title = $("account").disabled
      ? "This provider requires an API key."
      : "";
    pressed("account", account);
    pressed("api", !account);
    $("browser").hidden = !account;
    $("credentials").hidden = account;
    if (!account) bindKey($("secret"), p, $("badge"));
    const supports = accounts.includes(p);
    $("connect").hidden = !supports;
    $("connect").textContent = saved
      ? "Disconnect ChatGPT"
      : "Sign in with ChatGPT";
    $("explain").textContent = saved
      ? "Your ChatGPT plan is connected."
      : "Use your ChatGPT plan. Sign-in opens in your browser.";
    $("modelLabel").hidden = !(account && saved && p === "OpenAI");
    $("model").replaceChildren(
      ...state.connections.models.map(
        (m) =>
          new Option(
            m.name + (quickModels.includes(m.slug) ? " (fast replies)" : ""),
            m.slug,
          ),
      ),
    );
    const { models } = state.connections;
    $("model").value = models.some((m) => m.slug === edit.model)
      ? edit.model
      : firstModel(models);
    if (!$("modelLabel").hidden) edit.model = $("model").value;
    $("method").hidden = !supports;
    $("keyLabel").firstChild.textContent =
      p === "Claude"
        ? "Anthropic API key"
        : supports
          ? "API key"
          : p + " API key";
    $("description").textContent = {
      llm: p + " receives your recent messages and any pictures you attach.",
      tts: p + " receives the text of each reply to read it out loud.",
      asr: p + " receives your voice only while listening.",
    }[tab];
    $("getKey").onclick = (event) => {
      event.preventDefault();
      window.zw.send("link", keyPages[p]);
    };
    $("cost").hidden = false;
  }
  function open(t) {
    if ($("prefs").open) return;
    version++;
    busy = false;
    tab = t;
    keys = {};
    edit = structuredClone(current());
    edit.voices ??= {};
    $("theme").value = edit.theme ?? "light";
    editor.open(edit);
    $("expression").value = edit.expression;
    $("reach").value = edit.reach ?? "few";
    $("quiet").value = edit.quiet ?? "23-8";
    showQuiet();
    for (const k of ["patient", "incognito", "hermes"])
      $(k).checked = !!edit[k];
    window.zw.send("preferences", true);
    $("prefs").showModal();
    draw();
    $("tabs").querySelector('[aria-pressed="true"]').focus();
  }
  const showQuiet = () => ($("quietRow").hidden = $("reach").value === "off");
  $("reach").onchange = showQuiet;
  $("theme").onchange = () => window.zw.send("previewTheme", $("theme").value);
  $("model").onchange = (e) => (edit.model = e.target.value);
  for (const b of $("tabs").children)
    b.onclick = async () => {
      if (editor.editing && !(await editor.leave())) return;
      tab = b.dataset.tab;
      draw();
    };
  $("provider").onchange = (e) => {
    edit[tab] = e.target.value;
    edit.methods[tab] =
      !hasKey(edit[tab]) && state.connections.accounts.includes(edit[tab])
        ? "account"
        : "key";
    draw();
  };
  $("account").onclick = () => {
    edit.methods[tab] = "account";
    draw();
  };
  $("api").onclick = () => {
    edit.methods[tab] = "key";
    draw();
  };
  function lock(value) {
    busy = value;
    for (const id of ["tabs", "prefBody", "prefFoot"]) $(id).inert = value;
  }
  async function change(kind) {
    resetTest();
    if (busy) return;
    const p = edit[tab],
      attempt = version;
    if (
      kind !== "connect" &&
      !(await confirmAction(
        "Disconnect " + p + "?",
        "Your companion can’t reply until you connect an AI service again.",
        "Disconnect " + p,
      ))
    )
      return;
    lock(true);
    if (kind === "connect") $("connect").textContent = "Waiting for browser…";
    const result = await ask(kind, p).catch(() => false);
    if (attempt !== version) return;
    lock(false);
    const done = result && !result.failed;
    if (done) state.connections = result;
    draw();
    if (!done) error("Sign-in didn’t finish. " + signInProblem(result));
  }
  $("connect").onclick = () =>
    change(connected(edit, tab) ? "disconnect" : "connect");
  function close() {
    resetTest();
    version++;
    if (busy) ask("cancel");
    lock(false);
    keys = {};
    $("secret").value = "";
    $("keyList").replaceChildren();
    editor.close();
    $("prefs").close();
    window.zw.send("preferences", false);
    $("input").focus();
  }
  $("cancel").onclick = async () => {
    if (!editor.editing || (await editor.leave())) close();
  };
  // Escape steps back one level: from a character to the list, then to the chat.
  function escape(event) {
    event.preventDefault();
    if ($("cancel").disabled) return;
    if (editor.editing) editor.leave();
    else close();
  }
  $("prefs").oncancel = escape;
  $("prefs").onkeydown = (event) => {
    if (event.key === "Escape" && !event.isComposing) escape(event);
  };
  $("form").onsubmit = async (e) => {
    e.preventDefault();
    if (!(await save())) return;
    close();
    apply(edit);
  };
  async function save() {
    if (busy) return false;
    resetTest();
    for (const role of Object.keys(providers)) {
      const p = edit[role];
      const deleting = keys[p] === "" && edit.methods[role] !== "account";
      const changed =
        current()[role] !== p ||
        (current().methods[role] || "key") !== (edit.methods[role] || "key");
      const required = changed && !deleting;
      if (required && !available(role)) {
        tab = role;
        editor.hide();
        draw();
        error("Connect " + p + ", or choose another service.");
        return false;
      }
    }
    edit.theme = $("theme").value;
    edit.character = $("character").value;
    edit.expression = $("expression").value;
    edit.reach = $("reach").value;
    edit.quiet = $("quiet").value;
    for (const k of ["patient", "incognito", "hermes"]) edit[k] = $(k).checked;
    for (const [p, voice] of Object.entries(voiceDefaults))
      edit.voices[p] ||= voice;
    if (
      Object.values(keys).some((value) => value.includes("•") || value === "-")
    ) {
      error("That doesn’t look like a full key. Paste it again.");
      return false;
    }
    lock(true);
    $("cancel").disabled = true;
    const ok = await window.zw
      .ask("save", { settings: edit, keys, uploads: editor.uploads() })
      .catch(() => false);
    lock(false);
    $("cancel").disabled = false;
    if (!ok) {
      error(
        "Couldn’t save your settings. Check your disk space, then try again.",
      );
      return false;
    }
    state.connections.keys = allProviders.filter(hasKey);
    return true;
  }
  return { ready, open, close };
}
