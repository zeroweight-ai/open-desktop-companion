const {
  app,
  BrowserWindow,
  desktopCapturer,
  ipcMain,
  globalShortcut,
  Menu,
  Tray,
  nativeImage,
  nativeTheme,
  screen,
  powerMonitor,
  session,
  shell,
  systemPreferences,
} = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  agent = require("./agent.cjs");

const { MotionWorker } = require("./motion.cjs");
const motion = new MotionWorker((msg) => {
  if (msg.kind === "ready") {
    if (smoke) {
      console.log("ONNX", msg.providers);
      if (chatOK === "voice") finish();
    }
  } else if (msg.kind === "frames") send("motion", msg);
  else if (msg.kind !== "loading")
    // Lip sync falls back to audio level, so there is nothing for users to do.
    console.warn("Avatar motion unavailable");
});
const chats = require("./chats.cjs");
const bonds = require("./bonds.cjs");
const updater = require("./updater.cjs");
const smoke = process.argv.includes("--smoke");
if (smoke)
  app.setPath(
    "userData",
    fs.mkdtempSync(path.join(app.getPath("temp"), "zw-")),
  );
const home = app.getPath("userData");
const profiles = require("./characters.cjs");
const avatars = require("./avatars.cjs")(home);
const file = path.join(home, "companion.json");
let state = {
  positions: {},
  settings: {
    character: Object.keys(profiles.defaults)[0],
    asr: "Deepgram",
    tts: "Gemini",
  },
  history: {},
};
if (!smoke && fs.existsSync(file)) {
  try {
    state = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    fs.renameSync(file, file + ".damaged-" + Date.now());
  }
}
state.settings.characters = require("./legacy.cjs").refresh(
  profiles.upgrade(state.settings.characters),
);
// One record per character, so nothing is shared between them.
state.bonds ??= {};
function bondOf(id) {
  if (!Object.hasOwn(state.settings.characters, id)) return;
  return (state.bonds[id] ??= bonds.create());
}
function bondChanged(id) {
  persist();
  send("bond", { id, bond: state.bonds[id] });
}
state.settings.hermes ??= true;
delete state.settings.acknowledge;
for (const [role, fallback] of Object.entries({
  llm: "OpenAI",
  tts: "Gemini",
  asr: "Deepgram",
})) {
  if (state.settings[role] !== "OpenRouter") continue;
  state.settings[role] = fallback;
  if (state.settings.methods) delete state.settings.methods[role];
}
// Claude connects with an API key only.
if (state.settings.llm === "Claude" && state.settings.methods?.llm)
  state.settings.methods.llm = "key";
chats.initialize(state, state.settings.character);
// Earlier versions saved gesture tags they didn't recognize.
for (const { rows } of state.chats)
  for (const row of rows)
    if (row.role === "assistant" && row.text)
      row.text = require("./dialogue.cjs").withoutCues(row.text);
let character = state.settings.incognito
  ? state.settings.character
  : chats.activeChat(state).character;
function showCharacter(next) {
  if (!Object.hasOwn(state.settings.characters, next) || next === character)
    return;
  character = next;
  if (!smoke) load();
}
const themes = ["dark", "light", "system"];
function applyTheme(theme = state.settings.theme) {
  nativeTheme.themeSource = themes.includes(theme) ? theme : "light";
}
let panel, quick, avatar, tray, drag, quitting, media, radio;
let probeId,
  probeEnded = false;
function smokeAudio(emit) {
  return (v) => {
    if (v.kind !== "open") return;
    const pcm = Int16Array.from({ length: 72000 }, (_, i) =>
      Math.round(8000 * Math.sin(i / 20) * Math.sin(i / 2300)),
    );
    const base = { lane: "out", id: v.id };
    emit("radio", {
      ...base,
      event: "pcm",
      offset: 0,
      data: new Uint8Array(pcm.buffer),
    });
    emit("radio", { ...base, event: "done" });
  };
}
let question;
function promptAgent(kind, value, signal) {
  if (signal.aborted || question) return false;
  if (!panel.isVisible() || layout === "input") open();
  return new Promise((resolve) => {
    const token = crypto.randomUUID();
    const finish = (reply) => {
      signal.removeEventListener("abort", cancel);
      question = null;
      send("closeQuestion", token);
      resolve(reply);
    };
    const cancel = () => finish(false);
    question = { token, finish };
    signal.addEventListener("abort", cancel, { once: true });
    send("question", { kind, value, token });
  });
}
function prepareAgent() {
  if (smoke || !state.settings.hermes) agent.warm(home);
  if (!smoke)
    agent.configure(home, state.settings.hermes, state.settings.incognito);
}
function persist() {
  if (smoke) return true;
  try {
    fs.writeFileSync(file + ".tmp", JSON.stringify(state), { mode: 0o600 });
    fs.renameSync(file + ".tmp", file);
    return true;
  } catch {
    send("notice", "Couldn’t save your chats. Check your disk space.");
  }
}
function send(...args) {
  if (panel && !panel.isDestroyed()) panel.webContents.send("update", ...args);
}
function pose(...args) {
  if (!avatar?.isDestroyed()) avatar.webContents.send("update", ...args);
}
const connections = require("./connections.cjs")(home, smoke);
const { key, entry: ensure } = connections;
const release = require("../package.json");
// Squirrel replaces a macOS app only when both versions share a real signature.
function signed() {
  if (smoke || !app.isPackaged || process.platform !== "darwin") return false;
  const bundle = path.resolve(process.execPath, "../../..");
  const { stderr } = require("node:child_process").spawnSync(
    "/usr/bin/codesign",
    ["-dv", bundle],
    { encoding: "utf8", timeout: 5000 },
  );
  return /^TeamIdentifier=(?!not set)/m.test(stderr || "");
}
const updates = updater({
  version: release.version,
  feed:
    release.updates.feed +
    "/update-" +
    process.platform +
    "-" +
    process.arch +
    ".json",
  page: release.updates.page,
  installer: signed() ? require("electron").autoUpdater : null,
  openPage: (page) => shell.openExternal(page),
  // quitAndInstall closes the windows itself, so stop background work first.
  beforeInstall: async () => {
    await Promise.resolve(shutdown()).catch(() => {});
  },
  notify(value) {
    send("updater", value);
    tray?.setContextMenu(menu());
  },
});
const options = {
  show: false,
  webPreferences: {
    preload: path.join(__dirname, "preload.cjs"),
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    backgroundThrottling: false,
  },
};
// The renderer sends the animated mesh envelope in units of model height.
// Use the display as a scale reference, leaving space for the floating input.
let avatarExtent = { width: 1, height: 1 };
function avatarBounds(display, position, inputHeight = quick.getSize()[1]) {
  const d = display.workArea;
  const reserve =
    layout === "input"
      ? inputHeight
      : // The chat keeps a clear column for the character, except when narrow.
        layout === "full" && panel.isVisible() && d.width < 890
        ? 136
        : 0;
  const available = Math.max(1, d.height - reserve);
  const scale = Math.min(
    d.height * 0.41,
    d.width / avatarExtent.width,
    available / avatarExtent.height,
  );
  const width = Math.min(
    d.width,
    Math.max(
      layout === "input" ? 260 : 1,
      Math.round(avatarExtent.width * scale),
    ),
  );
  const height = Math.round(avatarExtent.height * scale);
  const right = d.x + d.width - width,
    bottom = d.y + available - height;
  return {
    x: Math.max(d.x, Math.min(right, position?.x ?? right)),
    y: Math.max(d.y, Math.min(bottom, position?.y ?? bottom)),
    width,
    height,
  };
}
function place(
  display = screen.getAllDisplays().find((d) => d.id === state.last) ||
    screen.getPrimaryDisplay(),
  inputHeight,
) {
  const bounds = avatarBounds(
    display,
    state.positions[display.id],
    inputHeight,
  );
  // The art ends at the waist, so near the bottom of the screen let the
  // character stand on the edge instead of floating just above it.
  const floor = avatarBounds(display, null, inputHeight).y;
  if (floor - bounds.y < 180) bounds.y = floor;
  avatar.setBounds(bounds);
  if (layout === "input")
    quick.setBounds({
      x: bounds.x,
      y: bounds.y + bounds.height,
      width: bounds.width,
      height: inputHeight ?? quick.getSize()[1],
    });
}
let layout = "full",
  settingsLayout;
function arrange(next = layout) {
  if (panel.isFullScreen()) {
    panel.once("leave-full-screen", () => arrange(next));
    panel.setFullScreen(false);
    return;
  }
  const display = screen.getDisplayMatching(avatar.getBounds());
  const wasQuick = quick.isVisible();
  layout = next;
  place(display);
  const a = avatar.getBounds();
  const d = display.workArea;
  const compact = next === "input";
  const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
  if (panel.isMaximized()) panel.unmaximize();
  if (compact) {
    if (!avatar.isVisible()) avatar.showInactive();
    panel.hide();
    quick.show();
    send("layout", layout);
    return;
  }
  quick.hide();
  let bounds = d;
  if (next === "small") {
    const width = Math.min(444, d.width),
      height = Math.min(688, d.height);
    bounds = {
      x: clamp(
        a.x - width - 10 >= d.x ? a.x - width - 10 : a.x + a.width + 10,
        d.x,
        d.x + d.width - width,
      ),
      y: clamp(a.y + a.height - height, d.y, d.y + d.height - height),
      width,
      height,
    };
  }
  panel.setBounds(bounds);
  if (wasQuick) panel.show();
  send("layout", layout);
}
function open(settings = false) {
  prepareAgent();
  if (layout === "input") arrange("small");
  else if (!panel.isVisible()) arrange();
  panel.show();
  panel.focus();
  send(settings ? "settings" : "focus");
}
let loadedCharacter;
function load() {
  loadedCharacter = character;
  avatar.setIgnoreMouseEvents(true, { forward: true });
  avatar.loadFile("dist/ui/avatar.html", {
    search: character + (smoke ? "&test" : ""),
  });
}
let handsFree = false;
const micLabels = {
  connecting: "Connecting to speech recognition",
  connected: "Speech recognition connected",
  idle: "Listening locally · Speech recognition paused",
  reconnecting: "Reconnecting to speech recognition",
};
function showMic(state) {
  const label = micLabels[state];
  pose("micState", label ? { state, label } : null);
  tray?.setToolTip(label ? "ZeroWeight · " + label : "ZeroWeight");
}
function setHandsFree(enabled) {
  if (handsFree === enabled) return;
  handsFree = enabled;
  if (!enabled) showMic(null);
  tray?.setContextMenu(menu());
}
function hideChat() {
  if (layout === "input") {
    quick.hide();
    arrange("small");
  }
  media = null;
  send("chatHidden");
  if (!avatar.isVisible()) {
    place();
    avatar.showInactive();
  }
  panel.hide();
}
function sleep() {
  setHandsFree(false);
  motion.cancel();
  connections.cancel();
  media = null;
  radio({ kind: "reset" });
  agent.stop();
  send("sleep");
}
function hide() {
  if (settingsLayout) settingsLayout.restoreAvatar = false;
  sleep();
  quick.hide();
  panel.hide();
  avatar.hide();
}
function menu() {
  return Menu.buildFromTemplate([
    { label: "Open chat", click: () => open() },
    { label: "Hide chat", click: hideChat },
    ...(handsFree ? [{ label: "End hands-free", click: sleep }] : []),
    { label: "Settings…", click: () => open(true) },
    {
      label: "Show companion",
      click: () => {
        if (quick.isVisible()) return arrange();
        place();
        avatar.showInactive();
      },
    },
    { label: "Hide everything", click: hide },
    { type: "separator" },
    ...(["ready", "available"].includes(updates.state().status)
      ? [
          {
            label:
              updates.state().status === "ready"
                ? "Restart to update"
                : "Download update",
            click: () => updates.install(),
          },
        ]
      : []),
    { label: "Quit ZeroWeight", click: () => app.quit() },
  ]);
}
const macPane =
  "x-apple.systempreferences:com.apple.preference.security?Privacy_";
const privacyPanes = {
  microphone: [macPane + "Microphone", "ms-settings:privacy-microphone"],
  camera: [macPane + "Camera", "ms-settings:privacy-webcam"],
  screen: [macPane + "ScreenCapture"],
};
ipcMain.handle("request", async ({ sender }, kind, v) => {
  if (
    kind === "avatarData" &&
    sender === avatar.webContents &&
    v === loadedCharacter
  ) {
    const token = state.settings.characters[v]?.avatar;
    return token ? avatars.read(token) : null;
  }
  if (kind === "idle" && sender === avatar.webContents)
    return profiles.idle(v, state.settings.characters[v]);
  if (sender !== panel.webContents) return;
  if (smoke && kind === "checkBounds") {
    const b = (v === "input" ? quick : panel).getBounds(),
      a = avatar.getBounds();
    const d = screen.getDisplayMatching(a).workArea;
    console.log("Layout", v, b, d);
    if (v === "input") {
      const fits = await quick.webContents.executeJavaScript(`(() => {
        const rect = document.getElementById("composer").getBoundingClientRect();
        return rect.width === innerWidth && rect.height === innerHeight &&
          document.getElementById("input").clientWidth > 100 &&
          getComputedStyle(document.documentElement).backgroundColor === "rgba(0, 0, 0, 0)";
      })()`);
      if (!fits) throw Error("Floating input clipped or opaque");
      for (const [text, height] of [
        ["Wrapped words ".repeat(5), null],
        ["line\n".repeat(10), 170],
        ["Floating draft", 50],
      ]) {
        const fitsDraft = await quick.webContents
          .executeJavaScript(`(async () => {
          const field = document.getElementById("input");
          field.value = ${JSON.stringify(text)};
          field.dispatchEvent(new Event("input"));
          const expected = document.getElementById("composer").offsetHeight;
          for (let i = 0; i < 60 && innerHeight !== expected; i++)
            await new Promise(resolve => setTimeout(resolve, 16));
          return innerHeight === expected &&
            (${height} === null ? expected > 50 && expected < 170 : expected === ${height}) &&
            (expected !== 170 || field.scrollHeight > field.clientHeight);
        })()`);
        const field = quick.getBounds(),
          anchor = avatar.getBounds();
        if (
          !fitsDraft ||
          field.y !== anchor.y + anchor.height ||
          field.y + field.height > d.y + d.height
        )
          throw Error("Floating input did not fit draft: " + field.height);
      }
    }
    if (
      panel.isFullScreen() ||
      layout !== v ||
      (v === "full" && Object.keys(d).some((k) => Math.abs(b[k] - d[k]) > 2)) ||
      (v === "small" && b.width > 444) ||
      (v === "input" &&
        (panel.isVisible() ||
          !quick.isVisible() ||
          b.y !== a.y + a.height ||
          b.y + b.height > d.y + d.height ||
          b.x + b.width / 2 !== a.x + a.width / 2))
    )
      throw Error("Window bounds: " + v);
    return;
  }
  if (smoke && kind === "preview" && !app.isPackaged) {
    await new Promise((r) => setTimeout(r, 120));
    const img = await panel.webContents.capturePage();
    fs.writeFileSync(
      ".build/" + (v === "chat" ? "empty" : v.replace(/[^a-z-]/g, "")) + ".png",
      img.resize({ width: panel.getSize()[0] }).toPNG(),
    );
    return;
  }
  if (kind === "init") {
    const status = await connections.action("status");
    // Older profiles also persisted the implicit Cartesia default on avatar moves.
    if (
      !state.settings.tts ||
      (state.settings.tts === "Cartesia" &&
        !state.settings.methods?.tts &&
        !status.keys.includes("Cartesia") &&
        !state.settings.voices?.Cartesia)
    )
      state.settings.tts = "Gemini";
    return {
      ...state,
      layout,
      smoke,
      connections: status,
      avatarVisible: avatar.isVisible(),
      update: updates.state(),
    };
  }
  if (kind === "voices" && !smoke)
    return require("./voices.cjs")(v, key).catch(() => null);
  if (kind === "transcribe" && !smoke)
    return require("./transcribe.cjs")(v, state.settings.asr, key);
  if (kind === "connection")
    return connections.action(v.kind, v.provider, v.key);
  if (kind === "update")
    return v === "install" ? updates.install() : updates.check();
  if (kind === "save") {
    const previous = state.settings;
    let files;
    try {
      if (smoke && Object.values(v.keys).some((key) => key.includes("•")))
        return false;
      files = avatars.stage(previous.characters, v.settings, v.uploads);
      if (!smoke)
        for (const [name, value] of Object.entries(v.keys)) {
          if (value === "") await ensure(name).deleteCredential();
          else if (value) await ensure(name).setPassword(value);
        }

      if (
        state.settings.hermes !== v.settings.hermes ||
        state.settings.incognito !== v.settings.incognito
      )
        agent.stop();
      if (!state.settings.incognito && v.settings.incognito)
        agent.configure(home, false);
      state.settings = v.settings;
      if (!smoke) prepareAgent();
      if (!persist()) throw Error();
    } catch {
      state.settings = previous;
      files?.rollback();
      return false;
    }
    files.commit();
    pose("idle", profiles.idle(character, v.settings.characters[character]));
    if (
      previous.characters[character]?.avatar !==
        state.settings.characters[character]?.avatar &&
      !smoke
    )
      load();
    return true;
  }
  if (
    !smoke &&
    panel.isVisible() &&
    kind === "permission" &&
    ["camera", "microphone"].includes(v)
  ) {
    const ok =
      process.platform !== "darwin" ||
      (await systemPreferences.askForMediaAccess(v));
    if (ok && panel.isVisible())
      media = {
        kind: v === "camera" ? "video" : "audio",
        until: Date.now() + 5000,
      };
    return ok;
  }
});
ipcMain.on("event", ({ sender }, kind, v) => {
  if (sender === quick.webContents && quick.isVisible()) {
    if (kind === "quickHeight" && Number.isInteger(v) && v >= 50 && v <= 170) {
      const display = screen.getDisplayMatching(avatar.getBounds());
      place(display, v);
    }
    if (kind === "dismiss") hideChat();
    if (
      ["draft", "quickMessage"].includes(kind) &&
      typeof v === "string" &&
      v.length <= 8000
    )
      send(kind, v);
    return;
  }
  if (sender === avatar.webContents) {
    if (smoke && kind === "clipped") {
      console.error("Clipped avatar", v);
      app.exit(1);
    }
    if (
      kind === "avatarSize" &&
      v?.name === loadedCharacter &&
      [v.width, v.height].every((n) => Number.isFinite(n) && n > 0 && n < 10)
    ) {
      avatarExtent = v;
      if (!drag) place(screen.getDisplayMatching(avatar.getBounds()));
      if (smoke)
        console.log("Avatar fitted", loadedCharacter, avatar.getBounds());
      return;
    }
    const p =
      kind === "down" || kind === "drag" ? screen.getCursorScreenPoint() : null;
    if (kind === "hit" && !drag)
      avatar.setIgnoreMouseEvents(!v, { forward: true });
    if (kind === "down") drag = { p, a: avatar.getBounds() };
    if (kind === "drag" && drag) {
      const dx = p.x - drag.p.x,
        dy = p.y - drag.p.y;
      if (drag.moved || Math.hypot(dx, dy) > 5) {
        drag.moved = true;
        const display = screen.getDisplayNearestPoint(p);
        const bounds = avatarBounds(display, {
          x: drag.a.x + dx,
          y: drag.a.y + dy,
        });
        avatar.setBounds(bounds);
        if (quick.isVisible())
          quick.setBounds({
            x: bounds.x,
            y: bounds.y + bounds.height,
            width: bounds.width,
            height: quick.getSize()[1],
          });
      }
    }
    if (kind === "up" && drag) {
      if (drag.moved) {
        const a = avatar.getBounds(),
          d = screen.getDisplayMatching(a);
        state.positions[d.id] = { x: a.x, y: a.y };
        state.last = d.id;
        place(d);
        if (quick.isVisible()) arrange();
        persist();
      } else open();
      drag = null;
    }
    if (kind === "menu") menu().popup();
    if (kind === "broken")
      send(
        "notice",
        "Your companion couldn’t appear. Quit and reopen ZeroWeight.",
      );
    if (kind === "singleNod" && smoke) {
      console.log("Rendered nod and recovery from untagged Vietnamese request");
      send("singleNod");
    }
    if (kind === "doubleNod" && smoke) {
      console.log("Rendered two head dips and recoveries from streamed cue");
      nodChecked = true;
      finish();
    }
    if (kind === "rendered" && smoke) verify(v);
    if (kind === "animated" && smoke && chatOK === "animating") {
      console.log("ONNX poses rendered", v);
      chatOK = "animated";
      finish();
    }
    return;
  }
  if (sender !== panel.webContents) return;
  if (smoke && kind === "probeAudio") {
    probeId = v;
    radio({ lane: "out", id: v, kind: "open" });
  }
  if (smoke && kind === "radio" && probeId && v.id === probeId) {
    if (v.kind === "played") radio(v);
    if (v.kind === "close") {
      radio(v);
      probeEnded = true;
      console.log("Disk playback completed");
      finish();
    }
  }
  if (kind === "previewTheme" && settingsLayout) applyTheme(v);
  if (kind === "preferences") {
    if (v && !settingsLayout) {
      settingsLayout = {
        layout,
        bounds: panel.getBounds(),
        maximized: panel.isMaximized(),
        restoreAvatar: avatar.isVisible(),
      };
      if (settingsLayout.restoreAvatar) avatar.hide();
      if (
        layout !== "full" ||
        panel.getSize()[0] < 900 ||
        panel.getSize()[1] < 660
      )
        arrange("full");
    } else if (!v && settingsLayout) {
      applyTheme();
      const previous = settingsLayout;
      if (layout !== previous.layout) arrange(previous.layout);
      if (previous.maximized) panel.maximize();
      else if (!panel.isFullScreen()) panel.setBounds(previous.bounds);
      if (previous.restoreAvatar && !avatar.isVisible()) avatar.showInactive();
      settingsLayout = null;
      send("avatarVisible", avatar.isVisible());
    }
  }
  if (kind === "link" && typeof v === "string" && URL.canParse(v)) {
    const url = new URL(v);
    if (["https:", "http:"].includes(url.protocol))
      shell
        .openExternal(url.href)
        .catch(() => send("notice", "Couldn’t open that link."));
  }
  // Only these panes can be opened, and only by name.
  if (kind === "privacy" && Object.hasOwn(privacyPanes, v)) {
    const pane = privacyPanes[v][process.platform === "win32" ? 1 : 0];
    if (pane)
      shell
        .openExternal(pane)
        .catch(() => send("notice", "Open your system’s privacy settings."));
  }
  if (kind === "answer" && question && v.token === question.token)
    question.finish(v.reply);
  if (kind === "handsFree" && (!v || panel.isVisible()))
    setHandsFree(v === true);
  if (kind === "micState" && handsFree && Object.hasOwn(micLabels, v))
    showMic(v);
  if (kind === "draft" && quick.isVisible())
    quick.webContents.send("update", "draft", v);
  if (kind === "layout") {
    if (v === "hidden") hideChat();
    else if (["full", "small", "input"].includes(v)) arrange(v);
  }
  if (kind === "motion" && avatar.isVisible()) motion.push(v);
  if (kind === "pose") pose(kind, v);
  if (kind === "privateCharacter" && state.settings.incognito) showCharacter(v);
  if (kind === "chat" && !state.settings.incognito && chats.update(state, v)) {
    showCharacter(chats.activeChat(state).character);
    persist();
  }
  if (kind === "agent" && (panel.isVisible() || quick.isVisible() || handsFree))
    agent.run(
      {
        ...v,
        characterId: character,
        profile: state.settings.characters[character],
        companions: {
          characters: state.settings.characters,
          bond: bondOf,
          note(id, note) {
            const bond = bondOf(id);
            if (bond && bonds.note(bond, note)) bondChanged(id);
          },
          talked(id) {
            const bond = bondOf(id);
            if (!bond) return;
            bonds.talked(bond);
            bondChanged(id);
          },
        },
        hermes: state.settings.hermes,
        private: !!state.settings.incognito,
        provider: state.settings.llm || "OpenAI",
        method: state.settings.methods?.llm,
        model: state.settings.model,
      },
      home,
      key,
      send,
      smoke,
      promptAgent,
    );
  if (kind === "cancel") agent.stop();
  if (kind === "forget" && Object.hasOwn(state.bonds, v?.id)) {
    if (v.all) state.bonds[v.id] = bonds.create();
    else if (typeof v.about === "string")
      bonds.forget(state.bonds[v.id], v.about);
    bondChanged(v.id);
  }
  if (kind === "avatarVisible") {
    if (v) {
      place();
      avatar.showInactive();
    } else avatar.hide();
  }
  if (
    kind === "radio" &&
    !smoke &&
    (panel.isVisible() ||
      quick.isVisible() ||
      handsFree ||
      v.kind === "close" ||
      v.kind === "played")
  ) {
    const role = v.lane === "mic" ? "asr" : "tts";
    if (role === "tts" && v.kind === "open" && v.preview) {
      if (
        ![
          "Gemini",
          "Cartesia",
          "ElevenLabs",
          "Deepgram",
          "OpenRouter",
        ].includes(v.provider)
      )
        return;
      radio(v);
      return;
    }
    radio({
      ...v,
      testKey: undefined,
      provider: profiles.speech(state.settings, character)[role],
      method: state.settings.methods?.[role],
    });
  }
  if (kind === "hide") hide();
  if (kind === "layoutsChecked" && smoke) layoutsChecked.resolve();
  if (kind === "smoke" && smoke) {
    console.log("Offline chat completed", v);
    chatOK = v;
    finish();
  }
});
let nodChecked = false,
  chatOK = false,
  models = 0;
const layoutsChecked = Promise.withResolvers();
async function verify([name, count, total, point]) {
  // Moving the avatar window during the synthetic pointer probe resets hover.
  await layoutsChecked.promise;
  if (avatarExtent.name !== name)
    throw Error("Missing avatar measurements for " + name);
  const web = avatar.webContents;
  const move = async (x, y) => {
    web.sendInputEvent({ type: "mouseMove", x, y });
    await new Promise((r) => setTimeout(r, 280));
    return web.executeJavaScript(
      "document.querySelector('canvas').dataset.hit",
    );
  };
  const inside = await move(...point),
    outside = await move(1, 1);
  console.log("Alpha test", inside, outside);
  if (inside !== "true" || outside !== "false") return app.exit(1);
  console.log("WebGL", name, count, total);
  if (!count || count >= total) return app.exit(1);
  models++;
  const builtins = Object.keys(profiles.defaults);
  if (models < builtins.length) {
    character = builtins[models];
    load();
  } else if (models === builtins.length) {
    character = Object.keys(state.settings.characters).find(
      (id) => state.settings.characters[id].avatar,
    );
    if (!character) throw Error("Missing imported avatar");
    load();
  } else finish();
}
async function finish() {
  if (models > Object.keys(profiles.defaults).length && chatOK) {
    if (chatOK === "typed") {
      send("checkVisibility");
      return;
    }
    if (chatOK === "voice") {
      if (!motion.meta) return;
      chatOK = "animating";
      if (!handsFree || panel.isVisible() || !avatar.isVisible())
        return app.exit(1);
      const colors = new Set();
      for (const state of [
        "connecting",
        "connected",
        "idle",
        "reconnecting",
        "connected",
      ]) {
        if (state !== "connecting") showMic(state);
        const dot = await avatar.webContents.executeJavaScript(`(() => {
          const el = document.getElementById("mic");
          if (!el.offsetWidth || el.childElementCount) return null;
          return { label: el.ariaLabel, color: getComputedStyle(el).backgroundColor };
        })()`);
        if (dot?.label !== micLabels[state] || dot.color === "rgba(0, 0, 0, 0)")
          throw Error("Missing microphone dot for " + state);
        colors.add(dot.color);
      }
      if (colors.size !== Object.keys(micLabels).length)
        throw Error("Microphone dot colors must be distinct");
      console.log("Hidden chat microphone states OK");
      send("motionProbe");
      return;
    }
    if (chatOK !== "animated" || !probeEnded || !nodChecked) return;
    setHandsFree(false);
    if (
      await avatar.webContents.executeJavaScript(
        "document.querySelector('#mic').getClientRects().length",
      )
    )
      throw Error("Microphone dot still visible");
    open();
    arrange("full");
    const seat = avatar.getBounds(),
      floor = panel.getBounds();
    if (seat.y + seat.height !== floor.y + floor.height)
      throw Error("Avatar floats above the bottom of the chat");
    if (!app.isPackaged) {
      for (const [win, id] of [
        [avatar, "avatar"],
        [panel, "chat"],
      ]) {
        const img = await win.webContents.capturePage();
        fs.writeFileSync(
          ".build/" + id + ".png",
          img.resize({ width: win.getSize()[0] }).toPNG(),
        );
      }
    }
    const samples = app
      .getAppMetrics()
      .map((m) => [m.type, m.memory.workingSetSize]);
    if (process.platform === "darwin" && agent.pid()) {
      const rss = Number(
        require("node:child_process")
          .execFileSync("/bin/ps", ["-o", "rss=", "-p", String(agent.pid())])
          .toString()
          .trim(),
      );
      samples.push(["Python", rss]);
      if (motion.child?.pid)
        samples.push([
          "Motion",
          Number(
            require("node:child_process")
              .execFileSync("/bin/ps", [
                "-o",
                "rss=",
                "-p",
                String(motion.child.pid),
              ])
              .toString()
              .trim(),
          ),
        ]);
    }
    console.log("Chat streaming OK", samples);
    app.quit();
  }
}
function shutdown() {
  quitting = true;
  updates.stop();
  connections.cancel();
  agent.quit();
  motion.quit();
  return radio?.({ kind: "reset" });
}
app.on("before-quit", (event) => {
  if (quitting) return;
  const closing = shutdown();
  if (closing) {
    event.preventDefault();
    closing.finally(() => app.quit());
  }
});
app.on("activate", () => {
  if (panel) open();
});
if (!smoke && !app.requestSingleInstanceLock()) app.quit();
else
  app.whenReady().then(() => {
    applyTheme();
    radio = require("./playback.cjs")(
      path.join(home, "temporary-speech"),
      send,
      smoke ? smokeAudio : (emit) => require("./speech.cjs")(key, emit),
    );
    motion.warm();
    session.defaultSession.setDisplayMediaRequestHandler(
      async (request, respond) => {
        if (
          smoke ||
          request.frame !== panel.webContents.mainFrame ||
          !panel.isVisible() ||
          !request.userGesture ||
          !request.videoRequested ||
          request.audioRequested
        )
          return respond({});
        try {
          const sources = await desktopCapturer.getSources({
            types: ["screen", "window"],
            thumbnailSize: { width: 0, height: 0 },
          });
          if (!panel.isVisible() || !sources.length) return respond({});
          let chosen;
          const picker = Menu.buildFromTemplate([
            ...sources.map((source) => ({
              label: source.name.replaceAll("&", "&&"),
              click: () => {
                chosen = source;
              },
            })),
            { type: "separator" },
            { label: "Cancel" },
          ]);
          picker.popup({
            window: panel,
            callback: () =>
              respond(chosen && panel.isVisible() ? { video: chosen } : {}),
          });
        } catch {
          respond({});
        }
      },
      { useSystemPicker: !smoke },
    );
    session.defaultSession.setPermissionRequestHandler((web, p, cb, d) => {
      if (p === "display-capture")
        return cb(!smoke && web === panel.webContents && panel.isVisible());
      const ok =
        web === panel.webContents &&
        panel.isVisible() &&
        p === "media" &&
        media?.until > Date.now() &&
        d.mediaTypes?.length === 1 &&
        d.mediaTypes[0] === media.kind;
      media = null;
      cb(!!ok);
    });
    app.on("web-contents-created", (_, web) => {
      web.setWindowOpenHandler(() => ({ action: "deny" }));
      web.on("will-navigate", (e) => e.preventDefault());
      if (smoke) web.on("console-message", (e) => console.log(e.message));
    });
    avatar = new BrowserWindow({
      ...options,
      width: 1,
      height: 1,
      transparent: true,
      frame: false,
      focusable: false,
      hasShadow: false,
      alwaysOnTop: true,
      resizable: false,
      skipTaskbar: true,
    });
    quick = new BrowserWindow({
      ...options,
      width: 1,
      height: 50,
      transparent: true,
      frame: false,
      hasShadow: false,
      alwaysOnTop: true,
      resizable: false,
      skipTaskbar: true,
      fullscreenable: false,
    });
    quick.loadFile("dist/ui/quick.html");
    quick.on("close", (event) => {
      if (!quitting) {
        event.preventDefault();
        hideChat();
      }
    });
    panel = new BrowserWindow({
      ...options,
      width: 444,
      height: 688,
      fullscreenable: true,
      minWidth: 360,
      minHeight: 470,
      title: "ZeroWeight",
      icon: path.join(__dirname, "../dist/ui/app-icon.png"),
      backgroundColor: nativeTheme.shouldUseDarkColors ? "#161413" : "#ffffff",
      autoHideMenuBar: true,
    });
    place();
    load();
    avatar.showInactive();
    panel.loadFile("dist/ui/index.html");
    panel.on("enter-full-screen", () => {
      layout = "full";
      send("layout", layout);
    });
    panel.on("leave-full-screen", () => send("layout", layout));
    panel.once("ready-to-show", () => open());
    for (const event of ["show", "hide"])
      panel.on(event, () => {
        if (!quitting && layout === "full") place();
      });
    panel.on("close", (e) => {
      if (!quitting) {
        e.preventDefault();
        sleep();
        panel.hide();
      }
    });
    panel.webContents.on("render-process-gone", () => {
      applyTheme();
      if (settingsLayout?.restoreAvatar) avatar.showInactive();
      settingsLayout = null;
      setHandsFree(false);
      agent.stop();
      motion.cancel();
      radio({ kind: "reset" });
      if (!quitting) panel.reload();
    });
    for (const event of ["hide", "show"])
      avatar.on(event, () => {
        if (settingsLayout) return;
        const visible = event === "show";
        if (!visible) motion.cancel();
        pose("visible", visible);
        send("avatarVisible", visible);
      });

    const logo = nativeImage.createFromPath(
      path.join(__dirname, "../dist/ui/app-icon.png"),
    );
    app.dock?.setIcon(logo);
    tray = new Tray(logo.resize({ width: 18, height: 18 }));
    tray.setToolTip("ZeroWeight");
    tray.setContextMenu(menu());
    if (
      !smoke &&
      !globalShortcut.register("CommandOrControl+Shift+Space", () => open())
    )
      panel.webContents.once("did-finish-load", () =>
        send(
          "notice",
          "Another app uses the open-chat shortcut. Click your companion instead.",
        ),
      );
    app.on("second-instance", () => open());
    for (const ev of ["display-removed", "display-metrics-changed"])
      screen.on(ev, () => {
        place();
        if (panel.isVisible() || quick.isVisible()) {
          arrange();
        }
      });
    for (const ev of ["suspend", "lock-screen", "user-did-resign-active"])
      powerMonitor.on(ev, sleep);
    if (app.isPackaged && !smoke) updates.start();
    if (smoke) setTimeout(() => app.exit(1), 50000);
  });
