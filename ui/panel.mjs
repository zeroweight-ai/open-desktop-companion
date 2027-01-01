import { paint } from "./colors.mjs";
import { languagePicker } from "./languages.mjs";
import { languages, spoken, unheard } from "../desktop/languages.cjs";
import { styleFor } from "./reactions.mjs";
import { needsFrame, RecentViews } from "./vision.mjs";
import { renderMarkdown } from "./markdown.mjs";
import { attachments, dropZone } from "./attachments.mjs";
import profiles from "../desktop/characters.cjs";
import chats from "../desktop/chats.cjs";
import { sidebar, confirmDelete } from "./sidebar.mjs";
import { onboarding } from "./onboarding.mjs";
import { tour } from "./tour.mjs";
import { bondView } from "./bond.mjs";
import bonds from "../desktop/bonds.cjs";
import { activityView } from "./activity.mjs";
import { Conversation, fileText } from "./core.mjs";
import { AudioSession, captureNode } from "./audio.mjs";
const $ = (id) => document.getElementById(id),
  bridge = window.zw;
// macOS draws its window buttons over the page. Leave them a strip.
document.documentElement.classList.toggle(
  "mac",
  navigator.userAgent.includes("Macintosh"),
);
const state = await bridge.ask("init");
import { setup } from "./settings.mjs";
const c = new Conversation();
state.settings.llm ??= "OpenAI";
state.settings.methods ??= {};
state.settings.expression ??= "1";

let avatarVisible = state.avatarVisible;
let s = state.settings,
  mode = "text",
  mouth = 0,
  motionFrame,
  lips,
  cue,
  speakTurn = false,
  voiceEnd,
  listening = false,
  micStatus = "",
  vision,
  epoch = 0,
  visual = false,
  streamNode,
  toolName,
  caption = "";
const input = $("input"),
  log = $("log");
const uploads = attachments(
  input,
  [
    [$("files"), $("attach")],
    [$("anyFiles"), $("attachFile")],
  ],
  $("attachments"),
  notice,
  (file) => ({
    path: bridge.path(file),
    tasks: s.hermes !== false,
    async transcribe(name, bytes) {
      if (!prefs.ready("asr"))
        throw Error(
          "Connect a listening service in Settings to add recordings.",
        );
      const result = await bridge.ask("transcribe", { name, bytes });
      if (!result?.text) throw Error(result?.error || "Couldn’t read " + name);
      return result.text;
    },
  }),
);
dropZone(document.body, (files) => {
  if (mode === "talk") switchMode("text");
  uploads.add(files);
});
// Keep only the latest turn's attachments for retries, outside persisted rows.
let lastUpload;
log.onclick = (event) => {
  const link = event.target.closest("a");
  if (link) {
    event.preventDefault();
    if (link.dataset.file) bridge.send("file", link.dataset.file);
    else bridge.send("link", link.href);
  }
};
const privateBook = () => chats.initialize({}, s.character);
let book = s.incognito ? privateBook() : state;
let current = chats.activeChat(book);
const drafts = new Map();
const characterName = (id) => s.characters[id].name;
const speechSettings = () => profiles.speech(s, current.character);
const name = () => characterName(current.character);
const fixes = {
  llm: ["Reconnect", () => need("llm", { retry: true })],
  tts: ["Fix voice", () => need("tts", { retry: true })],
  asr: ["Fix voice", () => need("asr", { retry: true })],
  microphone: [
    "Open system settings",
    () => bridge.send("privacy", "microphone"),
  ],
  camera: ["Open system settings", () => bridge.send("privacy", "camera")],
  screen: ["Open system settings", () => bridge.send("privacy", "screen")],
  retry: ["Try again", () => retry()],
};
// Every problem the user can solve arrives with the button that solves it.
function notice(text, fix) {
  $("notice").replaceChildren();
  if (!text) return;
  $("notice").append(text);
  if (fixes[fix]) {
    const [title, run] = fixes[fix];
    $("notice").append(
      button(title, () => {
        notice("");
        run();
      }),
    );
  }
  if (document.body.dataset.layout === "input") bridge.send("layout", "small");
}
const pressed = (id, value) => $(id).setAttribute("aria-pressed", !!value);
const image = (character = current.character) =>
  profiles.portrait(character, s.characters[character]);
function button(label, fn) {
  const b = document.createElement("button");
  b.textContent = label;
  b.onclick = fn;
  return b;
}
function status() {
  markSpeaking();
  $("micLabel").textContent = listening
    ? "Listening. Tap to stop"
    : "Tap to stop";
  const text = listening
    ? micStatus || "Listening…"
    : audio.speaking
      ? "Speaking…"
      : c.active
        ? toolName || "Thinking…"
        : "";
  // This runs on every spoken frame, so leave unchanged text alone.
  if ($("status").textContent !== text) $("status").textContent = text;
  bridge.send("pose", {
    mouth,
    listening,
    motion: motionFrame,
    lips,
    cue,
    upset: upsetNow(),
    thinking: !!c.active && !audio.speaking,
  });
}
// A real hurt stays on the face, softening through the day.
function upsetNow() {
  const upset = !s.incognito && bonds.upset(state.bonds[current.character]);
  if (!upset) return;
  const age = (Date.now() - upset.at) / 86400000;
  return {
    emotion: upset.emotion,
    strength: Math.min(1, Number(s.expression)) * (1 - 0.5 * age),
  };
}
const audio = new AudioSession({
  settings: () => ({
    ...speechSettings(),
    language: spoken(current, s.asr),
  }),
  notice,
  submit,
  stop,
  busy: () => !!c.active,
  live: (t) => ($("live").textContent = t),
  react: (value) => {
    cue = value && {
      ...value,
      id: crypto.randomUUID(),
      strength: Number(s.expression) * (value.strength ?? 1),
    };
    status();
  },
  failed: () => (speakTurn = false),
  mark: (k, origin = voiceEnd) => {
    c.mark(k);
    if (origin && k === "playback") {
      const metric = "voice-end-to-" + k;
      performance.clearMeasures(metric);
      performance.measure(metric, { start: origin });
      voiceEnd = null;
    }
  },
  caption: (word) => {
    caption = word ? (caption + word).slice(-68) : "";
    $("hint").textContent = caption;
  },
  motionEnabled: () => avatarVisible,
  motionStyle: (cue) => styleFor(cue, Number(s.expression)),
  pose: (n, frame, shape) => {
    motionFrame = frame;
    lips = shape;
    mouth = n;
    status();
  },
  micState: (state) => {
    micStatus = {
      connecting: "Connecting…",
      reconnecting: "Reconnecting…",
      idle: "Listening…",
      connected: "Listening…",
    }[state];
    bridge.send("micState", state);
    status();
  },
  listening: (on) => {
    micStatus = on ? "Starting microphone…" : "";
    listening = on;
    pressed("hands", on);
    label("hands", "Stop and type");
    // Talk needs a microphone, so go back to typing whenever it closes.
    if (!on && mode === "talk") switchMode("text");
    status();
  },
  draft: (text) => {
    const row = document.createElement("div");
    row.append(
      "Not sent: " + text,
      button("Edit", () => {
        if (input.value.trim()) {
          notice("Finish or clear your typed draft first.");
          return;
        }
        switchMode("text");
        input.value = text;
        input.focus();
        row.remove();
      }),
      button("Discard", () => row.remove()),
    );
    $("drafts").append(row);
  },
});
const relationship = bondView({
  name,
  image,
  send: (kind, value) => bridge.send(kind, value),
});
function showBond() {
  $("bond").hidden = !!s.incognito;
  if (s.incognito) $("bondCard").hidePopover();
  relationship.show(current.character, state.bonds[current.character]);
  status();
}
function save(chat = current, deleted) {
  const patch = { chat, activeId: current.id, deleted };
  chats.update(book, patch, s.characters);
  if (!s.incognito) bridge.send("chat", patch);
  historyPanel.update(book);
}
function rememberDraft() {
  const voiceDrafts = [...$("drafts").children];
  if (input.value || voiceDrafts.length || lastUpload)
    drafts.set(current.id, {
      text: input.value,
      items: uploads.items,
      voiceDrafts,
      lastUpload,
    });
  else drafts.delete(current.id);
}
function activate(chat, deleted) {
  current = chat;
  delete chat.unread;
  c.session = chat.id;
  c.character = chat.character;
  c.rows = chat.rows;
  const draft = drafts.get(chat.id);
  input.value = draft?.text || "";
  uploads.restore(draft?.items || []);
  $("drafts").replaceChildren(...(draft?.voiceDrafts || []));
  lastUpload = draft?.lastUpload;
  drafts.delete(chat.id);
  notice("");
  if (s.incognito) bridge.send("privateCharacter", chat.character);
  save(chat, deleted);
  language.draw();
  render();
  if (mode === "text") input.focus();
}
function leaveChat() {
  audio.closeMic();
  cameraOff(false);
  stop();
  rememberDraft();
}
// A character wrote first. Their message joins their latest chat.
function receiveReach({ character, chat: id, text, at, seen }) {
  if (s.incognito || c.active) return;
  const chat =
    book.chats.find((chat) => chat.id === id) || chats.newChat(character);
  chat.rows.push({
    turn: crypto.randomUUID(),
    role: "assistant",
    source: "text",
    text,
    character,
    at,
    reach: true,
  });
  chat.updated = at;
  if (!seen) chat.unread = true;
  save(chat);
  if (chat === current) render();
}
function markRead() {
  if (!current.unread) return;
  delete current.unread;
  save();
}
window.addEventListener("focus", markRead);
function selectChat(chat) {
  if (current === chat) return;
  leaveChat();
  activate(chat);
}
function removeChat(chat) {
  if (chat === current) {
    leaveChat();
    drafts.delete(chat.id);
    activate(
      book.chats.find((item) => item !== chat) || chats.newChat(s.character),
      chat.id,
    );
  } else {
    drafts.delete(chat.id);
    save(current, chat.id);
  }
}
const historyPanel = sidebar({
  select: selectChat,
  defaultCharacter: () => s.character,
  characterName,
  image,
  characters: () => s.characters,
  create: (character) => selectChat(chats.newChat(character)),
  rename(chat, title) {
    chat.title = title;
    save(chat);
  },
  remove: removeChat,
});
function messageAction(title, path, onClick) {
  const action = button("", onClick);
  action.title = title;
  action.setAttribute("aria-label", title);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const shape = document.createElementNS(svg.namespaceURI, "path");
  shape.setAttribute("d", path);
  svg.append(shape);
  action.append(svg);
  return action;
}
// While a message is being spoken, its Read aloud button stops it instead.
const speakers = new Map();
function markSpeaking() {
  const row = audio.out?.row;
  for (const [m, action] of speakers) {
    const on = !!row && (row.of || row) === m;
    if (action.classList.contains("stop") === on) continue;
    action.classList.toggle("stop", on);
    action.title = on ? "Stop speaking" : "Read aloud";
    action.setAttribute("aria-label", action.title);
    action
      .querySelector("path")
      .setAttribute("d", on ? stopShape : speakerShape);
  }
}
const stopShape = "M5 5h14v14H5z",
  speakerShape =
    "M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14";
function item(m, last) {
  const el = document.createElement("article");
  el.className = m.role;
  const title = document.createElement("small");
  title.textContent = [
    m.role === "assistant" && characterName(m.character ?? current.character),
    m.role === "user" && m.source === "voice" && "Spoken",
    m.frameSource && "with " + m.frameSource + " picture",
    m.interrupted && "(stopped)",
  ]
    .filter(Boolean)
    .join(" ");
  const body = document.createElement("div");
  body.innerHTML = renderMarkdown(m.text);
  if (m === c.active) el.hidden = !m.text;
  if (lastUpload && m.role === "user" && m.turn === lastUpload.turn) {
    for (const { id, url } of lastUpload.items) {
      if (!url) continue;
      const preview = new Image();
      preview.src = url;
      preview.alt = preview.title = "Image #" + id;
      body.append(preview);
    }
  }
  if (m.files?.length) {
    const names = document.createElement("p");
    names.className = "files";
    for (const name of m.files) {
      const file = document.createElement("span");
      file.textContent = name;
      names.append(file);
    }
    body.append(names);
  }
  if (m.role === "assistant") {
    const portrait = new Image();
    paint(portrait, m.character ?? current.character).src = image(m.character);
    portrait.alt = "";
    title.prepend(portrait);
  }
  el.append(title, body);
  if (m === c.active) streamNode = body;
  else if (m.role === "assistant" && !c.active) {
    const speak = messageAction("Read aloud", speakerShape, () => {
      if (speak.classList.contains("stop")) return stop();
      if (!prefs.ready("tts")) return need("tts", { then: () => readAloud(m) });
      readAloud(m);
    });
    speakers.set(m, speak);
    el.append(
      messageAction(
        "Copy message",
        "M9 9h11v12H9zM15 6V3H4v12h2",
        async (event) => {
          const action = event.currentTarget;
          try {
            await navigator.clipboard.writeText(m.text);
            const shape = action.querySelector("path");
            const original = shape.getAttribute("d");
            action.disabled = true;
            shape.setAttribute("d", "M4 12l5 5L20 6");
            setTimeout(() => {
              shape.setAttribute("d", original);
              action.disabled = false;
            }, 1200);
          } catch {
            notice("Couldn’t copy this message.");
          }
        },
      ),
      speak,
    );
  }
  if (
    last &&
    !m.reach &&
    !c.active &&
    !c.rows.some(
      (row) =>
        row.turn === m.turn &&
        (row.hasImages || row.files) &&
        row.turn !== lastUpload?.turn,
    )
  )
    el.append(messageAction("Try again", "M4 10a8 8 0 1 1 1 7M4 4v6h6", retry));
  log.append(el);
  if (m.activity)
    log.append(activityView(m.activity, m.activity === c.activity));
}
function readAloud(m) {
  voiceEnd = null;
  audio.begin();
  audio.reply({ ...m, of: m }, true);
  status();
}
function retry() {
  if (!prefs.ready("llm")) return need("llm", { then: retry });
  const q = c.retryQuestion();
  if (q)
    submit(
      q.text,
      q.source,
      true,
      undefined,
      lastUpload && lastUpload.turn === q.turn ? lastUpload.items : [],
    );
}
const starters = [
  "What can you help me with?",
  "Help me plan my day",
  "Tell me something interesting",
];
function render(scroll = true) {
  log.replaceChildren();
  speakers.clear();

  input.placeholder = "Message " + name() + "…";
  showBond();
  $("private").hidden = !s.incognito;
  if (!c.rows.length) {
    const div = document.createElement("div");
    div.className = "welcome";
    const img = new Image();
    img.src = image();
    img.alt = "";
    const title = document.createElement("h2");
    // Only the model speaks for a character, so this is the app's own label.
    title.textContent = "Chat with " + name();
    div.append(img, title);
    if (prefs.ready("llm")) {
      const list = document.createElement("div");
      list.className = "starters";
      for (const text of starters)
        list.append(button(text, () => submit(text, "text")));
      div.append(list);
    } else {
      const p = document.createElement("p");
      p.textContent = "One quick setup and we can start chatting.";
      const connect = button("Set up " + name(), () =>
        flow.needed() ? flow.start() : need("llm"),
      );
      connect.className = "primary";
      div.append(p, connect);
    }
    log.append(div);
  }
  c.rows.forEach((m, i) => item(m, i === c.rows.length - 1));
  if (c.active) {
    item(c.active);
    const row = document.createElement("div");
    row.className = "replying";
    const action = messageAction("Stop reply", stopShape, stop);
    action.className = "stop";
    row.append(action);
    log.append(row);
  }
  if (scroll) log.scrollTop = log.scrollHeight;
  status();
}
function stop() {
  speakTurn = false;
  cue = voiceEnd = null;
  toolName = "";
  c.stop();
  bridge.send("cancel");
  audio.stopOutput();
  visual = false;
  save();
  render();
}
let bufferedCount = 0;
const recentViews = new RecentViews((count) => {
  bufferedCount = count;
  updateSharing();
});
function updateSharing() {
  $("eyes").hidden = !vision && !bufferedCount;
  $("eyes").querySelector("video").hidden = $("off").hidden = !vision;
  $("forgetViews").hidden = !bufferedCount;
  $("sharing").textContent = vision
    ? "Sharing your " + (vision.screen ? "screen" : "camera")
    : "Recent pictures are kept for two minutes";
}
$("forgetViews").onclick = () => recentViews.clear();
function cameraOff(cancel = true, retain = false) {
  epoch++;
  vision?.stream?.getTracks().forEach((t) => t.stop());
  vision = null;
  if (!retain) recentViews.clear();
  else updateSharing();
  $("eyes").querySelector("video").srcObject = null;
  if (cancel && visual && (!retain || visual === "capturing")) stop();
}
let shareScreen = false,
  explained = false;
function share(screen) {
  shareScreen = screen;
  if (explained) return startSharing();
  $("visionTitle").textContent = screen
    ? "Share your screen with " + name() + "?"
    : "Turn on your camera for " + name() + "?";
  $("vision").showModal();
}
async function startSharing() {
  explained = true;
  $("vision").close();
  cameraOff();
  const screen = shareScreen;
  const v = (vision = { screen });
  updateSharing();
  try {
    let stream;
    if (screen) {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
    } else {
      if (!(await bridge.ask("permission", "camera"))) throw Error();
      if (v !== vision) return;
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 960 },
          height: { ideal: 720 },
          frameRate: { ideal: 8 },
        },
      });
    }
    if (v !== vision) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    v.stream = stream;
    stream.getVideoTracks()[0].onended = () => {
      if (v === vision) cameraOff(true, true);
    };
    const video = $("eyes").querySelector("video");
    video.srcObject = stream;
    await video.play();
    v.ready = true;
  } catch {
    if (v === vision) {
      cameraOff();
      notice(
        screen
          ? "Screen sharing didn’t start. If you didn’t cancel it, allow screen recording."
          : "ZeroWeight AI can’t use your camera. Allow it, then try again.",
        screen ? "screen" : "camera",
      );
    }
  }
}
async function frame() {
  const video = $("eyes").querySelector("video"),
    before = epoch;
  // Static shared windows may not produce another frame until pixels change.
  if (!vision.screen)
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        video.cancelVideoFrameCallback(handle);
        reject();
      }, 2000);
      const handle = video.requestVideoFrameCallback(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  if (
    before !== epoch ||
    video.readyState < 2 ||
    !video.videoWidth ||
    !vision?.stream?.active ||
    vision.stream.getVideoTracks()[0].muted
  )
    throw Error();
  const canvas = document.createElement("canvas");
  const scale = Math.min(
    1,
    (vision.screen ? 1568 : 960) /
      Math.max(video.videoWidth, video.videoHeight),
  );
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(
    (canvas.width * video.videoHeight) / video.videoWidth,
  );
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.78);
}
async function submit(text, source, retry = false, lastVoice, items = []) {
  const images = items.filter((item) => item.url),
    files = items.filter((item) => !item.url);
  if (!text.trim()) return;
  if (!prefs.ready("llm")) {
    if (source === "voice") audio.ui.draft(text);
    return need("llm", {
      then: source === "text" && input.value.trim() ? typed : undefined,
    });
  }
  const recalled = recentViews.recall(text, !!vision, items.length);
  if (!recalled && /^\/recall(?:\s|$)/i.test(text.trim()))
    return notice(
      items.length
        ? "Remove the attachments before using /recall."
        : "There’s no recent picture to look at.",
    );
  const capture = !recalled && vision && needsFrame(text, vision, items.length);
  if (capture && !vision.ready) {
    if (source === "voice") audio.ui.draft(text);
    return notice(
      "Your camera or screen is still starting. Send again in a moment.",
    );
  }
  if (images.length === 5 && capture)
    return notice("Five pictures is the limit. Remove one, or stop sharing.");
  if (source === "text" && !retry) {
    input.value = "";
    uploads.restore([]);
  }
  if (source === "text" || retry) audio.closeMic();
  cue = null;
  voiceEnd = lastVoice;
  speakTurn = avatarVisible && prefs.ready("tts");
  audio.stopOutput();
  toolName = "";
  const id = c.start(text, source, retry);
  current.updated = Date.now();
  lastUpload = items.length ? { turn: c.active.turn, items } : undefined;
  if (images.length) c.rows.at(-1).hasImages = true;
  if (files.length) {
    c.rows.at(-1).files = files.map((file) => file.name);
    c.files.set(c.active.turn, files);
  }
  bridge.send("cancel");
  notice("");
  save();
  render();
  visual = capture ? "capturing" : !!recalled;
  let photo = recalled?.url;
  if (capture) {
    try {
      photo = await frame();
    } catch {
      if (id === c.generation) {
        cameraOff();
        notice("Couldn’t get a picture. Start sharing again, then resend.");
      }
      return;
    }
  }
  if (id !== c.generation) return;
  if (vision) vision.lastVisual = !!capture;
  if (capture) {
    visual = true;
    recentViews.remember(photo, vision.screen);
  }
  if (photo) {
    const sourceName = (recalled ?? vision).screen ? "screen" : "camera";
    c.pendingFrame = recalled ? "earlier " + sourceName : sourceName;
  }
  bridge.send("agent", {
    id,
    source,
    character: name(),
    simulateTool: state.smoke && smokeStage === "typed",
    history: c.modelHistory(),
    chatId: c.session,
    frameSource: c.pendingFrame,
    frame: photo,
    images,
    files: files.map(fileText),
  });
}
function typed() {
  if (!uploads.busy && input.value.trim()) {
    if (!prefs.ready("llm")) return need("llm", { then: typed });
    submit(input.value.trim(), "text", false, undefined, uploads.items);
  }
}
$("send").onclick = typed;
input.onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    typed();
  }
};
function label(id, text) {
  $(id).title = text;
  $(id).setAttribute("aria-label", text);
}
function showLayout(value) {
  document.body.dataset.layout = value;
  historyPanel.layout();
  for (const option of document.querySelectorAll("#viewMenu [data-layout]"))
    option.setAttribute("aria-pressed", option.dataset.layout === value);
  tips.close();
  if (value === "input") {
    notice("");
    cameraOff();
    switchMode("text");
    bridge.send("draft", input.value);
  }
  log.scrollTop = log.scrollHeight;
}
for (const menu of document.querySelectorAll(".menu"))
  menu.addEventListener("click", (event) => {
    if (event.target.closest("button")) menu.hidePopover();
  });
for (const option of document.querySelectorAll("#viewMenu [data-layout]"))
  option.onclick = () => bridge.send("layout", option.dataset.layout);

function switchMode(next) {
  mode = next;
  $("attachments").hidden = mode === "talk";
  $("voice").hidden = mode === "text";
  document.body.dataset.mode = next;
  $("composer").hidden = mode === "talk";
  if (mode === "text") audio.closeMic();
  updateSpeaker();
}
function updateSpeaker() {
  $("speaker").setAttribute("aria-pressed", avatarVisible);
  document.body.classList.toggle("with-avatar", avatarVisible);
}
$("talk").onclick = startTalking;
function startTalking() {
  if (audio.mic) return;
  notice("");
  if (!prefs.ready("llm")) return need("llm", { then: startTalking });
  if (!prefs.ready("asr")) return need("asr", { then: startTalking });
  switchMode("talk");
  $("hands").focus();
  audio.listen();
  learnLanguage();
}
$("speaker").onclick = () => bridge.send("avatarVisible", !avatarVisible);
$("hands").onclick = () => {
  switchMode("text");
  input.focus();
};
const language = languagePicker({
  settings: () => s,
  chat: () => current,
  // The choice belongs to this chat. Auto-detect goes by the chat again.
  save(code) {
    if (code === "auto") {
      delete current.language;
      delete current.heard;
    } else current.language = code;
    save();
    audio.speak(spoken(current, s.asr));
    learnLanguage();
  },
});
// Reads the language from the chat with one small request. Listening starts
// without waiting for it, and switches over when the answer comes.
const learning = new WeakSet();
async function learnLanguage(chat = current) {
  const lines = unheard(chat);
  if (!lines || learning.has(chat) || !prefs.ready("llm")) return;
  learning.add(chat);
  const code = await bridge
    .ask("language", {
      codes: Object.keys(languages[s.asr] || {}),
      rows: chat.rows
        .filter((row) => row.text)
        .slice(-10)
        .map(({ role, text }) => ({ role, text: text.slice(0, 600) })),
    })
    .catch(() => undefined);
  learning.delete(chat);
  if (!code || chat.language || !book.chats.includes(chat)) return;
  chat.heard = { code, lines };
  save(chat);
  if (chat !== current) return;
  language.draw();
  audio.speak(spoken(chat, s.asr));
}
$("camera").onclick = () => share(false);
$("shareScreen").onclick = () => share(true);
$("startSharing").onclick = startSharing;
$("back").onclick = () => $("vision").close();
$("off").onclick = () => cameraOff(true, true);
const prefs = setup({
  state,
  audio,
  current: () => s,
  speechSettings,
  apply(next) {
    queueMicrotask(() => language.draw());
    const reset = !!s.incognito !== !!next.incognito;
    if (s.hermes !== next.hermes && c.active && !reset) stop();
    if (reset) {
      leaveChat();
      if (s.incognito) for (const chat of book.chats) drafts.delete(chat.id);
    }
    s = next;
    if (reset) {
      book = s.incognito ? privateBook() : state;
      activate(chats.activeChat(book));
    }
    historyPanel.update(book);
    notice("");
    switchMode(mode);
    render();
    input.focus();
  },
});
function quiet() {
  speakTurn = false;
  cue = null;
  status();
  audio.closeMic();
  cameraOff();
  audio.stopOutput();
  historyPanel.dismiss();
}
function settings(tab = "characters") {
  if (flow.open) return;
  tips.close();
  quiet();
  prefs.open(tab);
}
// Opens the one setup step that is missing, then picks up where the user was.
function need(role, options) {
  if (flow.open || $("prefs").open) return;
  tips.close();
  quiet();
  flow.require(role, options);
}
const tips = tour({ name, done: () => input.focus() });
const flow = onboarding({
  state,
  current: () => s,
  companion: () => current.character,
  speechSettings,
  ready: prefs.ready,
  characters: () => s.characters,
  characterName,
  image,
  pickCharacter(character) {
    s.character = character;
    if (character === current.character) return;
    if (c.rows.length) return selectChat(chats.newChat(character));
    // An untouched chat is replaced, so setup never leaves empty ones behind.
    const empty = current;
    leaveChat();
    drafts.delete(empty.id);
    activate(chats.newChat(character), empty.id);
  },
  react: () => audio.ui.react({ emotion: "happy", action: "nod" }),
  async save(next, keys) {
    const ok = await bridge
      .ask("save", { settings: next, keys, uploads: {} })
      .catch(() => false);
    if (!ok) return false;
    state.connections.keys = [
      ...new Set([...state.connections.keys, ...Object.keys(keys)]),
    ];
    s = next;
    language.draw();
    notice("");
    switchMode(mode);
    render();
    return true;
  },
  finished: () => tips.start(),
});
$("settings").onclick = () => settings();
$("sidebarSettings").onclick = () => settings();
$("clear").onclick = async () => {
  if (await confirmDelete(current)) {
    prefs.close();
    removeChat(current);
  }
};
$("replayTour").onclick = () => {
  prefs.close();
  // The window can resize back to its own layout as Settings closes.
  setTimeout(tips.start, 250);
};
let dismissedUpdate;
function showUpdate(update) {
  const { status, version, current: installed, percent } = update;
  const text = {
    checking: "Checking…",
    current: "You’re up to date",
    // Checking the finished download can take half a minute.
    downloading:
      (percent === 100 ? "Preparing version " : "Downloading version ") +
      version +
      "…",
    ready: "Version " + version + " is ready to install",
    available: "Version " + version + " is available",
    stopped: "The update stopped downloading. Check your internet.",
    failed: "Couldn’t check for updates. Try again later.",
  }[status];
  const loading = status === "downloading";
  const usable = ["ready", "available", "stopped"].includes(status);
  const action = {
    ready: "Restart to update",
    available: "Download update",
    stopped: "Try again",
  }[status];
  const act = () =>
    bridge.ask("update", usable && status !== "stopped" ? "install" : "check");
  const amount = percent === undefined ? "" : percent + "%";
  $("version").textContent = installed;
  // Screen readers announce changed text, so leave the same words alone.
  const write = (node, value) => {
    if (node.textContent !== value) node.textContent = value;
  };
  write($("updateStatus"), text || "");
  $("updateAmount").textContent = loading ? amount : "";
  $("checkUpdate").textContent = usable ? action : "Check for updates";
  $("checkUpdate").hidden = loading;
  $("checkUpdate").onclick = act;
  $("update").hidden =
    !(usable || loading) || dismissedUpdate === status + version;
  write($("update").querySelector("span"), text || "");
  $("updateProgress").hidden = $("updatePercent").hidden = !loading;
  // Without a value the bar shows that the size is not known yet.
  if (percent === undefined) $("updateProgress").removeAttribute("value");
  else $("updateProgress").value = percent;
  $("updatePercent").textContent = amount;
  $("installUpdate").hidden = loading;
  $("installUpdate").textContent = action || "";
  $("installUpdate").onclick = act;
  $("laterUpdate").textContent = loading ? "Hide" : "Later";
  $("laterUpdate").onclick = () => {
    dismissedUpdate = status + version;
    $("update").hidden = true;
  };
}
showUpdate(state.update);
function showQuestion({ kind, value, token }) {
  const dialog = $("agentPrompt"),
    approval = kind === "approval";
  const reply = (answer) => {
    bridge.send("answer", { token, reply: answer });
    dialog.close();
  };
  dialog.dataset.token = token;
  $("questionTitle").textContent = approval
    ? "Allow " + name() + " to do this?"
    : name() + " has a question";
  $("answer").textContent = approval ? "Allow once" : "Send answer";
  $("decline").textContent = approval ? "Deny" : "Cancel";
  $("questions").replaceChildren();
  if (approval) {
    const detail = document.createElement("pre");
    detail.textContent = value.join("\n\n");
    $("questions").append(detail);
  } else {
    for (const q of value) {
      const label = document.createElement("label"),
        field = document.createElement("input");
      label.textContent = q.question;
      field.name = q.qid;
      field.autocomplete = "off";
      if (q.choices?.length) {
        const options = document.createElement("small");
        options.textContent = q.choices.join(" · ");
        label.append(options);
      }
      label.append(field);
      $("questions").append(label);
    }
  }
  $("decline").onclick = () => reply(false);
  dialog.oncancel = (e) => {
    e.preventDefault();
    reply(false);
  };
  $("questionForm").onsubmit = (e) => {
    e.preventDefault();
    reply(approval || Object.fromEntries(new FormData(e.target)));
  };
  dialog.onclose = () => {
    if (!dialog.open) $("questions").replaceChildren();
  };
  dialog.showModal();
}
let smokeStage = "typed";
function enterStage(name) {
  smokeStage = name;
  console.log("Stage", name);
}
bridge.on((kind, v) => {
  if (state.smoke && kind === "motionProbe") {
    // Exercise real Web Audio scheduling and model inference without audible test noise.
    const a = audio.out;
    a.gain.gain.value = 0;
    bridge.send("probeAudio", a.id);
  }
  if (state.smoke && kind === "checkVisibility") {
    settings("llm");
    for (const tab of [1, 2]) {
      $("tabs").children[tab].click();
      if (!/^•{16}$/.test($("secret").value)) throw Error("Saved key display");
    }
    prefs.close();
    enterStage("hiding");
    $("speaker").click();
  }
  if (kind === "avatarVisible" && v !== avatarVisible) {
    avatarVisible = v;
    if (!v) {
      speakTurn = false;
      cue = null;
      audio.stopOutput();
      status();
    }
    updateSpeaker();
    if (state.smoke && smokeStage === "hiding" && !v) {
      if (audio.out) throw Error("Hidden playback");
      enterStage("hidden");
      submit("Silent turn", "text");
    } else if (state.smoke && smokeStage === "showing" && v) {
      enterStage("nod");
      submit("đâu gật đi", "text");
      speakTurn = false;
    }
  }
  if (state.smoke && kind === "singleNod" && smokeStage === "nod") {
    enterStage("voice");
    switchMode("talk");
    audio.ui.listening(true);
    bridge.send("handsFree", true);
    audio.ui.micState("connecting");
    bridge.send("layout", "hidden");
    submit("What time is it?", "voice");
  }
  if (kind === "layout") showLayout(v);
  if (kind === "draft") {
    input.value = v;
    input.dispatchEvent(new Event("input"));
  }
  if (kind === "quickMessage") {
    input.value = v;
    if (!prefs.ready("llm") || uploads.busy) bridge.send("layout", "small");
    typed();
  }
  if (kind === "chatHidden") {
    tips.close();
    if ($("prefs").open) prefs.close();
    if ($("vision").open) $("vision").close();
    cameraOff();
  }
  if (kind === "settings") settings();
  if (kind === "focus") input.focus();
  if (kind === "notice") notice(v);
  if (kind === "sleep") {
    if ($("prefs").open) prefs.close();
    if ($("vision").open) $("vision").close();
    cameraOff();
    audio.closeMic();
    stop();
    switchMode("text");
  }
  if (kind === "updater") showUpdate(v);
  if (kind === "reach") receiveReach(v);
  if (kind === "openCharacter") {
    const chat = book.chats.find((chat) => chat.character === v);
    if (chat && !s.incognito) {
      if ($("prefs").open) prefs.close();
      if (chat === current) markRead();
      else selectChat(chat);
    }
  }
  if (kind === "bond") {
    state.bonds[v.id] = v.bond;
    showBond();
  }
  if (kind === "motion") audio.out?.motion?.receive(v);
  if (kind === "radio") {
    if (state.smoke && v.event === "done" && audio.out?.offset !== 72000)
      throw Error("Truncated playback probe");
    audio.receive(v);
  }
  if (kind === "question") {
    showQuestion(v);
  }
  if (kind === "closeQuestion" && $("agentPrompt").dataset.token === v)
    $("agentPrompt").close();
  if (kind === "refined" && c.refine(v)) {
    const follow = log.scrollHeight - log.clientHeight - log.scrollTop < 70;
    save();
    render(follow);
  }
  if (kind === "agent") {
    const follow = log.scrollHeight - log.clientHeight - log.scrollTop < 70;
    const previous = c.active;
    const first = !previous?.text;
    if (!c.accept(v)) return;
    if (v.kind === "inlineCue") {
      if (!speakTurn && avatarVisible) audio.ui.react(v.text);
      return;
    }
    if (v.kind === "cue") {
      if (speakTurn) audio.cueFor(c.active);
      else if (avatarVisible) audio.ui.react(c.active.cue);
      return;
    }
    if (v.kind === "toolComplete") {
      if (state.smoke && smokeStage === "typed") {
        if (
          c.rows.at(-1)?.text.trim() !== "Để mình mở nhạc nha." ||
          !log.querySelector(".activity.live") ||
          !log.querySelector(".replying:last-child .stop") ||
          !audio.out
        )
          throw Error("Missing lead-in before a tool");
        log.querySelector(".activity.live summary").click();
        console.log("Lead-in before a tool OK");
      }
      toolName = "";
      save();
      render(follow);
      return;
    }
    if (v.kind === "message" || v.kind === "tool") {
      if (previous.text && speakTurn) audio.reply(previous, true);
      if (v.kind === "tool") {
        toolName = (v.text.name || v.text).replaceAll("_", " ") + "…";
      }
      if (previous.text || v.kind === "tool") save();
      render(follow);
      return;
    }
    toolName = "";
    if (v.kind === "delta") {
      if (speakTurn) audio.reply(c.active);
      else if (avatarVisible && first && c.active.cue)
        audio.ui.react(c.active.cue);
      historyPanel.stream(c.active.text);
      if (first) {
        activityView(c.activity, true);
        streamNode.parentElement.hidden = false;
      }
      streamNode.innerHTML = renderMarkdown(c.active.text);
      if (follow) log.scrollTop = log.scrollHeight;
    } else {
      visual = false;
      if (v.kind === "auth") {
        audio.stopOutput();
        const q = c.rows.at(-1);
        if (
          q?.role === "user" &&
          q.source === "text" &&
          !uploads.busy &&
          !input.value &&
          !$("prefs").open &&
          !flow.open
        ) {
          input.value = q.text;
          uploads.restore(lastUpload?.items || []);
          c.rows.pop();
          need("llm", { retry: true, reason: v.text, then: typed });
        } else notice(v.text, "llm");
      } else if (v.kind === "error") {
        notice(v.text, "retry");
        audio.stopOutput();
      } else if (speakTurn && previous.text) audio.reply(previous, true);
      else if (!previous.text && audio.out && !audio.out.finished)
        audio.stopOutput();
      save();
      render(follow);
      // A chat that began empty now shows which language they speak.
      if (mode === "talk" && !state.smoke) setTimeout(learnLanguage, 300);
      if (state.smoke) {
        if (
          smokeStage === "typed" &&
          (c.rows.filter(
            (row) => row.turn === previous.turn && row.role === "assistant",
          ).length !== 2 ||
            !log.querySelector(".activity[open]:not(.live) li"))
        )
          throw Error("Missing saved lead-in or action history");
        if (c.rows.at(-1)?.text !== "Offline replay complete.")
          throw Error("Stream failed");
        if (smokeStage === "nod") {
          if (c.rows.at(-1).cue?.action !== "nod" || audio.out)
            throw Error("Missing text-only nod");
          return;
        }
        if (smokeStage === "hidden") {
          if (audio.out) throw Error("Hidden avatar spoke");
          enterStage("showing");
          $("speaker").click();
        } else {
          if (!audio.out?.finished || audio.out.report)
            throw Error(
              "Visible avatar did not speak " +
                JSON.stringify({
                  smokeStage,
                  avatarVisible,
                  speakTurn,
                  ready: prefs.ready("tts"),
                }),
            );
          if (
            smokeStage === "voice" &&
            (audio.queue.length || c.rows.at(-2)?.role !== "user")
          )
            throw Error("Unexpected preset message");
          bridge.send("smoke", smokeStage);
        }
      }
    }
  }
});
activate(current);
switchMode("text");
showLayout(state.layout);
render();
input.focus();
if (!state.smoke && flow.needed()) flow.start();
if (state.smoke) {
  const ctx = new AudioContext({ sampleRate: 48000 });
  const node = await captureNode(ctx);
  const source = ctx.createConstantSource();
  source.offset.value = 0;
  source.connect(node);
  source.connect(node, 0, 1);
  node.connect(ctx.destination);
  source.start();
  await ctx.resume();
  await new Promise((resolve, reject) => {
    node.onprocessorerror = () => reject(Error("Worklet error"));
    node.port.onmessage = ({ data }) => {
      if (data.samples >= 1600 && data.frame.length === 160 && !data.voice)
        resolve();
    };
  });
  await ctx.close();
  console.log("Local echo cancellation and VAD loaded");
  await document.fonts.ready;
  await bridge.ask("preview", "chat");
  const first = current;
  const turn = c.start("À, nói giọng miền Tây đi.", "voice");
  c.accept({
    id: turn,
    seq: 1,
    kind: "delta",
    text: "Được liền à! Có gì cần thì cứ nói tui nghe nghen.",
  });
  c.accept({ id: turn, seq: 2, kind: "done" });
  input.value = "Bữa nay mình đi đâu chơi?";
  settings("other");
  $("character").value = "kinako";
  await saveKeys();
  if (current.character !== "mizune")
    throw Error("Default changed current chat");
  $("newChat").click();
  const pick = (id) =>
    [...$("createChat").querySelectorAll(".choice")]
      .find((option) => option.value === id)
      .click();
  if (!$("createChat").open || document.activeElement.value !== "kinako")
    throw Error("New chat default selection");
  await bridge.ask("preview", "choose");
  // A long list scrolls inside the dialog, down to a small window.
  const list = $("createChat").querySelector(".characterChoices");
  const extra = Array.from({ length: 40 }, (_, i) => {
    const option = list.firstElementChild.cloneNode(true);
    option.lastChild.data = "Character with quite a long name " + i;
    return option;
  });
  list.append(...extra);
  for (const [width, height] of [
    [innerWidth, innerHeight],
    [360, 470],
  ]) {
    // Fixed sizes stand in for a small window.
    $("createChat").style.width = Math.min(width * 0.92, 440) + "px";
    list.style.maxHeight = height * 0.6 + "px";
    list.scrollTop = list.scrollHeight;
    const box = $("createChat").getBoundingClientRect(),
      area = list.getBoundingClientRect(),
      last = extra.at(-1).getBoundingClientRect();
    if (
      box.height > height ||
      list.scrollHeight <= list.clientHeight ||
      list.scrollWidth > list.clientWidth ||
      last.top < area.top - 1 ||
      last.bottom > area.bottom + 1
    )
      throw Error("Long character list at " + width + "x" + height);
  }
  console.log("Long character list OK");
  $("createChat").style.width = list.style.maxHeight = "";
  extra.forEach((option) => option.remove());
  $("cancelCreate").click();
  if (current !== first || !input.value || book.chats.length !== 1)
    throw Error("Cancel new chat");
  $("newChat").click();
  pick("kinako");
  const second = current;
  if (
    first === second ||
    c.rows.length ||
    input.value ||
    current.character !== "kinako"
  )
    throw Error("New chat defaults");
  document.querySelector(".openChat[aria-current] + .chatMore").click();
  $("chatTitle").value = "Weekend plans";
  $("editChat").requestSubmit();
  if (second.title !== "Weekend plans") throw Error("Rename chat");
  if (
    $("chatCharacter").textContent !== "Kinako" ||
    $("chatCharacter").matches("select,button")
  )
    throw Error("Read-only chat character");
  const records = state.bonds;
  state.bonds = {
    ...records,
    kinako: {
      score: 46,
      memories: [
        { about: "name", text: "Linh" },
        { about: "job", text: "Nurse, usually works nights" },
      ],
    },
  };
  showBond();
  $("bond").click();
  await bridge.ask("preview", "bond");
  if (
    $("bondScore").textContent !== "46" ||
    $("bondHearts").querySelectorAll(".now").length !== 1 ||
    $("bondLevel").textContent !== "Friend" ||
    $("memoryList").childElementCount !== 2 ||
    !$("bondCard").matches(":popover-open")
  )
    throw Error("Relationship card");
  const tint = (element) =>
    getComputedStyle(element).getPropertyValue("--tint").trim();
  if (
    tint($("workspace")) !== "#ffd166" ||
    tint($("sidebar")) !== "#ffd166" ||
    tint($("prefs")) !== "#f8d3a8"
  )
    throw Error("Character color outside the chat");
  state.bonds.kinako.upset = {
    emotion: "angry",
    text: "laughed at my drawing in front of everyone",
    at: Date.now(),
  };
  showBond();
  if ($("bondUpset").hidden || upsetNow()?.emotion !== "angry")
    throw Error("Upset character");
  await bridge.ask("preview", "bond-upset");
  delete state.bonds.kinako.upset;
  showBond();
  if (!$("bondUpset").hidden || upsetNow()) throw Error("Forgiven character");
  // A full memory scrolls inside its dialog, and the rest stays in reach.
  const { memories } = state.bonds.kinako;
  state.bonds.kinako.memories = [
    ...memories,
    ...Array.from({ length: 38 }, (_, i) => ({
      about: "topic " + (i + 1),
      text: "Something they talked about on a rainy evening. ".repeat(
        (i % 3) + 1,
      ),
    })),
  ];
  showBond();
  $("openMemories").click();
  await bridge.ask("preview", "memories");
  const shelf = $("memories").getBoundingClientRect(),
    kept = $("memoryList");
  if (
    !$("memories").open ||
    $("bondCard").matches(":popover-open") ||
    kept.childElementCount !== 40 ||
    shelf.bottom > innerHeight ||
    $("bondReset").getBoundingClientRect().bottom > shelf.bottom ||
    kept.scrollHeight <= kept.clientHeight ||
    kept.scrollWidth > kept.clientWidth ||
    !kept.firstElementChild.textContent.includes("Linh")
  )
    throw Error("Full memory dialog");
  enterKey($("memorySearch"), "nurse");
  if (kept.childElementCount !== 1) throw Error("Search memories");
  enterKey($("memorySearch"), "nothing like this");
  if (!$("memoryEmpty").textContent.includes("match"))
    throw Error("No matching memories");
  document.documentElement.style.colorScheme = "dark";
  enterKey($("memorySearch"), "");
  await bridge.ask("preview", "memories-dark");
  $("closeMemories").click();
  $("bond").click();
  state.bonds.kinako.memories = memories;
  document.documentElement.style.colorScheme = "dark";
  state.bonds.kinako.score = 28;
  showBond();
  await bridge.ask("preview", "bond-dark");
  document.documentElement.style.colorScheme = "";
  $("bondCard").hidePopover();
  state.bonds = records;
  showBond();
  receiveReach({
    character: "yukina",
    text: "Made too much coffee again. How's your day?",
    at: Date.now(),
    seen: false,
  });
  const visitor = book.chats.find((chat) => chat.character === "yukina");
  if (
    current === visitor ||
    document.querySelectorAll(".chatRow.unread").length !== 1
  )
    throw Error("Unread message");
  await bridge.ask("preview", "unread");
  selectChat(visitor);
  if (
    document.querySelector(".unread") ||
    !log.textContent.includes("coffee") ||
    log.querySelector('[title="Try again"]')
  )
    throw Error("Opened message");
  removeChat(visitor);
  selectChat(second);
  enterKey($("chatSearch"), "miền Tây");
  if ($("chatList").childElementCount !== 1) throw Error("Search chats");
  document.querySelector(".openChat").click();
  enterKey($("chatSearch"), "");
  if (
    current !== first ||
    input.value !== "Bữa nay mình đi đâu chơi?" ||
    c.rows.at(-1).character !== "mizune"
  )
    throw Error("Switch chat");
  if (
    document.querySelector(".openChat[aria-current] small").textContent !==
    c.rows.at(-1).text
  )
    throw Error("Latest message preview");
  await bridge.ask("preview", "history");
  settings("other");
  $("character").value = "yumi";
  $("incognito").click();
  await saveKeys();
  if (book === state || input.value || c.rows.length)
    throw Error("Private history");
  const privateId = current.id;
  c.start("Private message", "text");
  $("newChat").click();
  pick("mizune");
  if (current.character !== "mizune" || s.character !== "yumi")
    throw Error("Character selection changed default");
  settings("other");
  $("incognito").click();
  await saveKeys();
  const saved = await bridge.ask("init");
  if (
    current !== first ||
    !input.value ||
    saved.chats.some((chat) => chat.id === privateId) ||
    saved.chats.length !== 2
  )
    throw Error("Private chat escaped");
  removeChat(second);
  removeChat(first);
  if (book.chats.length !== 1 || input.value || c.rows.length)
    throw Error("Delete chat");
  console.log(
    "History, drafts, defaults, character selection and private chats OK",
  );
  settings("characters");
  $("addCharacter").click();
  const avatarFiles = new DataTransfer();
  avatarFiles.items.add(
    new File([await (await fetch("../yumi.oac")).blob()], "example.oac"),
  );
  $("profileFile").files = avatarFiles.files;
  $("profileFile").dispatchEvent(new Event("change"));
  while ($("applyProfile").disabled)
    await new Promise((resolve) => setTimeout(resolve, 20));
  if (!$("profileCover").src.startsWith("data:image/"))
    throw Error("OAC preview");
  $("profileName").value = "Nova";
  $("profilePrompt").value = "Reply like a librarian.";
  $("profileKnowledge").value = "The library opens at noon.";
  if ($("profileIdle").value !== "balanced") throw Error("Default idle style");
  $("profileIdle").value = "sleepy";
  $("profileIdle").dispatchEvent(new Event("change", { bubbles: true }));
  if (!$("idleAbout").textContent.includes("Droopy"))
    throw Error("Idle style description");
  await bridge.ask("preview", "character-edit");
  await saveCharacter();
  await bridge.ask("preview", "characters");
  prefs.close();
  const original = current;
  $("newChat").click();
  pick(Object.keys(s.characters).at(-1));
  if (name() !== "Nova" || $("chatCharacter").textContent !== "Nova")
    throw Error("Custom character selection");
  settings("keys");
  enterKey($("key-ElevenLabs"), "test-key");
  document.querySelector('[data-tab="characters"]').click();
  $("characterList").lastElementChild.click();
  if (
    $("profileIdle").value !== "sleepy" ||
    !$("profileKnowledge").value.includes("noon") ||
    !$("profilePrompt").value.includes("librarian")
  )
    throw Error("Profile persistence");
  $("profileVoice").click();
  if (voiceService("Deepgram")) throw Error("Deepgram only listens");
  voiceService("ElevenLabs").click();
  for (let i = 0; i < 50 && $("reloadVoices").hidden; i++)
    await new Promise((resolve) => setTimeout(resolve, 20));
  if (!$("voiceStatus").textContent.includes("Voices (read)"))
    throw Error("Voice list problem: " + $("voiceStatus").textContent);
  await bridge.ask("preview", "voice-problem");
  $("reloadVoices").click();
  for (let i = 0; i < 50 && !$("voiceList").childElementCount; i++)
    await new Promise((resolve) => setTimeout(resolve, 20));
  const lastVoice = $("voiceList").lastElementChild;
  lastVoice.querySelector(".voicePreview").click();
  if (audio.out?.config.provider !== "ElevenLabs")
    throw Error("Character voice preview");
  lastVoice.querySelector(".voiceChoice").click();
  if (audio.out) throw Error("Selection left preview playing");
  if (
    $("voiceName").textContent !== "Zeus" ||
    $("voiceService").textContent !== "ElevenLabs"
  )
    throw Error("Voice card");
  $("playVoice").click();
  if (audio.out?.config.provider !== "ElevenLabs") throw Error("Card preview");
  $("playVoice").click();
  if (audio.out) throw Error("Card preview stop");
  const notes = $("profileKnowledge"),
    folded = notes.offsetHeight;
  enterKey(notes, "The library opens at noon.\n".repeat(30));
  // Without focus of its own, the window holds back these events.
  notes.focus();
  if (!document.hasFocus()) notes.dispatchEvent(new Event("focus"));
  if (notes.offsetHeight < 700 || notes.scrollHeight > notes.clientHeight + 1)
    throw Error("Notes did not open while editing");
  $("profileName").focus();
  if (!document.hasFocus()) notes.dispatchEvent(new Event("blur"));
  if (notes.offsetHeight > 200 || !notes.classList.contains("more"))
    throw Error("Notes did not fold after editing");
  await bridge.ask("preview", "character-voice");
  enterKey(notes, "The library opens at noon.");
  if (notes.offsetHeight !== folded) throw Error("Short notes changed size");
  enterKey($("profileName"), "Nova 2");
  $("cancelProfile").click();
  if (!$("confirm").open) throw Error("Edits lost without asking");
  $("confirmCancel").click();
  if ($("profileForm").hidden || $("profileName").value !== "Nova 2")
    throw Error("Keep editing");
  await saveCharacter();
  $("characterList").lastElementChild.click();
  $("prefs").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  if (!$("prefs").open || !$("profileForm").hidden)
    throw Error("Escape skipped the character list");
  prefs.close();
  if (
    name() !== "Nova 2" ||
    speechSettings().tts !== "ElevenLabs" ||
    !prefs.ready("tts")
  )
    throw Error("Character edit");
  removeChat(current);
  if (current !== original || speechSettings().tts !== "Gemini")
    throw Error("Character isolation");
  settings("keys");
  enterKey($("key-ElevenLabs"), "");
  await saveKeys();
  console.log(
    "OAC import, custom chat, profile editing and voice isolation OK",
  );
  async function checkLayout(value) {
    document.querySelector(`#viewMenu [data-layout="${value}"]`).click();
    for (let i = 0; i < 60 && document.body.dataset.layout !== value; i++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    await new Promise((resolve) => setTimeout(resolve, 120));
    if (document.body.dataset.layout !== value) throw Error("Layout: " + value);
    await bridge.ask("checkBounds", value);
  }
  await bridge.ask("checkBounds", "full");
  for (const el of document.querySelectorAll("header,main,footer"))
    if (el.scrollWidth > el.clientWidth + 2)
      throw Error("Overflow " + el.tagName);
  await checkLayout("small");
  await bridge.ask("preview", "small");
  settings("llm");
  await new Promise((resolve) => setTimeout(resolve, 200));
  if (
    $("prefs").offsetWidth !== innerWidth ||
    $("prefs").offsetHeight !== innerHeight ||
    document.body.dataset.layout !== "full"
  )
    throw Error("Preferences did not expand");
  $("provider").value = "Claude";
  $("provider").dispatchEvent(new Event("change"));
  if (!$("method").hidden || !$("browser").hidden || $("credentials").hidden)
    throw Error("Claude must use an API key");
  await bridge.ask("preview", "claude");
  const checkTheme = async (dark) => {
    const expected = dark ? "rgb(22, 20, 19)" : "rgb(255, 255, 255)";
    for (let i = 0; i < 50; i++) {
      if (
        getComputedStyle(document.documentElement).backgroundColor === expected
      )
        return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw Error(
      "Unexpected theme " +
        getComputedStyle(document.documentElement).backgroundColor,
    );
  };
  await checkTheme(false);
  document.querySelector('[data-tab="other"]').click();
  if ($("theme").value !== "light") throw Error("Theme selection mismatch");
  if ($("reach").value !== "few" || $("quiet").value !== "23-8")
    throw Error("Writing first defaults");
  await bridge.ask("preview", "light");
  $("theme").value = "dark";
  $("theme").dispatchEvent(new Event("change"));
  await checkTheme(true);
  $("cancel").click();
  await new Promise((resolve) => setTimeout(resolve, 200));
  await checkTheme(false);
  console.log("Mobile theme default, preview and cancel OK");
  await bridge.ask("checkBounds", "small");
  log.replaceChildren();
  item(
    { role: "user", source: "text", text: "What can I do in Talk mode?" },
    false,
  );
  item(
    {
      role: "assistant",
      text: "Tap the **microphone** once.\n\n- Pause to send a thought.\n- Tap again to stop listening.",
    },
    false,
  );
  if (!log.querySelector("strong") || log.querySelectorAll("li").length !== 2)
    throw Error("Chat Markdown");
  // Speaking an older message turns its own button into a stop button.
  audio.out = { row: { of: [...speakers.keys()].at(-1) } };
  status();
  const speaking = log.querySelectorAll("article .stop");
  if (speaking.length !== 1 || speaking[0].title !== "Stop speaking")
    throw Error("Missing stop button");
  await bridge.ask("preview", "speaking");
  audio.out = null;
  status();
  if (log.querySelector(".stop")) throw Error("Stop button stayed");
  await bridge.ask("preview", "messages");
  render();
  switchMode("talk");
  await bridge.ask("preview", "talk");
  const option = (code) =>
    $("languageList").querySelector(`[data-code=${code}]`);
  for (const [service, count] of [
    ["Deepgram", 55],
    ["Gemini", 76],
  ]) {
    s.asr = service;
    $("language").click();
    if (
      $("languageList").childElementCount !== count ||
      option("auto").ariaPressed !== "true"
    )
      throw Error("Languages " + $("languageList").childElementCount);
    $("closeLanguages").click();
  }
  s.asr = "Deepgram";
  $("language").click();
  await bridge.ask("preview", "languages");
  enterKey($("languageSearch"), "tieng viet");
  if ($("languageList").childElementCount !== 1) throw Error("Language search");
  option("vi").click();
  if (
    $("languages").open ||
    current.language !== "vi" ||
    audio.ui.settings().language !== "vi" ||
    $("languageName").textContent !== "Tiếng Việt"
  )
    throw Error("Language choice");
  await bridge.ask("preview", "talk-vi");
  $("language").click();
  if (option("vi").ariaPressed !== "true") throw Error("Language selection");
  for (const img of $("languageList").querySelectorAll("img"))
    await img.decode();
  const ready = prefs.ready;
  prefs.ready = () => true;
  current.rows.push({ role: "user", text: "Chào em", at: Date.now() });
  option("auto").click();
  await new Promise((resolve) => setTimeout(resolve, 80));
  current.rows.pop();
  prefs.ready = ready;
  if (
    current.language ||
    current.heard?.code !== "vi" ||
    $("languageName").textContent !== "Auto: Tiếng Việt" ||
    spoken(chats.newChat("yumi"), s.asr) !== "auto"
  )
    throw Error("Language from the chat");
  await bridge.ask("preview", "talk-auto");
  delete current.heard;
  language.draw();
  $("hands").click();
  await checkLayout("input");
  await checkLayout("full");
  if (input.value !== "Floating draft") throw Error("Lost floating draft");
  input.value = "";

  console.log("Chat layout checks passed");
  settings("other");
  if (!$("hermes").checked) throw Error("Agent default");
  $("theme").value = "dark";
  $("theme").dispatchEvent(new Event("change"));
  $("hermes").click();
  await saveKeys();
  settings("other");
  if ($("hermes").checked) throw Error("Agent switch did not save");
  await checkTheme(true);
  if ($("theme").value !== "dark") throw Error("Theme did not save");
  await bridge.ask("preview", "dark-settings");
  $("theme").value = "light";
  $("theme").dispatchEvent(new Event("change"));
  $("hermes").click();
  await saveKeys();
  showQuestion({
    kind: "approval",
    token: "test",
    value: ["Test action", "example"],
  });
  if (!$("agentPrompt").open || $("answer").textContent !== "Allow once")
    throw Error("Missing approval dialog");
  $("decline").click();
  if ($("agentPrompt").open) throw Error("Approval dialog still open");
  console.log("Hermes switch and approval dialog OK");
  const keysTab = document.querySelector('[data-tab="keys"]');
  function enterKey(field, value) {
    field.value = value;
    field.dispatchEvent(new Event("input"));
  }
  function voiceService(name) {
    return [...$("voiceServices").children].find(
      (button) => button.textContent === name,
    );
  }
  async function saveCharacter() {
    $("applyProfile").click();
    for (let i = 0; i < 50 && !$("profileForm").hidden; i++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    if (!$("prefs").open || !$("profileForm").hidden || $("characters").hidden)
      throw Error("Could not save character");
  }
  async function saveKeys() {
    $("apply").click();
    for (let i = 0; i < 50 && $("prefs").open; i++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    if ($("prefs").open) throw Error("Could not save key draft");
  }
  settings("tts");
  if ($("service").querySelector('[aria-haspopup="dialog"]'))
    throw Error("Global voice picker");
  enterKey($("secret"), "test-value");
  document.querySelector('[data-tab="characters"]').click();
  $("characterList").firstElementChild.click();
  if (!$("playVoice").title.includes("Zephyr"))
    throw Error("Built-in character voice");
  $("profileVoice").click();
  if ($("voicePicker").hidden) throw Error("Voice picker missing");
  voiceService("Cartesia").click();
  if (!$("browseVoices").hidden || $("voiceKeyForm").hidden)
    throw Error("Missing voice key prompt");
  await bridge.ask("preview", "voice-key");
  voiceService("Gemini").click();
  $("addVoice").click();
  $("bySample").click();
  if ($("consentFile").disabled)
    throw Error("Missing Gemini consent recording");
  $("backVoices").click();
  await bridge.ask("preview", "voice-list");
  enterKey($("voiceSearch"), "puck");
  if ($("voiceList").childElementCount !== 1) throw Error("Voice search");
  const previewButton = $("voiceList").querySelector(".voicePreview");
  previewButton.click();
  if (
    audio.out?.config.voice !== "Puck" ||
    $("voiceName").textContent === "Puck" ||
    $("voicePicker").hidden
  )
    throw Error("Preview changed selection");
  if (
    $("previewStatus").textContent ||
    previewButton.dataset.playing !== "true"
  )
    throw Error("Expected button-only preview feedback");
  previewButton.click();
  if (audio.out || previewButton.dataset.playing !== "false")
    throw Error("Preview stop");
  if (
    !getComputedStyle($("voiceFilter")).backgroundImage.includes("chevron.svg")
  )
    throw Error("Dropdown arrow missing");
  $("voiceList").querySelector(".voiceChoice").click();
  if ($("voiceName").textContent !== "Puck" || !$("voicePicker").hidden)
    throw Error("Voice selection");
  $("cancelProfile").click();
  $("confirmYes").click();
  await new Promise((resolve) => setTimeout(resolve, 50));
  if (!$("profileForm").hidden) throw Error("Discard character edits");
  $("tabs").children[3].click();
  $("provider").value = "Gemini";
  $("provider").dispatchEvent(new Event("change"));
  if ($("secret").value !== "test-value") throw Error("TTS to ASR draft");
  keysTab.click();
  if (
    $("key-OpenRouter") ||
    !$("key-Claude") ||
    !$("key-DeepSeek") ||
    $("key-Gemini").value !== "test-value"
  )
    throw Error("Missing shared key draft");
  enterKey($("key-Gemini"), "replacement");
  $("tabs").children[2].click();
  if ($("secret").value !== "replacement") throw Error("Store to TTS draft");
  await saveKeys();
  if (!prefs.ready("tts") || !prefs.ready("asr"))
    throw Error("Shared saved key");
  settings("asr");
  if (!/^•{16}$/.test($("secret").value)) throw Error("ASR mask");
  enterKey($("secret"), "");
  $("tabs").children[2].click();
  $("testVoice").click();
  if (audio.out || !$("testResult").textContent.includes("API key"))
    throw Error("Preview used deleted key");
  $("cancel").click();
  if (!prefs.ready("tts")) throw Error("Cancel removed key");
  settings("keys");
  await bridge.ask("preview", "keys");
  enterKey($("key-Gemini"), "");
  await saveKeys();
  if (prefs.ready("asr") || prefs.ready("tts"))
    throw Error("Key still connected");
  console.log("Shared API key edits, cancellation and removal OK");
  const transfer = new DataTransfer();
  const sample = await (await fetch("mark.png")).blob();
  for (let i = 0; i < 5; i++)
    transfer.items.add(new File([sample], i + ".png", { type: "image/png" }));
  input.value = "Compare here";
  input.setSelectionRange(8, 8);
  $("files").files = transfer.files;
  $("files").dispatchEvent(new Event("change"));
  while (uploads.busy) await new Promise((resolve) => setTimeout(resolve, 10));
  if (
    !input.value.startsWith("Compare [Image #1]") ||
    !input.value.endsWith("[Image #5] here") ||
    !$("attach").disabled ||
    $("attachments").children.length !== 5
  )
    throw Error("Five-image insertion failed");
  $("attachments").firstChild.click();
  if (
    input.value.includes("[Image #1]") ||
    !$("attachments").textContent.includes("#5") ||
    $("attach").disabled
  )
    throw Error("Image removal failed");
  input.value = "";
  input.dispatchEvent(new Event("input"));
  if (uploads.items.length) throw Error("Stale uploads");
  // Drop real files on the window: a picture, text and a PDF.
  const settled = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    while (uploads.busy)
      await new Promise((resolve) => setTimeout(resolve, 10));
  };
  const letter = "BT /F1 18 Tf 20 100 Td (Hello from a PDF) Tj ET";
  const page = [
    "%PDF-1.4",
    "1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj",
    "2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj",
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj",
    "4 0 obj<</Length " + letter.length + ">>stream",
    letter,
    "endstream endobj",
    "5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj",
    "trailer<</Root 1 0 R>>",
  ].join("\n");
  const dropped = new DataTransfer();
  dropped.items.add(new File([sample], "mark.png", { type: "image/png" }));
  dropped.items.add(new File(["Xin chào từ tệp"], "ghi-chú.md"));
  dropped.items.add(new File([page], "letter.pdf"));
  const drag = (type) =>
    document.body.dispatchEvent(
      new DragEvent(type, {
        dataTransfer: dropped,
        bubbles: true,
        cancelable: true,
      }),
    );
  input.value = "Summarize";
  if (drag("dragover") || !document.body.classList.contains("dropping"))
    throw Error("Drag was not accepted");
  await bridge.ask("preview", "dropping");
  drag("drop");
  await settled();
  if (
    document.body.classList.contains("dropping") ||
    input.value !== "Summarize [Image #1] [File #1] [File #2] " ||
    uploads.items[1]?.text !== "Xin chào từ tệp" ||
    !uploads.items[2]?.text.includes("Hello from a PDF")
  )
    throw Error(
      "Dropped files: " + input.value + " " + $("notice").textContent,
    );
  await bridge.ask("preview", "attached");
  $("attachments").children[1].click();
  if (uploads.items.length !== 2 || input.value.includes("[File #1]"))
    throw Error("File removal failed");
  uploads.restore([]);
  input.value = "";
  input.dispatchEvent(new Event("input"));
  console.log("Dropped picture, text and PDF OK");
  console.log("Image insertion and removal OK");
  const fixture = document.createElement("canvas");
  const paint = fixture.getContext("2d");
  const video = $("eyes").querySelector("video");
  for (const screen of [false, true]) {
    paint.fillStyle = "red";
    paint.fillRect(0, 0, 300, 150);
    const stream = fixture.captureStream(30);
    vision = { stream, screen };
    updateSharing();
    video.srcObject = stream;
    const refresh = setInterval(() => paint.fillRect(0, 0, 300, 150), 40);
    try {
      await video.play();
      const requestsImage = (text) =>
        !recentViews.recall(text, true, 0) && needsFrame(text, vision, 0);
      if (!screen && !requestsImage("thấy anh ko"))
        throw Error("Camera visibility question omitted a frame");
      const first = await frame();
      recentViews.remember(first, screen);
      if (!requestsImage("giờ thấy chưa") || requestsImage("kể chuyện vui đi"))
        throw Error("Incorrect follow-up frame selection");
      paint.fillStyle = "blue";
      await new Promise((resolve) => setTimeout(resolve, 120));
      const second = await frame();
      if (
        !first.startsWith("data:image/jpeg;") ||
        first === second ||
        !stream.active
      )
        throw Error("Stale shared image: " + (screen ? "screen" : "camera"));
      recentViews.remember(second, screen);
      $("off").click();
      if (
        recentViews.recall("/recall", false)?.url !== second ||
        $("forgetViews").hidden
      )
        throw Error("Stopping capture lost the last image");
      $("forgetViews").click();
      if (recentViews.recall("/recall", false) || !$("eyes").hidden)
        throw Error("Forget images did not clear the buffer");
      if (vision || stream.active)
        throw Error("Stop sharing left capture active");
    } finally {
      clearInterval(refresh);
      cameraOff();
    }
  }
  console.log("Camera and screen frame refresh and stop sharing OK");
  input.value = "Keep my draft";
  switchMode("talk");
  if (!$("composer").hidden || $("voice").hidden) throw Error("Talk controls");
  $("hands").click();
  if (audio.mic || mode !== "text" || input.value !== "Keep my draft")
    throw Error("Mode change broke text-only session");
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", isComposing: true }),
  );
  if (c.rows.length) throw Error("IME submit");
  input.value = "Hello";
  typed();
  if (!flow.open || input.value !== "Hello" || c.rows.length)
    throw Error("Missing setup");
  $("setupLater").click();
  if (flow.open || input.value !== "Hello") throw Error("Lost draft");
  await checkSetup();
  settings("llm");
  await bridge.ask("preview", "settings");
  $("tabs").children[2].click();
  if ($("provider").value !== "Gemini") throw Error("TTS selection");
  if ($("testArea").hidden) throw Error("Missing test button");
  $("testVoice").click();
  if (audio.out || !$("testResult").textContent.includes("API key"))
    throw Error("Missing key check");
  $("secret").value = "fixture";
  $("secret").dispatchEvent(new Event("input"));
  $("testVoice").click();
  if (!audio.out?.report || c.rows.length || audio.mic)
    throw Error("Test isolation");
  $("testVoice").click();
  if (audio.out || !$("testResult").textContent.includes("stopped"))
    throw Error("Test stop");
  await bridge.ask("preview", "tts");
  $("tabs").children[3].click();
  if ($("provider").value !== "Gemini" || $("secret").value !== "fixture")
    throw Error("ASR selection");
  $("tabs").children[1].click();
  $("account").click();
  if ($("browser").hidden) throw Error("Subscription");
  $("api").click();
  $("secret").value = "fixture";
  $("secret").dispatchEvent(new Event("input"));
  await saveKeys();
  input.value = "Check my files";
  typed();
  bridge.send("layoutsChecked");
  // Walk a new user through every step, with a mistyped key along the way.
  async function until(test, message) {
    for (let i = 0; i < 100; i++) {
      if (test()) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw Error("Setup: " + message);
  }
  async function checkSetup() {
    const body = $("setupBody");
    const press = (text) => {
      const target = [...body.querySelectorAll("button")].find((b) =>
        b.textContent.includes(text),
      );
      if (!target) throw Error("Setup button: " + text);
      target.click();
    };
    const shows = (text) =>
      until(() => $("setupTitle")?.textContent.includes(text), text);
    const before = { ...s, methods: { ...s.methods } };
    input.value = "";
    if (!flow.needed()) throw Error("New profile skipped setup");
    flow.start();
    press("Mizune");
    if (current.character !== "mizune" || book.chats.length !== 1)
      throw Error("Setup character");
    press("Yumi");
    await bridge.ask("preview", "setup-character");
    press("Continue");
    await shows("Connect Yumi");
    await bridge.ask("preview", "setup-brain");
    press("ChatGPT");
    await shows("didn’t finish");
    await bridge.ask("preview", "setup-retry");
    press("Choose another way");
    press("API key");
    press("Connect OpenAI");
    if (!body.querySelector("[role=alert]").textContent)
      throw Error("Empty key accepted");
    $("setupKey").value = "rejected";
    press("Connect OpenAI");
    await until(
      () => body.querySelector("[role=alert]").textContent.includes("accept"),
      "rejected key",
    );
    await bridge.ask("preview", "setup-key");
    if (prefs.ready("llm")) throw Error("Rejected key saved");
    $("setupKey").value = "fixture";
    press("Connect OpenAI");
    await shows("What can Yumi do");
    await bridge.ask("preview", "setup-tasks");
    press("Just chat");
    await shows("Talk out loud");
    if (s.hermes || !prefs.ready("llm")) throw Error("Setup choices");
    await bridge.ask("preview", "setup-voice");
    $("setupKey").value = "fixture";
    press("Turn on voice");
    await until(() => $("tour").open, "tour");
    if (!prefs.ready("tts") || !prefs.ready("asr") || flow.needed())
      throw Error("One key did not finish setup");
    await bridge.ask("preview", "tour");
    for (let i = 0; i < 4; i++) $("tourNext").click();
    if ($("tour").open) throw Error("Tour did not finish");
    // Return to a disconnected profile for the checks that follow.
    settings("keys");
    for (const p of ["OpenAI", "Gemini"]) enterKey($("key-" + p), "");
    $("hermes").checked = true;
    await saveKeys();
    s.asr = before.asr;
    if (prefs.ready("llm") || prefs.ready("asr")) throw Error("Setup reset");
    // An interrupted Talk resumes at the missing piece only.
    $("talk").click();
    await shows("Connect Yumi");
    if (!$("setupProgress").hidden) throw Error("Repair showed all steps");
    $("setupLater").click();
    if (mode !== "text" || $("composer").hidden)
      throw Error("Stuck in Talk without a microphone");
    const progress = { status: "downloading", version: "9.9.9" };
    showUpdate({ ...progress, current: "0.0.0", percent: 42 });
    if ($("update").hidden || !$("installUpdate").hidden)
      throw Error("Update progress");
    await bridge.ask("preview", "update-progress");
    $("laterUpdate").click();
    showUpdate({ ...progress, current: "0.0.0", percent: 43 });
    if (!$("update").hidden) throw Error("Hidden progress came back");
    showUpdate({ status: "ready", version: "9.9.9", current: "0.0.0" });
    await bridge.ask("preview", "update");
    $("laterUpdate").click();
    showUpdate({ status: "ready", version: "9.9.9", current: "0.0.0" });
    if (!$("update").hidden) throw Error("Dismissed update came back");
    for (const [opener, menu] of [
      ["view", "viewMenu"],
      ["add", "addMenu"],
    ]) {
      $(opener).click();
      const box = $(menu).getBoundingClientRect();
      const anchor = $(opener).getBoundingClientRect();
      if (
        !box.width ||
        box.left < 0 ||
        box.top < 0 ||
        box.right > innerWidth ||
        box.bottom > innerHeight ||
        Math.min(
          Math.abs(box.top - anchor.bottom),
          Math.abs(anchor.top - box.bottom),
        ) > 12
      )
        throw Error("Menu placement: " + menu);
      await bridge.ask("preview", "menu-" + opener);
      $(menu).hidePopover();
    }
    notice("Couldn’t reach Gemini.", "tts");
    if (!$("notice").querySelector("button")) throw Error("No way to recover");
    await bridge.ask("preview", "notice");
    notice("");
    console.log("First-run setup, repair, tour and update notice OK");
  }
}
