import { Conversation, Updates } from "./core.mjs";
import { AudioSession, captureNode } from "./audio.mjs";
const $ = (id) => document.getElementById(id),
  bridge = window.zw;
const state = await bridge.ask("init");
import { setup } from "./settings.mjs";
const c = new Conversation();
state.settings.llm ??= "OpenAI";
state.settings.methods ??= {};
state.settings.expression ??= "1";
state.settings.acknowledge ??= true;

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
const name = () => (s.character === "yumi" ? "Yumi" : "Mizune");
function notice(text) {
  $("notice").textContent = text;
  if (text && document.body.dataset.layout === "input")
    bridge.send("layout", "small");
}
const pressed = (id, value) => $(id).setAttribute("aria-pressed", !!value);
const image = () => "../" + s.character + ".cover.webp";
function button(label, fn) {
  const b = document.createElement("button");
  b.textContent = label;
  b.onclick = fn;
  return b;
}
function status() {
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
  settings: () => s,
  notice,
  submit,
  stop,
  busy: () => !!c.active,
  canAcknowledge: () =>
    s.acknowledge && avatarVisible && prefs.ready("tts") && !state.smoke,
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
    c.mark(k);
    if (origin && ["playback", "acknowledgment", "progress"].includes(k)) {
      const metric = "voice-end-to-" + k;
      performance.clearMeasures(metric);
      performance.measure(metric, { start: origin });
      if (k === "playback") voiceEnd = null;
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
  listening: (on, manual) => {
    micStatus = on && !manual ? "Starting microphone…" : "";
    listening = on;
    status();
    pressed("hands", on && !manual);
    label("hands", on && !manual ? "End hands-free" : "Start hands-free");
    label("hold", on && manual ? "Release to send" : "Hold to talk");
    pressed("hold", on && manual);
    $("hold").hidden = on && !manual;
    $("mute").disabled = !on;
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
const updates = new Updates((text) => {
  if (!c.active || c.active.text || $("agentPrompt").open) return;
  const row = {
    role: "assistant",
    turn: c.active.turn,
    source: c.active.source,
    text,
    progress: true,
  };
  const follow = log.scrollHeight - log.clientHeight - log.scrollTop < 70;
  c.rows.push(row);
  if (speakTurn && !audio.queue.length) audio.reply(row, true);
  save();
  render(follow);
});
function save() {
  if (s.incognito) return;
  state.history[s.character] = c.rows;
  bridge.send("history", { name: s.character, rows: c.rows });
}
function item(m, last) {
  const el = document.createElement("article");
  el.className = m.role;
  const title = document.createElement("small");
  title.textContent =
    (m.role === "user" ? "You · " + m.source : name()) +
    (m.interrupted ? " · interrupted" : "");
  const body = document.createElement("div");
  body.textContent = m.text || "…";
  el.append(title, body);
  if (m === c.active) streamNode = body;
  else if (m.role === "assistant" && !c.active)
    el.append(
      button("Read aloud", () => {
        if (!prefs.ready("tts")) return settings("tts");
        voiceEnd = null;
        audio.begin();
        audio.reply({ ...m }, true);
      }),
    );
  if (last && !c.active)
    el.append(
      button("Retry", () => {
        if (!prefs.ready("llm")) return settings("llm");
        const q = c.retryQuestion();
        if (q) submit(q.text, q.source, true);
      }),
    );
  log.append(el);
}
function render(scroll = true) {
  log.replaceChildren();
  $("name").textContent = name();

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
    p.textContent = "Type a message or switch to Talk to start a conversation.";
    div.append(
      img,
      title,
      p,
      button("Open settings", () => settings()),
    );
    log.append(div);
  }
  c.rows.forEach((m, i) => item(m, i === c.rows.length - 1));
  if (c.active) item(c.active);
  if (scroll) log.scrollTop = log.scrollHeight;
  status();
}
function stop() {
  updates.stop();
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
function cameraOff(cancel = true) {
  epoch++;
  vision?.stream?.getTracks().forEach((t) => t.stop());
  vision = null;
  $("eyes").hidden = true;
  $("eyes").querySelector("video").srcObject = null;
  pressed("camera", false);
  if (cancel && visual) stop();
}
async function camera(once) {
  $("vision").close();
  cameraOff();
  const v = (vision = { once, attach: once });
  $("eyes").hidden = false;
  pressed("camera", true);
  $("photo").textContent = once ? "Next photo ✓" : "Attach next";
  try {
    if (!(await bridge.ask("permission", "camera"))) throw Error();
    if (v !== vision) return;
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 512 },
        height: { ideal: 384 },
        frameRate: { ideal: 1, max: 2 },
      },
    });
    if (v !== vision) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    v.stream = stream;
    stream.getVideoTracks()[0].onended = () => {
      if (v === vision) cameraOff();
    };
    const video = $("eyes").querySelector("video");
    video.srcObject = stream;
    await video.play();
  } catch {
    if (v === vision) {
      cameraOff();
      notice("Camera unavailable. You can still chat in text.");
    }
  }
}
async function frame() {
  const video = $("eyes").querySelector("video"),
    before = epoch;
  const now = performance.now();
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      video.cancelVideoFrameCallback(handle);
      reject();
    }, 1900);
    const handle = video.requestVideoFrameCallback(() => {
      clearTimeout(timer);
      resolve();
    });
  });
  if (
    before !== epoch ||
    performance.now() - now > 2000 ||
    !video.videoWidth ||
    !vision?.stream?.active
  )
    throw Error();
  const canvas = document.createElement("canvas");
  canvas.width = Math.min(video.videoWidth, 512);
  canvas.height = Math.round(
    (canvas.width * video.videoHeight) / video.videoWidth,
  );
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  vision.attach = false;
  $("photo").textContent = "Attach next";
  if (vision.once) cameraOff(false);
  return canvas.toDataURL("image/jpeg", 0.78);
}
async function submit(text, source, retry = false, lastVoice) {
  if (!text.trim()) return;
  if (!prefs.ready("llm")) {
    if (source === "voice") audio.ui.draft(text);
    return settings("llm", source === "text" ? text : "");
  }
  if (source === "text" || retry) audio.closeMic();
  updates.stop();
  cue = null;
  voiceEnd = lastVoice;
  speakTurn = avatarVisible && prefs.ready("tts");
  if (!speakTurn || !audio.out?.local) audio.stopOutput();
  toolName = "";
  const id = c.start(text, source, retry);
  bridge.send("cancel");
  notice("");
  save();
  render();
  if (speakTurn && !state.smoke) {
    audio.startReply(lastVoice, s.acknowledge);
  }
  updates.start(source === "voice" ? text : undefined, s.hermes);
  visual = !!vision?.attach;
  let photo;
  if (visual) {
    try {
      photo = await frame();
    } catch {
      if (id === c.generation) {
        cameraOff();
        notice("No fresh frame. Attach another photo and retry.");
      }
      return;
    }
  }
  if (id !== c.generation) return;
  bridge.send("agent", {
    id,
    source,
    character: name(),
    history: c.rows
      .filter((m) => !m.progress)
      .slice(-40)
      .map(({ role, text }) => ({ role, text })),
    frame: photo,
  });
}
function typed() {
  if (input.value.trim()) {
    if (!prefs.ready("llm")) return settings("llm", input.value);
    submit(input.value.trim(), "text");
    input.value = "";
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
  $("layout").value = value;
  input.rows = value === "input" ? 1 : 2;
  if (value === "input") {
    notice("");
    cameraOff();
    switchMode("text");
    input.focus();
  }
  log.scrollTop = log.scrollHeight;
}
$("layout").onchange = () => {
  const next = $("layout").value;
  $("layout").value = document.body.dataset.layout;
  bridge.send("layout", next);
};
$("restore").onclick = () => bridge.send("layout", "small");
function switchMode(next) {
  mode = next;
  pressed("text", mode === "text");
  pressed("talk", mode === "talk");
  $("voice").hidden = mode === "text";
  $("composer").hidden = $("hint").hidden = mode === "talk";
  if (mode === "text") audio.closeMic();
  updateSpeaker();
}
function updateSpeaker() {
  $("hands").disabled = s.asr === "OpenRouter";
  $("hands").title =
    s.asr === "OpenRouter"
      ? "OpenRouter supports hold to talk only"
      : $("hands").getAttribute("aria-label");
  $("visionProvider").textContent = s.llm;
  $("route").textContent =
    "Audio → " +
    s.asr +
    " · Replies → " +
    (avatarVisible && prefs.ready("tts") ? s.tts : "text") +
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
function listen(manual) {
  if (!prefs.ready("llm")) return settings("llm");
  if (!prefs.ready("asr")) return settings("asr");
  audio.listen(manual);
}
const hold = $("hold");
hold.onpointerdown = (e) => {
  if (e.button === 0) {
    hold.setPointerCapture(e.pointerId);
    listen(true);
  }
};
hold.onlostpointercapture = () => audio.release();
hold.onkeydown = (e) => {
  if ([" ", "Enter"].includes(e.key) && !e.repeat) listen(true);
};
hold.onkeyup = () => audio.release();
hold.onblur = () => {
  if (audio.mic?.config.manual) audio.closeMic();
};

$("hands").onclick = () => (audio.mic ? audio.closeMic() : listen(false));
$("mute").onclick = () => audio.closeMic();
$("mute").disabled = true;
$("stop").onclick = () => {
  audio.closeMic();
  stop();
};
$("camera").onclick = () => (vision ? cameraOff() : $("vision").showModal());
$("once").onclick = () => camera(true);
$("session").onclick = () => camera(false);
$("back").onclick = () => $("vision").close();
$("photo").onclick = () => {
  vision.attach = true;
  $("photo").textContent = "Next photo ✓";
};
$("off").onclick = () => cameraOff();
const prefs = setup({
  state,
  audio,
  current: () => s,
  apply(next, send) {
    const reset =
      s.character !== next.character || s.incognito !== next.incognito;
    if (s.hermes !== next.hermes && c.active && !reset) stop();
    if (reset) {
      stop();
      $("drafts").replaceChildren();
    }
    s = next;
    if (reset) c.rows = s.incognito ? [] : state.history[s.character] || [];
    notice("");
    switchMode(mode);
    render();
    input.focus();
    if (send) typed();
  },
});
function settings(tab = "llm", message = "") {
  speakTurn = false;
  cue = null;
  status();
  audio.closeMic();
  cameraOff();
  audio.stopOutput();
  if (document.body.dataset.layout === "input") bridge.send("layout", "small");
  prefs.open(tab, message);
}
$("settings").onclick = () => settings();
$("clear").onclick = () => {
  if (confirm("Delete this conversation?")) {
    stop();
    c.rows = [];
    save();
    render();
    prefs.close();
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
  if (kind === "avatarVisible") {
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
      smokeStage = "voice";
      switchMode("talk");
      audio.ui.listening(true, false);
      bridge.send("handsFree", true);
      audio.ui.micState("connecting");
      bridge.send("layout", "hidden");
      submit("What time is it?", "voice");
    }
  }
  if (kind === "layout") showLayout(v);
  if (kind === "chatHidden") {
    if (audio.mic?.config.manual) audio.closeMic();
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
  if (kind === "question") showQuestion(v);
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
    if (v.kind === "toolComplete") {
      updates.completed++;
      toolName = "";
      status();
      return;
    }
    if (v.kind === "message" || v.kind === "tool") {
      if (previous.text && speakTurn) audio.reply(previous, true);
      if (v.kind === "tool") {
        toolName = "Hermes · " + v.text.replaceAll("_", " ");
        updates.tool(v.text);
      }
      if (previous.text) save();
      render(follow);
      return;
    }
    toolName = "";
    updates.stop();
    if (v.kind === "delta") {
      if (speakTurn) audio.reply(c.active);
      else if (avatarVisible && first) audio.ui.react(c.active.cue);
      streamNode.textContent = c.active.text;
      if (follow) log.scrollTop = log.scrollHeight;
    } else {
      visual = false;
      if (v.kind === "auth") {
        audio.stopOutput();
        const q = c.rows.at(-1);
        if (
          q?.role === "user" &&
          q.source === "text" &&
          !input.value &&
          !$("prefs").open
        ) {
          input.value = q.text;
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
        if (c.rows.at(-1)?.text !== "Offline replay complete.")
          throw Error("Stream failed");
        if (smokeStage === "hidden") {
          if (audio.out) throw Error("Hidden avatar spoke");
          smokeStage = "showing";
          $("speaker").click();
        } else {
          if (!audio.out?.finished || audio.out.report)
            throw Error("Visible avatar did not speak");
          if (smokeStage === "voice") {
            if (
              !audio.out.progress ||
              c.rows.at(-2)?.text !== "Let me check the time." ||
              audio.queue[0]?.row.text !== "Offline replay complete."
            )
              throw Error("Talk notice did not precede the answer");
            console.log("Talk clock notice and queued reply OK");
          }
          bridge.send("smoke", smokeStage);
        }
      }
    }
  }
});
c.rows = s.incognito ? [] : state.history[s.character] || [];
switchMode("text");
showLayout(state.layout);
render();
input.focus();
if (state.smoke) {
  const ctx = new AudioContext({ sampleRate: 48000 });
  const node = await captureNode(ctx, false);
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
  // Measure the local branch on the real Web Audio clock. Mute only after
  // the analyser, so the probe doesn't play into the user's room.
  const end = performance.now();
  audio.begin(undefined, undefined, true);
  const probe = audio.out;
  const mute = probe.ctx.createGain();
  mute.gain.value = 0;
  probe.analyser.disconnect();
  probe.analyser.connect(mute).connect(probe.ctx.destination);
  await probe.ctx.resume();
  audio.acknowledge(end);
  while (!probe.heardAck && performance.now() - end < 1000)
    await new Promise((resolve) => setTimeout(resolve, 20));
  audio.stopOutput();
  const latency = performance
    .getEntriesByName("voice-end-to-acknowledgment")
    .at(-1)?.duration;
  if (!(latency < 800)) throw Error("Local acknowledgment missed 800 ms");
  console.log(
    "Local acknowledgment (simulated endpoint, ms)",
    Math.round(latency),
  );
  await document.fonts.ready;
  await bridge.ask("preview", "chat");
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
    if (el.offsetWidth < innerWidth - 4) throw Error("Narrow " + el.tagName);
  await checkLayout("small");
  await checkLayout("input");
  if (
    log.offsetHeight ||
    !input.offsetHeight ||
    $("composer").getBoundingClientRect().bottom > innerHeight
  )
    throw Error("Input layout clipped");
  await checkLayout("full");
  bridge.send("layoutsChecked");
  console.log("Chat layout checks passed");
  settings("other");
  if (!$("hermes").checked) throw Error("Agent default");
  $("hermes").click();
  await saveKeys();
  settings("other");
  if ($("hermes").checked) throw Error("Agent switch did not save");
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
  enterKey($("secret"), "test-value");
  $("tabs").children[2].click();
  $("provider").value = "Gemini";
  $("provider").dispatchEvent(new Event("change"));
  if ($("secret").value !== "test-value") throw Error("TTS to ASR draft");
  keysTab.click();
  if (
    $("keyList").childElementCount !== 6 ||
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
  $("apply").click();
}
