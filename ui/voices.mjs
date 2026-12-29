const $ = (id) => document.getElementById(id);
const builtins = {
  Gemini:
    "Kore Puck Charon Zephyr Fenrir Leda Orus Aoede Callirrhoe Autonoe Enceladus Iapetus Umbriel Algieba Despina Erinome Algenib Rasalgethi Laomedeia Achernar Alnilam Schedar Gacrux Pulcherrima Achird Zubenelgenubi Vindemiatrix Sadachbia Sadaltager Sulafat"
      .split(" ")
      .map((name) => ({ name, id: name })),
  Deepgram:
    "Thalia Helena Apollo Arcas Aries Amalthea Andromeda Asteria Athena Atlas Aurora Callista Cora Cordelia Delia Draco Electra Harmonia Hera Hermes Hyperion Iris Janus Juno Jupiter Luna Mars Minerva Neptune Odysseus Ophelia Orion Orpheus Pandora Phoebe Pluto Saturn Selene Theia Vesta Zeus"
      .split(" ")
      .map((name) => ({ name, id: "aura-2-" + name.toLowerCase() + "-en" })),
};
export function chooseVoice(audio, provider, draftKey, current, select) {
  const dialog = $("voicePicker"),
    search = $("voiceSearch"),
    filter = $("voiceFilter"),
    form = $("newVoice");
  const gemini = provider === "Gemini",
    remote = provider !== "Deepgram";
  const items = new Map((builtins[provider] || []).map((v) => [v.id, v]));
  const ask = (options) =>
    window.zw.ask("voices", { provider, draftKey, ...options });
  let loading = false,
    failed = false,
    cloning = false;
  const active = () => dialog.open && dialog.onclose === cleanup;
  const status = $("previewStatus");
  let preview, previewButton;
  function updateButton(button, v) {
    const playing = preview?.id === v.id;
    if (playing) previewButton = button;
    button.dataset.playing = playing;
    button.title = (playing ? "Stop preview of " : "Play preview of ") + v.name;
    button.setAttribute("aria-label", button.title);
  }
  function stopPreview() {
    if (preview) audio.stopOutput();
    status.textContent = "";
  }
  function play(v, button) {
    const same = preview?.id === v.id;
    stopPreview();
    if (same) return;
    preview = v;
    updateButton(button, v);
    try {
      audio.testVoice(
        {
          tts: provider,
          method: "key",
          voices: { [provider]: v.id },
          testKey: draftKey,
        },
        (phase, detail) => {
          if (preview !== v || phase === "playing") return;
          preview = undefined;
          updateButton(previewButton, v);
          status.textContent = detail || "";
        },
      );
    } catch {
      stopPreview();
      preview = undefined;
      updateButton(button, v);
      status.textContent = "Could not start playback. Check your audio output.";
    }
  }
  function cleanup() {
    if (dialog.open) return;
    stopPreview();
    dialog.oncancel = null;
    form.reset();
    for (const id of [
      "dismissVoice",
      "addVoice",
      "backVoices",
      "bySample",
      "byId",
      "reloadVoices",
    ])
      $(id).onclick = null;
    search.oninput = filter.onchange = form.onsubmit = dialog.onclose = null;
    $("voiceList").replaceChildren();
  }
  function choose(v) {
    stopPreview();
    select(v);
    dialog.close();
  }
  function render() {
    const query = search.value.trim().toLowerCase();
    const list = $("voiceList");
    list.setAttribute("aria-busy", loading);
    list.replaceChildren();
    for (const v of items.values()) {
      const type = v.custom ? "custom" : "system";
      if (filter.value !== "all" && filter.value !== type) continue;
      if (![v.name, v.detail, v.id].join(" ").toLowerCase().includes(query))
        continue;
      const row = $("voiceRow").content.firstElementChild.cloneNode(true);
      const choice = row.querySelector(".voiceChoice");
      const button = row.querySelector(".voicePreview");
      updateButton(button, v);
      button.onclick = () => play(v, button);
      choice.setAttribute("aria-pressed", v.id === current);
      choice.title = v.id;
      choice.querySelector("span").textContent = v.name;
      choice.querySelector("small").textContent = [
        v.custom ? "Custom" : "System",
        v.detail,
      ]
        .filter(Boolean)
        .join(" · ");
      choice.onclick = () => choose(v);
      if (v.id === current) list.prepend(row);
      else list.append(row);
    }
    $("voiceStatus").textContent = failed
      ? "Couldn’t load the full library. Check your key and voice permissions."
      : loading || list.childElementCount
        ? ""
        : "No matching voices.";
    $("reloadVoices").hidden = !failed;
  }
  async function load() {
    loading = true;
    failed = false;
    render();
    try {
      let cursor;
      const seen = new Set();
      do {
        const page = await ask({ cursor });
        if (!active()) return;
        for (const v of page.items) items.set(v.id, v);
        cursor = page.cursor;
        if (seen.has(cursor)) throw Error();
        seen.add(cursor);
        if (cursor) render();
      } while (cursor);
    } catch {
      failed = true;
    }
    loading = false;
    if (active()) render();
  }
  function mode(sample) {
    cloning = sample;
    $("bySample").setAttribute("aria-pressed", sample);
    $("byId").setAttribute("aria-pressed", !sample);
    $("idField").hidden = $("customVoice").disabled = sample;
    $("sampleFields").hidden = !sample;
    for (const input of $("sampleFields").querySelectorAll("input"))
      input.disabled = !sample;
    $("consentField").hidden = !gemini;
    $("consentFile").disabled = !gemini || !sample;
    $("createVoice").textContent = sample ? "Clone & select" : "Use voice";
    $("cloneStatus").textContent = "";
    $(sample ? "cloneName" : "customVoice").focus();
  }
  $("bySample").onclick = () => mode(true);
  $("byId").onclick = () => mode(false);
  $("addVoice").onclick = () => {
    stopPreview();
    $("browseVoices").hidden = true;
    form.hidden = false;
    mode(false);
  };
  $("backVoices").onclick = () => {
    form.hidden = true;
    $("browseVoices").hidden = false;
    search.focus();
  };
  $("customVoice").pattern = gemini ? "[\\w\\-]{2,80}" : "[\\w\\-]{8,80}";
  $("clipHint").textContent = gemini
    ? "10–30 seconds of speech · WAV, up to 10 MB"
    : "English recording · WAV or MP3, up to 10 MB";
  $("cloneFile").accept = gemini ? ".wav" : ".wav,.mp3";
  $("uploadNotice").textContent =
    "Cloning uploads audio to " +
    provider +
    " and creates a voice on your account immediately, even if you cancel Settings. Charges may apply.";
  form.onsubmit = async (e) => {
    e.preventDefault();
    const id = $("customVoice").value;
    if (!cloning) return choose(items.get(id) || { id, name: id });
    const name = $("cloneName").value.trim(),
      file = $("cloneFile").files[0],
      consent = gemini ? $("consentFile").files[0] : null;
    const status = $("cloneStatus");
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
      status.textContent = "Check the name, file type and recording size.";
      return;
    }
    const controls = [...form.elements, $("dismissVoice")].filter(
      (el) => !el.disabled,
    );
    controls.forEach((el) => (el.disabled = true));
    status.textContent = "Creating voice…";
    try {
      const v = await ask({
        clone: {
          name,
          consent: $("cloneConsent").checked,
          format: file.name.split(".").pop().toLowerCase(),
          audio: await file.arrayBuffer(),
          recording: await consent?.arrayBuffer(),
        },
      });
      if (!active()) return;
      if (v.verification)
        status.textContent =
          "Voice created. Verify it in ElevenLabs before selecting it.";
      else choose(v);
    } catch {
      status.textContent =
        "Couldn’t confirm creation. Check your provider account and cloning permissions before retrying.";
    } finally {
      controls.forEach((el) => (el.disabled = false));
    }
  };
  dialog.oncancel = (e) => {
    if ($("dismissVoice").disabled) e.preventDefault();
  };
  dialog.onclose = cleanup;
  $("dismissVoice").onclick = () => {
    stopPreview();
    dialog.close();
  };
  $("voiceTitle").textContent = provider + " voices";
  $("browseVoices").hidden = false;
  form.hidden = true;
  filter.value = "all";
  filter.hidden = $("addVoice").hidden = !remote;
  $("voiceTools").hidden = !remote;
  search.value = "";
  status.textContent = "";
  search.oninput = filter.onchange = () => {
    stopPreview();
    render();
  };
  $("reloadVoices").onclick = load;
  dialog.showModal();
  if (remote) load();
  else render();
}
