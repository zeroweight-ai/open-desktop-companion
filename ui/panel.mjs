import { needsFrame, RecentViews } from "./vision.mjs";
import { renderMarkdown } from "./markdown.mjs";
import { attachments } from "./attachments.mjs";
import profiles from "../desktop/characters.cjs";
import chats from "../desktop/chats.cjs";
import { sidebar } from "./sidebar.mjs";
import { activityView } from "./activity.mjs";
import { Conversation } from "./core.mjs";
import { AudioSession, captureNode } from "./audio.mjs";
const $ = (id) => document.getElementById(id),
  bridge = window.zw;
const state = await bridge.ask("init");
import { setup } from "./settings.mjs";
const c = new Conversation();
state.settings.llm ??= "OpenAI";
state.settings.methods ??= {};
state.settings.expression ??= "1";

function motionStatus(kind) {
  $("motionStatus").textContent =
    kind === "ready"
      ? "Avatar motion · ONNX ready on CPU"
      : kind === "loading"
        ? "Loading avatar motion on CPU…"
        : "Avatar motion · Audio level fallback";
}
motionStatus(state.motionStatus);
let avatarVisible = state.avatarVisible;
let s = state.settings,
  mode = "text",
  mouth = 0,
  motionFrame,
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
  $("files"),
  $("attach"),
  $("attachments"),
  notice,
);
// Keep only the latest turn's images for retries, outside persisted rows.
let lastUpload;
log.onclick = (event) => {
  const link = event.target.closest("a");
  if (link) {
    event.preventDefault();
    bridge.send("link", link.href);
  }
};
const privateBook = () => chats.initialize({}, s.character);
let book = s.incognito ? privateBook() : state;
let current = chats.activeChat(book);
const drafts = new Map();
const characterName = (id) => s.characters[id].name;
const speechSettings = () => profiles.speech(s, current.character);
const name = () => characterName(current.character);
function notice(text) {
  $("notice").textContent = text;
  if (text && document.body.dataset.layout === "input")
    bridge.send("layout", "small");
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
  $("stop").hidden = !c.active && !audio.out;
  $("hands").disabled = !!audio.mic?.released;
  $("micLabel").textContent = audio.mic?.released
    ? "Finishing…"
    : listening
      ? "Stop listening"
      : "Tap to talk";
  $("status").textContent = listening
    ? micStatus || "Listening…"
    : mouth
      ? "Speaking…"
      : c.active
        ? toolName || "Thinking…"
        : "Ready";
  bridge.send("pose", {
    mouth,
    listening,
    motion: motionFrame,
    cue,
    thinking: !!c.active && !mouth,
  });
}
const audio = new AudioSession({
  settings: speechSettings,
  notice,
  submit,
  stop,
  busy: () => !!c.active,
  live: (t) => ($("live").textContent = t),
  react: (value) => {
    cue = value && {
      ...value,
      id: crypto.randomUUID(),
      strength: Number(s.expression),
    };
    status();
  },
  failed: () => (speakTurn = false),
  mark: (k, origin = voiceEnd) => {
    if (audio.out?.row?.waiting) return;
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
    $("hint").textContent =
      caption || "Enter to send · Shift + Enter for a new line";
  },
  motionEnabled: () => avatarVisible,
  pose: (n, frame) => {
    motionFrame = frame;
    mouth = n;
    status();
  },
  micState: (state) => {
    micStatus = {
      connecting: "Connecting…",
      reconnecting: "Reconnecting…",
      idle: "Listening locally",
      connected: "Listening…",
    }[state];
    bridge.send("micState", state);
    status();
  },
  listening: (on) => {
    micStatus = on ? "Starting microphone…" : "";
    listening = on;
    pressed("hands", on);
    label("hands", on ? "Stop listening and send" : "Start hands-free");
    status();
  },
  draft: (text) => {
    const row = document.createElement("div");
    row.append(
      "Unsent speech · " + text,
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
      images: uploads.images,
      voiceDrafts,
      lastUpload,
    });
  else drafts.delete(current.id);
}
function activate(chat, deleted) {
  current = chat;
  c.session = chat.id;
  c.character = chat.character;
  c.rows = chat.rows;
  const draft = drafts.get(chat.id);
  input.value = draft?.text || "";
  uploads.restore(draft?.images || []);
  $("drafts").replaceChildren(...(draft?.voiceDrafts || []));
  lastUpload = draft?.lastUpload;
  drafts.delete(chat.id);
  notice("");
  if (s.incognito) bridge.send("privateCharacter", chat.character);
  save(chat, deleted);
  render();
  if (mode === "text") input.focus();
}
function leaveChat() {
  audio.closeMic();
  cameraOff(false);
  stop();
  rememberDraft();
}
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
function item(m, last) {
  const el = document.createElement("article");
  el.className = m.role;
  const title = document.createElement("small");
  title.textContent =
    (m.role === "user"
      ? "You · " + m.source + (m.frameSource ? " · " + m.frameSource : "")
      : characterName(m.character ?? current.character)) +
    (m.interrupted ? " · interrupted" : "");
  const body = document.createElement("div");
  body.innerHTML = renderMarkdown(m.text);
  if (m === c.active) el.hidden = !m.text;
  if (m.acknowledgment) el.classList.add("acknowledgment");
  if (lastUpload && m.role === "user" && m.turn === lastUpload.turn) {
    for (const { id, url } of lastUpload.images) {
      const preview = new Image();
      preview.src = url;
      preview.alt = preview.title = "Image #" + id;
      body.append(preview);
    }
  }
  if (m.role === "assistant") {
    const portrait = new Image();
    portrait.src = image(m.character);
    portrait.alt = "";
    title.prepend(portrait);
  }
  el.append(title, body);
  if (m === c.active) streamNode = body;
  else if (m.role === "assistant" && !c.active)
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
            notice("Could not copy this message.");
          }
        },
      ),
      messageAction(
        "Read aloud",
        "M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14",
        () => {
          if (!prefs.ready("tts")) return settings("tts");
          voiceEnd = null;
          audio.begin();
          audio.reply({ ...m }, true);
        },
      ),
    );
  if (
    last &&
    !c.active &&
    !c.rows.some(
      (row) =>
        row.turn === m.turn && row.hasImages && row.turn !== lastUpload?.turn,
    )
  )
    el.append(
      messageAction("Retry", "M4 10a8 8 0 1 1 1 7M4 4v6h6", () => {
        if (!prefs.ready("llm")) return settings("llm");
        const q = c.retryQuestion();
        if (q)
          submit(
            q.text,
            q.source,
            true,
            undefined,
            lastUpload && lastUpload.turn === q.turn ? lastUpload.images : [],
          );
      }),
    );
  log.append(el);
  if (m.activity)
    log.append(activityView(m.activity, m.activity === c.activity));
}
function render(scroll = true) {
  log.replaceChildren();

  input.placeholder = "Message " + name() + "…";
  $("private").hidden = !s.incognito;
  if (!c.rows.length) {
    const div = document.createElement("div");
    div.className = "welcome";
    const img = new Image();
    img.src = image();
    img.alt = "";
    const title = document.createElement("h2");
    title.textContent = "Hi, I’m " + name() + ".";
    const p = document.createElement("p");
    p.textContent = "What’s on your mind?";
    const connect = button("Connect a provider", () => settings());
    connect.hidden = prefs.ready("llm");
    div.append(img, title, p, connect);
    log.append(div);
  }
  c.rows.forEach((m, i) => item(m, i === c.rows.length - 1));
  if (c.active) item(c.active);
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
    ? (vision.screen ? "Screen" : "Camera") + " · Visual requests"
    : "Sharing off · " +
      bufferedCount +
      (bufferedCount === 1 ? " recent image" : " recent images");
}
$("forgetViews").onclick = () => recentViews.clear();
function cameraOff(cancel = true, retain = false) {
  epoch++;
  vision?.stream?.getTracks().forEach((t) => t.stop());
  vision = null;
  if (!retain) recentViews.clear();
  else updateSharing();
  $("eyes").querySelector("video").srcObject = null;
  pressed("camera", false);
  if (cancel && visual && (!retain || visual === "capturing")) stop();
}
async function startSharing() {
  $("vision").close();
  cameraOff();
  const screen = $("viewSource").value === "screen";
  const v = (vision = { screen });
  updateSharing();
  pressed("camera", true);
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
          ? "Screen sharing cancelled or unavailable. Check screen recording permissions."
          : "Camera unavailable. Check camera permissions.",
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
async function submit(text, source, retry = false, lastVoice, images = []) {
  if (!text.trim()) return;
  if (!prefs.ready("llm")) {
    if (source === "voice") audio.ui.draft(text);
    return settings("llm", source === "text" ? text : "");
  }
  const recalled = recentViews.recall(text, !!vision, images.length);
  if (!recalled && /^\/recall(?:\s|$)/i.test(text.trim()))
    return notice(
      images.length
        ? "Remove uploads before using /recall."
        : "No recent image is available.",
    );
  const capture =
    !recalled && vision && needsFrame(text, vision, images.length);
  if (capture && !vision.ready) {
    if (source === "voice") audio.ui.draft(text);
    return notice("Wait for the preview before sending.");
  }
  if (images.length === 5 && capture)
    return notice("Remove one image or stop sharing first.");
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
  lastUpload = images.length ? { turn: c.active.turn, images } : undefined;
  if (images.length) c.rows.at(-1).hasImages = true;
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
        notice("No fresh frame. Start sharing again and retry.");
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
  c.waitForReply(text, (message) => {
    const follow = log.scrollHeight - log.clientHeight - log.scrollTop < 70;
    save();
    render(follow);
    if (speakTurn && !audio.out && !$("agentPrompt").open)
      audio.reply({ text: message, waiting: true }, true);
  });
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
  });
}
function typed() {
  if (!uploads.busy && input.value.trim()) {
    if (!prefs.ready("llm")) return settings("llm", input.value);
    submit(input.value.trim(), "text", false, undefined, uploads.images);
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
let selectedLayout;
function showLayout(value) {
  selectedLayout = value;
  document.body.dataset.layout = value;
  historyPanel.layout();
  $("layout").value = value;

  if (value === "input") {
    notice("");
    cameraOff();
    switchMode("text");
    bridge.send("draft", input.value);
  }
  log.scrollTop = log.scrollHeight;
}
$("layout").onchange = () => {
  const next = $("layout").value;
  $("layout").value = selectedLayout;
  bridge.send("layout", next);
};

function switchMode(next) {
  mode = next;
  pressed("text", mode === "text");
  pressed("talk", mode === "talk");
  $("attachments").hidden = mode === "talk";
  $("voice").hidden = mode === "text";
  document.body.dataset.mode = next;
  $("composer").hidden = $("hint").hidden = mode === "talk";
  if (mode === "text") audio.closeMic();
  updateSpeaker();
}
function updateSpeaker() {
  $("route").textContent =
    "Audio → " +
    s.asr +
    " · Replies → " +
    (avatarVisible && prefs.ready("tts") ? speechSettings().tts : "text") +
    " · Usage may cost money";
  label("speaker", avatarVisible ? "Hide avatar" : "Show avatar");
  pressed("speaker", avatarVisible);
  document.body.classList.toggle("with-avatar", avatarVisible);
  $("speaker").title = avatarVisible
    ? "Hide the avatar for silent replies"
    : "Show the avatar for spoken replies when TTS is connected";
}
$("text").onclick = () => switchMode("text");
$("talk").onclick = () => switchMode("talk");
$("speaker").onclick = () => bridge.send("avatarVisible", !avatarVisible);
$("hands").onclick = () => {
  if (audio.mic) return audio.finishListening();
  if (!prefs.ready("llm")) return settings("llm");
  if (!prefs.ready("asr")) return settings("asr");
  audio.listen();
};
$("stop").onclick = stop;
$("camera").onclick = () =>
  vision ? cameraOff(true, true) : $("vision").showModal();
$("startSharing").onclick = startSharing;
$("back").onclick = () => $("vision").close();
$("off").onclick = () => cameraOff(true, true);
const prefs = setup({
  state,
  audio,
  current: () => s,
  speechSettings,
  apply(next, send) {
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
    if (send && !reset) typed();
  },
});
function settings(tab = "llm", message = "") {
  speakTurn = false;
  cue = null;
  status();
  audio.closeMic();
  cameraOff();
  audio.stopOutput();
  historyPanel.dismiss();
  prefs.open(tab, message);
}
$("settings").onclick = () => settings();
$("sidebarSettings").onclick = () => settings();
$("clear").onclick = () => {
  if (confirm("Delete this chat and its messages? This cannot be undone.")) {
    prefs.close();
    removeChat(current);
  }
};
function showQuestion({ kind, value, token }) {
  const dialog = $("agentPrompt"),
    approval = kind === "approval";
  const reply = (answer) => {
    bridge.send("answer", { token, reply: answer });
    dialog.close();
  };
  dialog.dataset.token = token;
  $("questionTitle").textContent = approval
    ? "Allow this Hermes action?"
    : "Hermes needs your input";
  $("answer").textContent = approval ? "Allow once" : "Reply";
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
bridge.on((kind, v) => {
  if (state.smoke && kind === "motionProbe") {
    // Exercise real Web Audio scheduling and model inference without audible test noise.
    const a = audio.out;
    a.gain.gain.value = 0;
    bridge.send("probeAudio", a.id);
  }
  if (state.smoke && kind === "checkVisibility") {
    settings();
    for (const tab of [0, 1]) {
      $("tabs").children[tab].click();
      if (!/^•{16}$/.test($("secret").value)) throw Error("Saved key display");
    }
    prefs.close();
    smokeStage = "hiding";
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
      smokeStage = "hidden";
      submit("Silent turn", "text");
    } else if (state.smoke && smokeStage === "showing" && v) {
      smokeStage = "nod";
      submit("đâu gật đi", "text");
      speakTurn = false;
    }
  }
  if (state.smoke && kind === "singleNod" && smokeStage === "nod") {
    smokeStage = "voice";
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
  if (kind === "motionStatus") motionStatus(v);
  if (kind === "motion") audio.out?.motion?.receive(v);
  if (kind === "radio") {
    if (state.smoke && v.event === "done" && audio.out?.offset !== 72000)
      throw Error("Truncated playback probe");
    audio.receive(v);
  }
  if (kind === "question") {
    c.clearWait();
    if (audio.out?.row?.waiting) audio.stopOutput();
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
          !log.querySelector(".acknowledgment") ||
          !log.querySelector(".activity.live") ||
          !audio.out?.row?.waiting
        )
          throw Error("Missing acknowledgment for a slow tool");
        log.querySelector(".activity.live summary").click();
        console.log("Chat and speech acknowledgment OK");
      }
      toolName = "";
      save();
      render(follow);
      return;
    }
    if (v.kind === "message" || v.kind === "tool") {
      if (previous.text && speakTurn) audio.reply(previous, true);
      if (v.kind === "tool") {
        toolName = "Hermes · " + (v.text.name || v.text).replaceAll("_", " ");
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
        if (s.llm === "Claude" && s.methods.llm === "account")
          state.connections.accounts = state.connections.accounts.filter(
            (p) => p !== "Claude",
          );
        audio.stopOutput();
        if (c.rows.at(-1)?.acknowledgment) c.rows.pop();
        const q = c.rows.at(-1);
        if (
          q?.role === "user" &&
          q.source === "text" &&
          !uploads.busy &&
          !input.value &&
          !$("prefs").open
        ) {
          input.value = q.text;
          uploads.restore(lastUpload?.images || []);
          c.rows.pop();
          settings("llm", input.value);
          $("error").textContent = v.text;
        } else notice(v.text);
      } else if (v.kind === "error") {
        notice(v.text);
        audio.stopOutput();
      } else if (speakTurn && previous.text) audio.reply(previous, true);
      else if (!previous.text && audio.out && !audio.out.finished)
        audio.stopOutput();
      save();
      render(follow);
      if (state.smoke) {
        if (
          smokeStage === "typed" &&
          (!log.querySelector(".acknowledgment") ||
            c.rows.filter(
              (row) => row.turn === previous.turn && row.role === "assistant",
            ).length !== 2 ||
            !log.querySelector(".activity[open]:not(.live) li"))
        )
          throw Error("Missing saved acknowledgment or action history");
        if (c.rows.at(-1)?.text !== "Offline replay complete.")
          throw Error("Stream failed");
        if (smokeStage === "nod") {
          if (c.rows.at(-1).cue?.action !== "nod" || audio.out)
            throw Error("Missing text-only nod");
          return;
        }
        if (smokeStage === "hidden") {
          if (audio.out) throw Error("Hidden avatar spoke");
          smokeStage = "showing";
          $("speaker").click();
        } else {
          if (
            !audio.out?.finished ||
            audio.out.report ||
            audio.out.row?.waiting
          )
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
  $("character").value = "mizune";
  await saveKeys();
  if (current.character !== "yumi") throw Error("Default changed current chat");
  $("newChat").click();
  const form = $("newChatForm");
  if (!$("createChat").open || form.elements.companion.value !== "mizune")
    throw Error("New chat default selection");
  await bridge.ask("preview", "choose");
  $("cancelCreate").click();
  if (current !== first || !input.value || book.chats.length !== 1)
    throw Error("Cancel new chat");
  $("newChat").click();
  form.requestSubmit();
  const second = current;
  if (
    first === second ||
    c.rows.length ||
    input.value ||
    current.character !== "mizune"
  )
    throw Error("New chat defaults");
  document.querySelector(".openChat[aria-current] + .chatMore").click();
  $("chatTitle").value = "Weekend plans";
  $("editChat").requestSubmit();
  if (second.title !== "Weekend plans") throw Error("Rename chat");
  if (
    $("chatCharacter").textContent !== "Mizune" ||
    $("chatCharacter").matches("select,button")
  )
    throw Error("Read-only chat character");
  enterKey($("chatSearch"), "miền Tây");
  if ($("chatList").childElementCount !== 1) throw Error("Search chats");
  document.querySelector(".openChat").click();
  enterKey($("chatSearch"), "");
  if (
    current !== first ||
    input.value !== "Bữa nay mình đi đâu chơi?" ||
    c.rows.at(-1).character !== "yumi"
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
  form.querySelector('[value="mizune"]').click();
  form.requestSubmit();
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
  $("applyProfile").click();
  await saveKeys();
  const original = current;
  $("newChat").click();
  form.querySelector(".characterChoices label:last-child input").click();
  form.requestSubmit();
  if (name() !== "Nova" || $("chatCharacter").textContent !== "Nova")
    throw Error("Custom character selection");
  settings("keys");
  enterKey($("key-Deepgram"), "test-key");
  document.querySelector('[data-tab="characters"]').click();
  $("characterList").lastElementChild.click();
  if (
    !$("profileKnowledge").value.includes("noon") ||
    !$("profilePrompt").value.includes("librarian")
  )
    throw Error("Profile persistence");
  $("profileProvider").value = "Deepgram";
  $("profileProvider").dispatchEvent(new Event("change"));
  $("profileVoice").click();
  const lastVoice = $("voiceList").lastElementChild;
  lastVoice.querySelector(".voicePreview").click();
  if (audio.out?.config.provider !== "Deepgram")
    throw Error("Character voice preview");
  lastVoice.querySelector(".voiceChoice").click();
  if (audio.out) throw Error("Selection left preview playing");
  $("profileName").value = "Nova 2";
  $("applyProfile").click();
  await saveKeys();
  if (
    name() !== "Nova 2" ||
    speechSettings().tts !== "Deepgram" ||
    !prefs.ready("tts")
  )
    throw Error("Character edit");
  removeChat(current);
  if (current !== original || speechSettings().tts !== "Gemini")
    throw Error("Character isolation");
  settings("keys");
  enterKey($("key-Deepgram"), "");
  await saveKeys();
  console.log(
    "OAC import, custom chat, profile editing and voice isolation OK",
  );
  async function checkLayout(value) {
    $("layout").value = value;
    $("layout").dispatchEvent(new Event("change"));
    for (let i = 0; i < 60 && document.body.dataset.layout !== value; i++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    await new Promise((resolve) => setTimeout(resolve, 120));
    if (document.body.dataset.layout !== value) throw Error("Layout: " + value);
    await bridge.ask("checkBounds", value);
  }
  await bridge.ask("checkBounds", "full");
  for (const el of document.querySelectorAll("header,nav,main,footer"))
    if (el.scrollWidth > el.clientWidth + 2)
      throw Error("Overflow " + el.tagName);
  await checkLayout("small");
  await bridge.ask("preview", "small");
  settings();
  await new Promise((resolve) => setTimeout(resolve, 200));
  if (
    $("prefs").offsetWidth < innerWidth * 0.9 ||
    $("prefs").offsetHeight < innerHeight * 0.88 ||
    document.body.dataset.layout !== "full"
  )
    throw Error("Preferences did not expand");
  $("provider").value = "Claude";
  $("provider").dispatchEvent(new Event("change"));
  $("account").click();
  if ($("browser").hidden || $("connect").textContent !== "Connect local CLI")
    throw Error("Missing local Claude login");
  await bridge.ask("preview", "claude");
  const checkTheme = async (dark) => {
    const expected = dark ? "rgb(11, 11, 15)" : "rgb(250, 247, 243)";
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
  await bridge.ask("preview", "messages");
  render();
  $("talk").click();
  await bridge.ask("preview", "talk");
  $("text").click();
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
  $("profileProvider").value = "Gemini";
  $("profileProvider").dispatchEvent(new Event("change"));
  $("profileVoice").click();
  if (!$("voicePicker").open) throw Error("Voice picker missing");
  $("addVoice").click();
  $("bySample").click();
  if ($("consentFile").disabled)
    throw Error("Missing Gemini consent recording");
  $("backVoices").click();
  enterKey($("voiceSearch"), "puck");
  if ($("voiceList").childElementCount !== 1) throw Error("Voice search");
  const previewButton = $("voiceList").querySelector(".voicePreview");
  previewButton.click();
  if (
    audio.out?.config.voice !== "Puck" ||
    $("profileVoice").textContent === "Puck" ||
    !$("voicePicker").open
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
  if ($("profileVoice").textContent !== "Puck" || $("voicePicker").open)
    throw Error("Voice selection");
  $("cancelProfile").click();
  $("tabs").children[2].click();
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
  $("tabs").children[1].click();
  if ($("secret").value !== "replacement") throw Error("Store to TTS draft");
  await saveKeys();
  if (!prefs.ready("tts") || !prefs.ready("asr"))
    throw Error("Shared saved key");
  settings("asr");
  if (!/^•{16}$/.test($("secret").value)) throw Error("ASR mask");
  enterKey($("secret"), "");
  $("tabs").children[1].click();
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
  if (uploads.images.length) throw Error("Stale uploads");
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
  $("talk").click();
  if (!$("composer").hidden || $("voice").hidden) throw Error("Talk controls");
  $("text").click();
  if (audio.mic || input.value !== "Keep my draft")
    throw Error("Mode change broke text-only session");
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", isComposing: true }),
  );
  if (c.rows.length) throw Error("IME submit");
  input.value = "Hello";
  typed();
  if (!$("prefs").open || $("preview").textContent !== "Hello" || c.rows.length)
    throw Error("Missing setup");
  await bridge.ask("preview", "settings");
  $("cancel").click();
  if (input.value !== "Hello") throw Error("Lost draft");
  typed();
  $("tabs").children[1].click();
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
  $("tabs").children[2].click();
  if ($("provider").value !== "Gemini" || $("secret").value !== "fixture")
    throw Error("ASR selection");
  $("tabs").children[0].click();
  $("account").click();
  if ($("browser").hidden) throw Error("Subscription");
  $("api").click();
  $("secret").value = "fixture";
  $("secret").dispatchEvent(new Event("input"));
  await saveKeys();
  bridge.send("layoutsChecked");
}
