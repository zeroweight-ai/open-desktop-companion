const $ = (id) => document.getElementById(id);
const providers = {
  llm: ["OpenAI", "OpenRouter"],
  tts: ["Gemini", "Cartesia", "ElevenLabs", "Deepgram", "OpenRouter"],
  asr: ["Deepgram", "ElevenLabs", "Gemini", "OpenRouter"],
};
const voiceDefaults = {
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
export function setup({ state, current, apply, audio }) {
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
  const ready = (role) => connected(current(), role);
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
    const voice = $("voiceId").value.trim() || voiceDefaults[tts];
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
      !(tts === "Gemini" ? /^[a-z]{2,40}$/i : /^[\w-]{8,80}$/).test(voice)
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
  function draw() {
    resetTest();
    $("testArea").hidden = tab !== "tts";
    error("");
    $("general").hidden = tab !== "other";
    $("service").hidden = !providers[tab];
    $("keyStore").hidden = tab !== "keys";
    $("keyList").replaceChildren();
    $("secret").value = "";
    for (const b of $("tabs").children)
      b.setAttribute("aria-pressed", b.dataset.tab === tab);
    $("prefBody").scrollTop = 0;
    $("apply").textContent = message ? "Save & send" : "Save settings";
    if (tab === "keys") return drawKeys();
    if (tab === "other") return;
    const p = edit[tab],
      account = edit.methods[tab] === "account",
      router = p === "OpenRouter";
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
    $("account").textContent = router ? "Account" : "Subscription";
    $("account").disabled = !router && p !== "OpenAI";
    $("account").title = $("account").disabled
      ? "This provider requires an API key. Choose OpenRouter for browser authorization."
      : "";
    pressed("account", account);
    pressed("api", !account);
    $("browser").hidden = !account;
    $("credentials").hidden = account;
    if (!account) bindKey($("secret"), p, $("badge"));
    const supports = router || p === "OpenAI";
    $("connect").hidden = !supports;
    $("connect").textContent = saved
      ? "Disconnect " + (router ? p : "ChatGPT")
      : "Sign in with " + (router ? p : "ChatGPT") + " ↗";
    $("explain").textContent = router
      ? "Authorize in your browser. OpenRouter bills API credits to your account."
      : supports
        ? "Use your eligible ChatGPT plan. Finish sign-in in your browser."
        : p +
          " requires an API key for this integration. Choose OpenRouter for browser sign-in with API credits.";
    $("modelLabel").hidden = !(account && saved && p === "OpenAI");
    $("model").replaceChildren(
      ...state.connections.models.map((m) => new Option(m.name, m.slug)),
    );
    if (state.connections.models.some((m) => m.slug === edit.model))
      $("model").value = edit.model;
    if (!$("modelLabel").hidden) edit.model = $("model").value;
    $("voiceLabel").hidden = tab !== "tts" || !(p in voiceDefaults);
    $("method").hidden = !supports;
    $("keyLabel").firstChild.textContent = supports
      ? "API key"
      : p + " API key";
    $("voiceLabel").firstChild.textContent =
      p === "Gemini" ? "Voice name (e.g. Kore, Puck, Aoede)" : "Voice ID";
    $("voiceId").value = edit.voices[p] ?? voiceDefaults[p] ?? "";
    $("description").textContent =
      tab === "llm"
        ? (account && !router ? "ChatGPT" : "GPT-4.1 mini") +
          " · " +
          p +
          " receives recent messages and attached photos."
        : tab === "tts"
          ? router
            ? "Voxtral Mini · English. Plays after the full reply."
            : p + " receives reply text for English speech."
          : router
            ? "Whisper · Hold to talk only. Up to 60 seconds of audio sent on release."
            : p + " receives microphone audio only while listening.";
    if (!supports)
      $("description").textContent +=
        " For browser sign-in, select OpenRouter.";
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
    $("character").value = edit.character;
    $("expression").value = edit.expression;
    for (const k of ["patient", "incognito", "hermes", "acknowledge"])
      $(k).checked = !!edit[k];
    $("pending").hidden = !message;
    $("reason").textContent = "Connect a chat provider to send";
    $("preview").textContent = message;
    $("prefs").showModal();
    draw();
    if (message && !$("credentials").hidden) $("secret").focus();
  }
  $("model").onchange = (e) => (edit.model = e.target.value);
  $("voiceId").oninput = (e) => {
    resetTest();
    edit.voices[edit.tts] = e.target.value.trim();
  };
  for (const b of $("tabs").children)
    b.onclick = () => {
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
    for (const el of $("form").elements)
      if (el.id !== "cancel") el.disabled = value;
    if (!value && tab !== "other")
      $("account").disabled = !["OpenAI", "OpenRouter"].includes(edit[tab]);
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
    $("prefs").close();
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
    edit.character = $("character").value;
    edit.expression = $("expression").value;
    for (const k of ["patient", "incognito", "hermes", "acknowledge"])
      edit[k] = $(k).checked;
    for (const [p, voice] of Object.entries(voiceDefaults))
      edit.voices[p] ||= voice;
    if (
      Object.values(keys).some((value) => value.includes("•") || value === "-")
    )
      return error("Enter a valid API key.");
    lock(true);
    $("cancel").disabled = true;
    const ok = await window.zw
      .ask("save", { settings: edit, keys })
      .catch(() => false);
    lock(false);
    $("cancel").disabled = false;
    if (!ok)
      return error("Could not save credentials. Check system key storage.");
    state.connections.keys = allProviders.filter(hasKey);
    const send = !!message;
    close();
    apply(edit, send);
  };
  return { ready, open, close };
}
