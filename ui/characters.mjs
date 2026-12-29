import profiles from "../desktop/characters.cjs";
import { readOac } from "@vtubify/format";
import { unzipSync } from "fflate";
import { chooseVoice } from "./voices.mjs";

const $ = (id) => document.getElementById(id);
async function inspect(file) {
  if (!/\.oac$/i.test(file.name) || !file.size || file.size > 100 * 1024 ** 2)
    throw Error();
  const bytes = await file.arrayBuffer();
  const data = new Uint8Array(bytes);
  // Check the archive's expanded size before the format reader inflates it.
  let size = 0;
  unzipSync(data, {
    filter: (entry) => {
      size += entry.originalSize;
      if (size > 256 * 1024 ** 2) throw Error();
      return false;
    },
  });
  const { model, files } = readOac(data);
  let cover;
  if (files["thumbnail.png"]) {
    const bitmap = await createImageBitmap(
      new Blob([files["thumbnail.png"]], { type: "image/png" }),
    );
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 144;
    const side = Math.min(bitmap.width, bitmap.height);
    canvas
      .getContext("2d")
      .drawImage(
        bitmap,
        (bitmap.width - side) / 2,
        0,
        side,
        side,
        0,
        0,
        144,
        144,
      );
    bitmap.close();
    cover = canvas.toDataURL("image/webp", 0.85);
  }
  return { bytes, cover, name: model.meta.name || file.name.slice(0, -4) };
}

export function characterEditor({ audio, providers, hasKey, draftKey }) {
  const dialog = $("profileDialog"),
    form = $("profileForm"),
    file = $("profileFile"),
    provider = $("profileProvider"),
    voice = $("profileVoice"),
    error = $("profileError");
  let settings,
    uploads,
    id,
    draft,
    bytes,
    revision = 0;
  function draw(selected) {
    const list = $("characterList"),
      select = $("character");
    list.replaceChildren();
    select.replaceChildren();
    for (const [key, p] of Object.entries(settings.characters)) {
      select.add(new Option(p.name, key));
      const row = document.createElement("button"),
        img = new Image(),
        info = document.createElement("span"),
        detail = document.createElement("small");
      row.type = "button";
      img.src = profiles.portrait(key, p);
      img.alt = "";
      detail.textContent = p.voice
        ? p.voice.provider + " · " + p.voice.name
        : "Default voice";
      info.append(p.name, detail);
      row.append(img, info);
      row.onclick = () => edit(key);
      list.append(row);
    }
    select.value = selected;
  }
  function drawVoice() {
    const p = provider.value;
    voice.hidden = !p;
    voice.disabled = !p || !hasKey(p);
    voice.textContent = voice.disabled
      ? "Add a " + p + " key in API keys"
      : draft.voice?.name || "Choose voice";
  }
  provider.replaceChildren(
    new Option("Use default voice", ""),
    ...providers.map((p) => new Option(p, p)),
  );
  provider.onchange = () => {
    delete draft.voice;
    drawVoice();
  };
  voice.onclick = () => {
    const p = provider.value;
    chooseVoice(
      audio,
      p,
      draftKey(p),
      draft.voice?.id || settings.voices[p],
      ({ id, name }) => {
        draft.voice = { provider: p, id, name };
        drawVoice();
      },
    );
  };
  function edit(key) {
    revision++;
    form.reset();
    id = key || crypto.randomUUID();
    draft = { ...settings.characters[id] };
    bytes = undefined;
    error.textContent = "";
    $("profileTitle").textContent = key ? "Edit character" : "New character";
    $("profileName").value = draft.name || "";
    $("profilePrompt").value = draft.prompt || "";
    $("profileKnowledge").value = draft.knowledge || "";
    $("profileCover").src = key ? profiles.portrait(id, draft) : "mark.png";
    $("profileFilename").textContent =
      draft.filename ||
      (key ? "Built-in avatar" : "Choose an OAC file up to 100 MB");
    provider.value = draft.voice?.provider || "";
    drawVoice();
    $("applyProfile").disabled = false;
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  $("addCharacter").onclick = () => edit();
  file.onchange = async () => {
    const selected = file.files[0];
    if (!selected) return;
    const attempt = ++revision;
    $("applyProfile").disabled = true;
    error.textContent = "";
    $("profileFilename").textContent = "Checking avatar…";
    try {
      const preview = await inspect(selected);
      if (attempt !== revision) return;
      bytes = preview.bytes;
      draft.avatar = crypto.randomUUID();
      draft.filename = selected.name;
      draft.cover = preview.cover;
      $("profileCover").src = profiles.portrait(id, draft);
      $("profileFilename").textContent = selected.name;
      if (!$("profileName").value.trim())
        $("profileName").value = String(preview.name).slice(0, 60);
    } catch {
      if (attempt !== revision) return;
      file.value = "";
      $("profileFilename").textContent =
        "Choose a valid .oac avatar up to 100 MB.";
    } finally {
      if (attempt === revision) $("applyProfile").disabled = false;
    }
  };
  $("cancelProfile").onclick = () => dialog.close();
  dialog.onclose = () => {
    if (dialog.open) return;
    revision++;
    bytes = draft = undefined;
    form.reset();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    if ($("applyProfile").disabled) return;
    const name = $("profileName").value.trim();
    if (!name) return (error.textContent = "Enter a character name.");
    if (!settings.characters[id] && !bytes)
      return (error.textContent = "Choose a valid .oac avatar first.");
    if (provider.value && !draft.voice)
      return (error.textContent = "Choose a voice or use the default voice.");
    settings.characters[id] = {
      ...draft,
      name,
      prompt: $("profilePrompt").value.trim(),
      knowledge: $("profileKnowledge").value.trim(),
    };
    if (bytes) uploads[id] = bytes;
    draw($("character").value);
    dialog.close();
  };
  return {
    open(edit) {
      settings = edit;
      uploads = {};
      draw(edit.character);
    },
    uploads: () => uploads,
    close() {
      dialog.close();
      uploads = settings = undefined;
    },
  };
}
