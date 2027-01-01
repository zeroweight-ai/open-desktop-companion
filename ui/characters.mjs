import { paint } from "./colors.mjs";
import profiles from "../desktop/characters.cjs";
import { readOac } from "@vtubify/format";
import { unzipSync } from "fflate";
import { idles } from "./idles.mjs";
import { voiceSection } from "./voices.mjs";
import { growing } from "./growing.mjs";
import { confirmAction } from "./confirm.mjs";
import { voiceDefaults } from "./providers.mjs";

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

export function characterEditor({
  audio,
  providers,
  hasKey,
  draftKey,
  setKey,
  error,
  changed,
  save,
}) {
  const form = $("profileForm"),
    file = $("profileFile"),
    notes = [$("profilePrompt"), $("profileKnowledge")].map(growing);
  let settings,
    uploads,
    id,
    draft,
    bytes,
    dirty = false,
    revision = 0;
  const idle = $("profileIdle");
  for (const [key, { name }] of Object.entries(idles))
    idle.add(new Option(name, key));
  const describeIdle = () =>
    ($("idleAbout").textContent = idles[idle.value]?.about || "");
  idle.onchange = describeIdle;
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
      row.dataset.id = key;
      paint(img, key).src = profiles.portrait(key, p);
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
  const voices = voiceSection({
    audio,
    providers,
    hasKey,
    draftKey,
    setKey(p, key) {
      setKey(p, key);
      dirty = true;
    },
    defaults: () =>
      profiles.defaultVoice(settings, id) || {
        provider: settings.tts,
        id: settings.voices[settings.tts] || voiceDefaults[settings.tts],
      },
    select(voice) {
      draft.voice = voice;
      dirty = true;
    },
  });
  function edit(key) {
    revision++;
    form.reset();
    id = key || crypto.randomUUID();
    draft = { ...settings.characters[id] };
    bytes = undefined;
    dirty = false;
    $("profileTitle").textContent = draft.name || "New character";
    $("profileName").value = draft.name || "";
    $("profilePrompt").value = draft.prompt || "";
    $("profileKnowledge").value = draft.knowledge || "";
    idle.value = profiles.idle(id, draft);
    $("profileReach").value = profiles.reach(id, draft);
    describeIdle();
    paint($("profileCover"), id).src = key
      ? profiles.portrait(id, draft)
      : "mark.png";
    $("profileFilename").textContent =
      draft.filename || (key ? "Built in" : "Choose an .oac file up to 100 MB");
    $("makeAvatar").hidden = !!key;
    $("applyProfile").disabled = false;
    form.hidden = false;
    voices.open(draft.voice);
    changed();
    for (const note of notes) note.collapse();
    $("profileTitle").focus();
  }
  $("addCharacter").onclick = () => edit();
  $("makeAvatar").onclick = (event) => {
    event.preventDefault();
    window.zw.send("link", "https://app.vtubify.com");
  };
  file.onchange = async () => {
    const selected = file.files[0];
    if (!selected) return;
    const attempt = ++revision;
    $("applyProfile").disabled = true;
    error("");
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
  function close() {
    if (form.hidden) return;
    const row = id;
    revision++;
    dirty = false;
    bytes = draft = undefined;
    form.reset();
    form.hidden = true;
    voices.close();
    changed();
    $("characterList").querySelector(`[data-id="${row}"]`)?.focus();
  }
  // Resolves to false when the user wants to keep editing.
  async function leave() {
    if (voices.creating) {
      error("Your voice is still being created. This takes a moment.");
      return false;
    }
    if (
      dirty &&
      !(await confirmAction(
        "Discard changes to " +
          ($("profileName").value.trim() || "this character") +
          "?",
        "Your edits haven’t been saved.",
        "Discard changes",
      ))
    )
      return false;
    close();
    return true;
  }
  form.addEventListener("input", () => {
    dirty = true;
    error("");
  });
  $("cancelProfile").onclick = leave;
  form.onsubmit = async (e) => {
    e.preventDefault();
    if ($("applyProfile").disabled || voices.creating) return;
    const fail = (text, field) => {
      error(text);
      field.focus();
    };
    const name = $("profileName").value.trim();
    if (!settings.characters[id] && !bytes)
      return fail("Choose an .oac avatar file.", file);
    if (!name) return fail("Enter a name.", $("profileName"));
    settings.characters[id] = {
      ...draft,
      name,
      prompt: $("profilePrompt").value.trim(),
      knowledge: $("profileKnowledge").value.trim(),
      idle: idle.value,
      reach: $("profileReach").value,
    };
    if (bytes) uploads[id] = bytes;
    draw($("character").value);
    if (!(await save())) return;
    uploads = {};
    close();
  };
  return {
    get editing() {
      return !form.hidden;
    },
    open(edit) {
      settings = edit;
      uploads = {};
      draw(edit.character);
    },
    uploads: () => uploads,
    leave,
    hide: close,
    close() {
      close();
      uploads = settings = undefined;
    },
  };
}
