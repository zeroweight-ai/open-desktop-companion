import { keyPages } from "./providers.mjs";
const $ = (id) => document.getElementById(id);
const builtins = {
  Gemini:
    "Kore Puck Charon Zephyr Fenrir Leda Orus Aoede Callirrhoe Autonoe Enceladus Iapetus Umbriel Algieba Despina Erinome Algenib Rasalgethi Laomedeia Achernar Alnilam Schedar Gacrux Pulcherrima Achird Zubenelgenubi Vindemiatrix Sadachbia Sadaltager Sulafat"
      .split(" ")
      .map((name) => ({ name, id: name })),
};
const problems = {
  access: (p) =>
    p === "ElevenLabs"
      ? "This key can’t list voices. In ElevenLabs, edit the key and allow Voices (read) and Text to Speech, then try again. You can also use Add voice with a voice ID."
      : "This key can’t list voices. Check its permissions in your " +
        p +
        " account, then try again.",
  key: (p) =>
    p + " didn’t accept this key. Replace it in Saved keys, then try again.",
  offline: (p) =>
    "Couldn’t reach " + p + ". Check your internet, then try again.",
  service: (p) => p + " couldn’t send its voices. Try again in a moment.",
};
// The voice card on a character's page and the list that opens beneath it.
export function voiceSection({
  audio,
  providers,
  hasKey,
  draftKey,
  setKey,
  defaults, // The voice used when a character has none of its own.
  select,
}) {
  const section = $("profileVoices"),
    picker = $("voicePicker"),
    search = $("voiceSearch"),
    filter = $("voiceFilter"),
    form = $("newVoice"),
    status = $("previewStatus");
  let voice, // { provider, id, name }, or undefined for the default
    provider,
    items = new Map(),
    session = 0, // invalidates replies for a list that is no longer shown
    loading = false,
    failed = "", // why the list is incomplete
    cloning = false,
    creating = false,
    preview;

  const nameOf = (v) =>
    v.name ||
    builtins[v.provider]?.find((item) => item.id === v.id)?.name ||
    v.provider;
  const effective = () => voice || defaults();

  /* Previews. The card and the list share one player. */
  const same = (a, b) => a?.id === b?.id && a?.provider === b?.provider;
  function mark(button, v) {
    const playing = !!preview && same(preview, v);
    button.voice = v;
    button.dataset.playing = playing;
    button.title = (playing ? "Stop " : "Play ") + nameOf(v);
    button.setAttribute("aria-label", button.title);
  }
  function markAll() {
    for (const button of section.querySelectorAll(".voicePreview"))
      if (button.voice) mark(button, button.voice);
  }
  function stop() {
    if (!preview) return;
    preview = undefined;
    audio.stopOutput();
    markAll();
  }
  function play({ voice: v }) {
    const again = preview && same(preview, v);
    stop();
    status.textContent = "";
    if (again) return;
    preview = v;
    markAll();
    try {
      audio.testVoice(
        {
          tts: v.provider,
          method: "key",
          voices: { [v.provider]: v.id },
          testKey: draftKey(v.provider),
        },
        (phase, detail) => {
          if (preview !== v || phase === "playing") return;
          preview = undefined;
          markAll();
          status.textContent = detail || "";
        },
      );
    } catch {
      preview = undefined;
      markAll();
      status.textContent =
        "Couldn’t play sound. Check your speakers, then try again.";
    }
  }
  section.addEventListener("click", (event) => {
    const button = event.target.closest(".voicePreview");
    if (button) play(button);
  });

  function drawCard() {
    const v = effective();
    mark($("playVoice"), v);
    $("playVoice").disabled = !hasKey(v.provider);
    $("voiceName").textContent = voice ? nameOf(v) : "Default voice";
    $("voiceService").textContent = !hasKey(v.provider)
      ? v.provider + " needs a key"
      : voice
        ? v.provider
        : nameOf(v) + " from " + v.provider;
    $("useDefaultVoice").hidden = !voice;
  }
  function choose(v) {
    stop();
    voice = v;
    select(v);
    collapse();
    drawCard();
    $("profileVoice").focus();
  }
  $("useDefaultVoice").onclick = () => choose(undefined);

  /* The list */
  function collapse() {
    session++;
    picker.hidden = true;
    form.reset();
    $("voiceKey").value = "";
    $("voiceList").replaceChildren();
    $("profileVoice").textContent = "Change";
    $("profileVoice").setAttribute("aria-expanded", "false");
  }
  $("profileVoice").onclick = () => {
    if (creating) return;
    stop();
    if (!picker.hidden) return collapse();
    picker.hidden = false;
    $("profileVoice").textContent = "Close";
    $("profileVoice").setAttribute("aria-expanded", "true");
    show(effective().provider);
    section.scrollIntoView({ block: "start" });
  };
  function show(p) {
    stop();
    session++;
    provider = p;
    items = new Map((builtins[p] || []).map((v) => [v.id, v]));
    loading = false;
    failed = "";
    search.value = $("voiceKey").value = "";
    filter.value = "all";
    status.textContent = "";
    $("voiceKeyError").textContent = "";
    $("voiceServices").replaceChildren(
      ...providers.map((name) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = name;
        button.setAttribute("aria-pressed", name === p);
        button.onclick = () => {
          show(name);
          $("voiceServices").querySelector('[aria-pressed="true"]').focus();
        };
        return button;
      }),
    );
    const usable = hasKey(p);
    form.hidden = true;
    $("voiceServices").hidden = false;
    $("voiceKeyForm").hidden = usable;
    $("voiceKeyForm").querySelector("label").textContent = p + " key";
    $("browseVoices").hidden = !usable;
    if (usable) load();
  }
  $("getVoiceKey").onclick = () => window.zw.send("link", keyPages[provider]);
  $("voiceKey").oninput = () => ($("voiceKeyError").textContent = "");
  $("voiceKeyForm").onsubmit = async (event) => {
    event.preventDefault();
    const p = provider,
      mine = session,
      key = $("voiceKey").value.trim(),
      button = $("voiceKeyForm").querySelector(".primary");
    if (button.ariaBusy === "true") return;
    const fail = (text) => {
      $("voiceKeyError").textContent = text;
      $("voiceKey").focus();
    };
    if (!key) return fail("Paste your " + p + " key.");
    button.ariaBusy = "true";
    button.textContent = "Checking…";
    const result = await window.zw
      .ask("connection", { kind: "check", provider: p, key })
      .catch(() => "offline");
    button.ariaBusy = "false";
    button.textContent = "Show voices";
    if (mine !== session) return;
    if (result === "invalid")
      return fail(
        p + " didn’t accept this key. Copy it again and paste the whole key.",
      );
    if (result !== "ok")
      return fail(
        "Couldn’t reach " + p + ". Check your internet, then try again.",
      );
    setKey(p, key);
    drawCard();
    show(p);
    search.focus();
  };
  function render() {
    const query = search.value.trim().toLowerCase();
    const list = $("voiceList"),
      chosen = effective();
    list.setAttribute("aria-busy", loading);
    list.replaceChildren();
    for (const item of items.values()) {
      const type = item.custom ? "custom" : "system";
      if (filter.value !== "all" && filter.value !== type) continue;
      if (
        ![item.name, item.detail, item.id]
          .join(" ")
          .toLowerCase()
          .includes(query)
      )
        continue;
      const v = { provider, id: item.id, name: item.name };
      const row = $("voiceRow").content.firstElementChild.cloneNode(true);
      const choice = row.querySelector(".voiceChoice");
      mark(row.querySelector(".voicePreview"), v);
      choice.setAttribute("aria-pressed", same(v, chosen));
      choice.title = v.id;
      choice.querySelector("span").textContent = v.name;
      choice.querySelector("small").textContent = [
        item.custom ? "My voice" : "",
        item.detail,
      ]
        .filter(Boolean)
        .join(" · ");
      choice.onclick = () => choose(v);
      if (same(v, chosen)) list.prepend(row);
      else list.append(row);
    }
    $("voiceStatus").textContent = failed
      ? problems[failed](provider)
      : loading
        ? "Loading voices…"
        : list.childElementCount
          ? ""
          : "No matching voices.";
    $("reloadVoices").hidden = !failed;
  }
  async function load() {
    const mine = session,
      ask = { provider, draftKey: draftKey(provider) };
    loading = true;
    failed = "";
    render();
    try {
      let cursor;
      const seen = new Set();
      do {
        const page = await window.zw.ask("voices", { ...ask, cursor });
        if (mine !== session) return;
        if (page.problem !== undefined) {
          failed = problems[page.problem] ? page.problem : "service";
          break;
        }
        for (const v of page.items) items.set(v.id, v);
        cursor = page.cursor;
        if (seen.has(cursor)) throw Error();
        seen.add(cursor);
        if (cursor) render();
      } while (cursor);
    } catch {
      failed = "service";
    }
    if (mine !== session) return;
    loading = false;
    render();
  }
  search.oninput = filter.onchange = () => {
    stop();
    render();
  };
  $("reloadVoices").onclick = load;

  /* Add a voice by ID or recording */
  function mode(sample) {
    const gemini = provider === "Gemini";
    cloning = sample;
    $("bySample").setAttribute("aria-pressed", sample);
    $("byId").setAttribute("aria-pressed", !sample);
    $("idField").hidden = $("customVoice").disabled = sample;
    $("sampleFields").hidden = !sample;
    for (const input of $("sampleFields").querySelectorAll("input"))
      input.disabled = !sample;
    $("consentField").hidden = !gemini;
    $("consentFile").disabled = !gemini || !sample;
    $("createVoice").textContent = sample ? "Clone voice" : "Use voice";
    $("cloneStatus").textContent = "";
    $(sample ? "cloneName" : "customVoice").focus();
  }
  $("bySample").onclick = () => mode(true);
  $("byId").onclick = () => mode(false);
  $("addVoice").onclick = () => {
    const gemini = provider === "Gemini";
    stop();
    form.reset();
    $("customVoice").pattern = gemini ? "[\\w\\-]{2,80}" : "[\\w\\-]{8,80}";
    $("clipHint").textContent = gemini
      ? "10–30 seconds of speech · WAV, up to 10 MB"
      : "English recording · WAV or MP3, up to 10 MB";
    $("cloneFile").accept = gemini ? ".wav" : ".wav,.mp3";
    $("uploadNotice").textContent =
      "Cloning uploads audio to " +
      provider +
      " and creates a voice on your account immediately, even if you don’t save this character. Charges may apply.";
    $("browseVoices").hidden = $("voiceServices").hidden = true;
    form.hidden = false;
    mode(false);
  };
  $("backVoices").onclick = () => {
    form.hidden = true;
    $("browseVoices").hidden = $("voiceServices").hidden = false;
    search.focus();
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const p = provider,
      gemini = p === "Gemini",
      mine = session;
    const id = $("customVoice").value;
    if (!cloning)
      return choose({ provider: p, id, name: items.get(id)?.name || id });
    const name = $("cloneName").value.trim(),
      file = $("cloneFile").files[0],
      consent = gemini ? $("consentFile").files[0] : null;
    const note = $("cloneStatus");
    if (
      !name ||
      [file, consent]
        .filter(Boolean)
        .some(
          (f) =>
            !f.size ||
            f.size > 10 * 1024 ** 2 ||
            !(gemini ? /\.wav$/i : /\.(wav|mp3)$/i).test(f.name),
        )
    ) {
      note.textContent = "Check the name, file type and recording size.";
      return;
    }
    creating = form.inert = true;
    note.textContent = "Creating voice…";
    try {
      const v = await window.zw.ask("voices", {
        provider: p,
        draftKey: draftKey(p),
        clone: {
          name,
          consent: $("cloneConsent").checked,
          format: file.name.split(".").pop().toLowerCase(),
          audio: await file.arrayBuffer(),
          recording: await consent?.arrayBuffer(),
        },
      });
      if (mine !== session) return;
      if (v.verification)
        note.textContent =
          "Voice created. Verify it in ElevenLabs before selecting it.";
      else choose({ provider: p, id: v.id, name: v.name });
    } catch {
      note.textContent =
        "Couldn’t confirm creation. Check your " +
        p +
        " account before trying again.";
    } finally {
      creating = form.inert = false;
    }
  };

  return {
    get creating() {
      return creating;
    },
    open(value) {
      voice = value;
      status.textContent = "";
      section.hidden = false;
      collapse();
      drawCard();
    },
    close() {
      stop();
      collapse();
      section.hidden = true;
    },
  };
}
