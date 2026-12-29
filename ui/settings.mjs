import { characterEditor } from "./characters.mjs";
const $ = (id) => document.getElementById(id);
const providers = {
  llm: ["OpenAI", "Claude", "DeepSeek"],
  tts: ["Gemini", "Cartesia", "ElevenLabs", "Deepgram"],
  asr: ["Deepgram", "ElevenLabs", "Gemini"],
};
const accounts = ["OpenAI", "Claude"];
const voiceDefaults = {
  Deepgram: "aura-2-thalia-en",
  Gemini: "Kore",
  Cartesia: "a0e99841-438c-4a64-b679-ae501e7d6091",
  ElevenLabs: "EXAVITQu4vr4xnSDxMaL",
};
const names = {
  llm: "Chat & vision",
  tts: "Text to speech",
  asr: "Speech to text",
};
const pressed = (id, on) => $(id).setAttribute("aria-pressed", on);
export function setup({ state, current, apply, audio, speechSettings }) {
  let tab,
    edit,
    keys,
    message,
    busy = false,
    version = 0;
  const connected = (s, role) =>
    state.connections[
      s.methods?.[role] === "account" ? "accounts" : "keys"
    ].includes(s[role]);
  const allProviders = [...new Set(Object.values(providers).flat())].sort();
  const savedKey = (p) => state.connections.keys.includes(p);
  const hasKey = (p) => (Object.hasOwn(keys, p) ? !!keys[p] : savedKey(p));
  const available = (role) =>
    edit.methods[role] === "account"
      ? connected(edit, role)
      : hasKey(edit[role]);
  const ready = (role) =>
    connected(role === "tts" ? speechSettings() : current(), role);
  const editor = characterEditor({
    audio,
    providers: providers.tts,
    hasKey,
    draftKey: (p) => keys[p],
  });
  const error = (t) => ($("error").textContent = t);
  const ask = (kind, provider) =>
    window.zw.ask("connection", { kind, provider });
  let testing = false;
  const sampleLabel = "▶ Test connection & play sample";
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
      feedback("Check the voice ID and try again.");
      return;
    }
    testing = true;
    feedback("Connecting to " + tts + "…");
    $("testVoice").textContent = "■ Stop test";
    try {
      audio.testVoice(
        { tts, method, voices: { [tts]: voice }, testKey },
        (phase, detail) => {
          testing = phase === "playing";
          $("testVoice").textContent = testing ? "■ Stop test" : sampleLabel;
          feedback(
            detail ||
              {
                playing: "Playing sample…",
                done: tts + " connected. Sample played.",
                stopped: "Test stopped.",
              }[phase],
          );
        },
      );
    } catch {
      resetTest();
      testing = false;
      result.textContent = "Could not start playback. Check your audio output.";
    }
  };
  function keyStatus(p) {
    if (Object.hasOwn(keys, p)) return keys[p] ? "Unsaved" : "Deletes on save";
    return savedKey(p) ? "Key saved" : "Not connected";
  }
  // The mask is editable, but only explicit edits enter the shared draft.
  function bindKey(field, p, badge) {
    const mask = "•".repeat(16);
    let masked = savedKey(p) && !Object.hasOwn(keys, p);
    field.value = masked ? mask : keys[p] || "";
    field.placeholder = "Paste your " + p + " key";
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
      const roles = Object.keys(providers).filter((role) =>
        providers[role].includes(p),
      );
      row.append(p + " · " + roles.join(", ").toUpperCase(), badge);
      const field = $("secret").cloneNode(false);
      field.id = "key-" + p;
      field.setAttribute("aria-label", p + " API key");
      bindKey(field, p, badge);
      label.append(row, field);
      $("keyList").append(label);
    }
  }
  function sendPending() {
    return !!message && $("incognito").checked === !!current().incognito;
  }
  function updateSubmit() {
    $("apply").textContent = sendPending() ? "Save & send" : "Save settings";
    $("pending").hidden = !sendPending();
  }
  $("incognito").onchange = updateSubmit;
  function draw() {
    resetTest();
    $("testArea").hidden = tab !== "tts";
    error("");
    $("characters").hidden = tab !== "characters";
    $("general").hidden = tab !== "other";
    $("service").hidden = !providers[tab];
    $("keyStore").hidden = tab !== "keys";
    $("keyList").replaceChildren();
    $("secret").value = "";
    for (const b of $("tabs").children)
      b.setAttribute("aria-pressed", b.dataset.tab === tab);
    $("prefBody").scrollTop = 0;
    updateSubmit();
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
      ...providers[tab].map(
        (v) =>
          new Option(
            tab === "tts" && v === "Gemini"
              ? "Gemini 3.8 Flash TTS · Streaming"
              : v,
            v,
          ),
      ),
    );
    $("provider").value = p;
    $("account").textContent = "Subscription";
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
      : "Sign in with ChatGPT ↗";
    $("explain").textContent =
      "Use your eligible ChatGPT plan. Finish sign-in in your browser.";
    $("modelLabel").hidden = !(account && saved && p === "OpenAI");
    $("model").replaceChildren(
      ...state.connections.models.map((m) => new Option(m.name, m.slug)),
    );
    if (state.connections.models.some((m) => m.slug === edit.model))
      $("model").value = edit.model;
    if (!$("modelLabel").hidden) edit.model = $("model").value;
    $("method").hidden = !supports;
    $("keyLabel").firstChild.textContent =
      p === "Claude"
        ? "Anthropic API key"
        : supports
          ? "API key"
          : p + " API key";
    $("description").textContent =
      tab === "llm"
        ? (account ? "ChatGPT" : "GPT-4.1 mini") +
          " · " +
          p +
          " receives recent messages and attached photos."
        : tab === "tts"
          ? p + " receives reply text for English speech."
          : p + " receives microphone audio only while listening.";
    if (p === "Claude" && account) {
      $("connect").textContent = saved
        ? "Disconnect from ZeroWeight"
        : "Connect local CLI";
      $("explain").textContent =
        "Uses the official Claude Code CLI on this computer. If needed, the CLI opens your browser to sign in. Disconnecting leaves your CLI signed in.";
      $("description").textContent =
        "Recent messages and images go to Claude Code. Your plan limits apply. This connection runs without Hermes tools or transcript editing.";
    } else if (p === "Claude" || p === "DeepSeek") {
      $("description").textContent =
        (p === "Claude"
          ? "Claude Sonnet 4.6 · Use an Anthropic Console key."
          : "DeepSeek Flash · Use a DeepSeek Platform key.") +
        " API usage is billed separately from chat subscriptions. Sends recent messages and attached images.";
    }
  }
  function open(t, draft) {
    if ($("prefs").open) return;
    version++;
    busy = false;
    tab = t;
    message = draft;
    keys = {};
    edit = structuredClone(current());
    edit.voices ??= {};
    $("theme").value = edit.theme ?? "light";
    editor.open(edit);
    $("expression").value = edit.expression;
    for (const k of ["patient", "incognito", "hermes"])
      $(k).checked = !!edit[k];
    $("pending").hidden = !message;
    $("reason").textContent = "Connect a chat provider to send";
    $("preview").textContent = message;
    window.zw.send("preferences", true);
    $("prefs").showModal();
    draw();
    if (message && !$("credentials").hidden) $("secret").focus();
  }
  $("theme").onchange = () => window.zw.send("previewTheme", $("theme").value);
  $("model").onchange = (e) => (edit.model = e.target.value);
  for (const b of $("tabs").children)
    b.onclick = () => {
      tab = b.dataset.tab;
      draw();
    };
  $("provider").onchange = (e) => {
    edit[tab] = e.target.value;
    edit.methods[tab] =
      !hasKey(edit[tab]) &&
      (edit[tab] === "Claude" || state.connections.accounts.includes(edit[tab]))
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
    for (const el of $("form").elements)
      if (el.id !== "cancel") el.disabled = value;
    if (!value && tab !== "other")
      $("account").disabled = !accounts.includes(edit[tab]);
  }
  async function change(kind) {
    resetTest();
    if (busy) return;
    const p = edit[tab],
      attempt = version;
    if (
      kind !== "connect" &&
      !confirm("Remove this " + p + " connection for all features that use it?")
    )
      return;
    lock(true);
    if (kind === "connect") $("connect").textContent = "Waiting for browser…";
    const result = await ask(kind, p).catch(() => false);
    if (attempt !== version) return;
    lock(false);
    if (result?.claudeError) {
      draw();
      return error(
        {
          missing: "Install the official Claude Code CLI, then connect again.",
          other:
            "The CLI uses another billing method. To use a subscription, sign in with your Claude account in the CLI.",
          unavailable:
            "Could not check the CLI. Update Claude Code and try again.",
          signedOut:
            "Sign-in did not finish. Run claude auth login in a terminal, then connect again.",
        }[result.claudeError],
      );
    }
    if (result) {
      state.connections = result;
    }
    draw();
    if (!result)
      error(
        "Could not complete the connection. Check account access and try again.",
      );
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
    $("preview").textContent = "";
    editor.close();
    $("voicePicker").close();
    $("prefs").close();
    window.zw.send("preferences", false);
    $("input").focus();
  }
  $("cancel").onclick = close;
  $("prefs").oncancel = (e) => {
    e.preventDefault();
    if (!$("cancel").disabled) close();
  };
  $("form").onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    resetTest();
    for (const role of Object.keys(providers)) {
      const p = edit[role];
      const deleting = keys[p] === "" && edit.methods[role] !== "account";
      const changed =
        current()[role] !== p ||
        (current().methods[role] || "key") !== (edit.methods[role] || "key");
      const required = (message && role === "llm") || (changed && !deleting);
      if (required && !available(role)) {
        tab = role;
        draw();
        error("Connect " + p + " to continue.");
        return;
      }
    }
    edit.theme = $("theme").value;
    edit.character = $("character").value;
    edit.expression = $("expression").value;
    for (const k of ["patient", "incognito", "hermes"]) edit[k] = $(k).checked;
    for (const [p, voice] of Object.entries(voiceDefaults))
      edit.voices[p] ||= voice;
    if (
      Object.values(keys).some((value) => value.includes("•") || value === "-")
    )
      return error("Enter a valid API key.");
    lock(true);
    $("cancel").disabled = true;
    const ok = await window.zw
      .ask("save", { settings: edit, keys, uploads: editor.uploads() })
      .catch(() => false);
    lock(false);
    $("cancel").disabled = false;
    if (!ok)
      return error(
        "Could not save settings. Check disk space and system key storage.",
      );
    state.connections.keys = allProviders.filter(hasKey);
    const send = sendPending();
    close();
    apply(edit, send);
  };
  return { ready, open, close };
}
