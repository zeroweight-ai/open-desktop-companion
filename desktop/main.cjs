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
const reach = require("./reach.cjs");
const companion = require("./companion.cjs");
const updater = require("./updater.cjs");
const macUpdater = require("./mac-updater.cjs");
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
const legacy = require("./legacy.cjs");
const localFile = require("./files.cjs");
legacy.retire(state);
state.settings.characters = legacy.refresh(
  profiles.upgrade(state.settings.characters),
);
legacy.wake(state);
legacy.quiet(state);
let voicesAsked = 0; // counted in the smoke test only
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
// Each chat now has its own spoken language.
delete state.settings.language;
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
  if (!chatShown() || layout === "input") open();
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
// A page that has just loaded needs the current mood, but no old gesture.
let lastPose;
function pose(...args) {
  if (!avatar?.isDestroyed()) avatar.webContents.send("update", ...args);
}
const connections = require("./connections.cjs")(home, smoke);
const { key, entry: ensure } = connections;
const release = require("../package.json");
// A macOS app is replaced only when both versions share a real signature.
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
function installer() {
  if (process.platform !== "win32")
    return signed()
      ? macUpdater({
          app,
          bundle: path.resolve(process.execPath, "../../.."),
          folder: path.join(home, "update-download"),
        })
      : null;
  // Only the installed copy has an uninstaller. A copied folder cannot update.
  const folder = path.dirname(process.execPath);
  const installed = fs.existsSync(
    path.join(folder, "Uninstall ZeroWeight AI.exe"),
  );
  if (smoke || !app.isPackaged || !installed) return null;
  const { autoUpdater } = require("../dist/windows-updater.cjs");
  return updater.windows(autoUpdater, release.updates.feed);
}
let shownUpdate;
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
  installer: installer(),
  openPage: (page) => shell.openExternal(page),
  // quitAndInstall closes the windows itself, so stop background work first.
  beforeInstall: async () => {
    await Promise.resolve(shutdown()).catch(() => {});
  },
  notify(value) {
    send("updater", value);
    // Progress changes often, and a new menu would close an open one.
    if (value.status !== shownUpdate) tray?.setContextMenu(menu());
    shownUpdate = value.status;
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
// Her window goes on below the art, leaving room for the name plate to hang
// there. avatar.html uses the same height. Everything else measures the art.
const plateRoom = 34;
function artBounds() {
  const b = avatar.getBounds();
  return { ...b, height: b.height - plateRoom };
}
function moveArt(bounds) {
  avatar.setBounds({ ...bounds, height: bounds.height + plateRoom });
}
let avatarExtent = { width: 1, height: 1, side: 0 };
function avatarBounds(display, position, inputHeight = quick.getSize()[1]) {
  const d = display.workArea;
  const reserve =
    layout === "input"
      ? inputHeight
      : // The chat keeps a clear column for the character, except when narrow.
        layout === "full" && chatShown() && d.width < 890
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
  // The empty room at her sides may leave the screen, so she can be dragged
  // right up to the edge. The floating input shares her width and must stay.
  const hang = layout === "input" ? 0 : Math.round(avatarExtent.side * scale);
  return {
    x: Math.max(d.x - hang, Math.min(right + hang, position?.x ?? right)),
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
  // She stays wherever she is put. Only when there is no room for the name
  // plate below her does she stand on the bottom edge.
  const floor = avatarBounds(display, null, inputHeight).y;
  if (floor - bounds.y < plateRoom) bounds.y = floor;
  moveArt(bounds);
  followAvatar();
  if (layout === "input")
    quick.setBounds({
      x: bounds.x,
      y: bounds.y + bounds.height,
      width: bounds.width,
      height: inputHeight ?? quick.getSize()[1],
    });
}
// Lifted off the bottom of the screen, she stands behind a plate with her name.
// The floating input already covers that edge.
let plate;
function showPlate() {
  const { y, height } = artBounds(),
    { workArea } = screen.getDisplayMatching(artBounds());
  const lifted =
    !quick.isVisible() &&
    y + height + plateRoom <= workArea.y + workArea.height;
  const next = lifted ? state.settings.characters[character]?.name : null;
  if (next === plate) return;
  plate = next;
  pose("plate", next);
}
// A message bubble sits beside the companion, on the side with more room.
let bubble;
function placeBubble() {
  if (!bubble?.height) return;
  const a = artBounds(),
    { workArea: d } = screen.getDisplayMatching(a),
    width = 330,
    // Reach over the empty room at her side, toward her shoulder.
    inset = Math.round(a.width * 0.12),
    flip = a.x + inset - width < d.x;
  bubble.window.setBounds({
    x: flip ? a.x + a.width - inset : a.x + inset - width,
    y: Math.max(d.y, a.y + Math.round(a.height * 0.45) - bubble.height),
    width,
    height: bubble.height,
  });
  bubble.window.webContents.send("update", "side", {
    flip,
    tail: bubble.character === character,
  });
}
function closeBubble() {
  bubble?.window.destroy();
  bubble = null;
}
function showBubble(message) {
  closeBubble();
  const window = new BrowserWindow({
    ...options,
    width: 330,
    height: 10,
    show: false,
    transparent: true,
    frame: false,
    focusable: false,
    hasShadow: false,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
  });
  bubble = { ...message, window };
  window.loadFile("dist/ui/bubble.html");
}
function followAvatar() {
  showPlate();
  placeBubble();
}
let layout = "full",
  settingsLayout;
// On Windows the hidden chat stays on the taskbar as a minimized window, which
// Windows still reports as visible. Elsewhere it leaves the screen entirely.
const minimizes = process.platform === "win32";
let tucked = false,
  waitingBounds;
function chatShown() {
  return panel.isVisible() && !(minimizes && panel.isMinimized());
}
function tuck() {
  if (!minimizes) return panel.hide();
  tucked = true;
  panel.minimize();
}
function reveal() {
  if (minimizes && panel.isMinimized()) panel.restore();
  panel.show();
}
// Moving a minimized window confuses Windows, so wait until it is back.
function resize(bounds) {
  waitingBounds = null;
  if (minimizes && panel.isMinimized()) waitingBounds = bounds;
  else panel.setBounds(bounds);
}
function arrange(next = layout) {
  if (panel.isFullScreen()) {
    panel.once("leave-full-screen", () => arrange(next));
    panel.setFullScreen(false);
    return;
  }
  const display = screen.getDisplayMatching(artBounds());
  const wasQuick = quick.isVisible();
  layout = next;
  place(display);
  const a = artBounds();
  const d = display.workArea;
  const compact = next === "input";
  const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
  if (panel.isMaximized()) panel.unmaximize();
  if (compact) {
    if (!avatar.isVisible()) avatar.showInactive();
    tuck();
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
  resize(bounds);
  if (wasQuick) reveal();
  send("layout", layout);
}
function open(settings = false) {
  prepareAgent();
  if (layout === "input") arrange("small");
  else if (!chatShown()) arrange();
  reveal();
  panel.focus();
  send(settings ? "settings" : "focus");
}
let loadedCharacter;
// macOS sends show and hide events late, and merges quick changes into one, so
// this goes by the window itself.
function reportAvatar() {
  const visible = avatar.isVisible();
  if (!visible) motion.cancel();
  pose("visible", visible);
  send("avatarVisible", visible);
}
function load() {
  loadedCharacter = character;
  plate = undefined;
  avatar.setIgnoreMouseEvents(true, { forward: true });
  avatar.loadFile("dist/ui/avatar.html", {
    search: character + (smoke ? "&test" : ""),
  });
}
// A character wrote first. The panel adds it to their chat, and a bubble tells
// the user when that chat isn't in front of them.
function deliver(id, text) {
  const profile = state.settings.characters[id];
  if (!profile) return false;
  const chat = state.chats.find((chat) => chat.character === id);
  const seen =
    chatShown() && panel.isFocused() && chat?.id === state.activeChat;
  send("reach", { character: id, chat: chat?.id, text, at: Date.now(), seen });
  if (!seen && avatar.isVisible())
    showBubble({
      character: id,
      name: profile.name,
      portrait: profiles.portrait(id, profile),
      text,
    });
  return true;
}
const service = () => ({
  provider: state.settings.llm || "OpenAI",
  method: state.settings.methods?.llm,
  model: state.settings.model,
});
const reaches = (id) =>
  (state.settings.reach ?? "few") !== "off" &&
  profiles.reach(id, state.settings.characters[id]) !== "never";
const outreach = reach.manager({
  state: () => state,
  stamp: companion.stamp,
  save: persist,
  deliver,
  // At the computer, and not in the middle of anything with a character.
  present: () =>
    !handsFree &&
    !question &&
    !drag &&
    !settingsLayout &&
    !agent.busy() &&
    (avatar.isVisible() || chatShown()) &&
    powerMonitor.getSystemIdleState(120) === "active",
  ask: async (messages) =>
    (await agent.quietly(service(), messages, key)) || "",
  write: (id, why) =>
    agent.reachOut(
      {
        ...service(),
        characterId: id,
        profile: state.settings.characters[id],
        history: (state.chats.find((chat) => chat.character === id)?.rows || [])
          .filter((row) => row.text && !row.acknowledgment)
          .slice(-12)
          .map(({ role, text, at, reach }) => ({
            role,
            text: text.slice(0, 1500),
            at,
            reach,
          })),
        companions: {
          characters: state.settings.characters,
          bond: bondOf,
          reaches,
        },
      },
      why,
      key,
    ),
});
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
  tray?.setToolTip(label ? "ZeroWeight AI · " + label : "ZeroWeight AI");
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
  tuck();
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
    { label: "Quit ZeroWeight AI", click: () => app.quit() },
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
      a = artBounds();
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
          anchor = artBounds();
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
        (chatShown() ||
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
    if (legacy.quicken(state, status.models)) persist();
    return {
      ...state,
      layout,
      smoke,
      connections: status,
      avatarVisible: avatar.isVisible(),
      update: updates.state(),
    };
  }
  if (kind === "voices" && smoke)
    // The first try is refused, so the message and Try again get checked.
    return v.provider === "ElevenLabs" && voicesAsked++
      ? { items: [{ id: "smoke-voice", name: "Zeus" }] }
      : { problem: "access" };
  if (kind === "voices")
    return require("./voices.cjs")(v, key).catch((error) =>
      v.clone ? null : { problem: error.message },
    );
  if (kind === "language") {
    if (smoke) return "vi";
    return agent
      .language(service(), v.rows, v.codes, key)
      .catch(() => undefined);
  }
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
    followAvatar();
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
    chatShown() &&
    kind === "permission" &&
    ["camera", "microphone"].includes(v)
  ) {
    const ok =
      process.platform !== "darwin" ||
      (await systemPreferences.askForMediaAccess(v));
    if (ok && chatShown())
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
      const display = screen.getDisplayMatching(artBounds());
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
  if (bubble && sender === bubble.window.webContents) {
    if (kind === "bubbleReady") {
      const { window, height, ...message } = bubble;
      sender.send("update", "message", message);
    }
    if (kind === "bubbleSize" && Number.isInteger(v) && v > 20 && v < 400) {
      bubble.height = v + 12;
      placeBubble();
      bubble.window.showInactive();
    }
    if (kind === "bubbleOpen") {
      send("openCharacter", bubble.character);
      closeBubble();
      open();
    }
    if (kind === "bubbleClose") closeBubble();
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
      [v.width, v.height, v.side].every(
        (n) => Number.isFinite(n) && n > 0 && n < 10,
      )
    ) {
      avatarExtent = v;
      if (lastPose) pose("pose", { ...lastPose, cue: null });
      if (!drag) place(screen.getDisplayMatching(artBounds()));
      if (smoke) console.log("Avatar fitted", loadedCharacter, artBounds());
      return;
    }
    const p =
      kind === "down" || kind === "drag" ? screen.getCursorScreenPoint() : null;
    if (kind === "hit" && !drag)
      avatar.setIgnoreMouseEvents(!v, { forward: true });
    if (kind === "down") drag = { p, a: artBounds() };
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
        moveArt(bounds);
        followAvatar();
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
        const a = artBounds(),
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
        "Your companion couldn’t appear. Quit and reopen ZeroWeight AI.",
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
      if (previous.maximized && chatShown()) panel.maximize();
      else if (!panel.isFullScreen()) resize(previous.bounds);
      if (previous.restoreAvatar && !avatar.isVisible()) avatar.showInactive();
      settingsLayout = null;
      reportAvatar();
    }
  }
  if (kind === "link" && typeof v === "string" && URL.canParse(v)) {
    const url = new URL(v);
    if (["https:", "http:"].includes(url.protocol))
      shell
        .openExternal(url.href)
        .catch(() => send("notice", "Couldn’t open that link."));
  }
  // Show the file without opening it: a model wrote the link, and it may be a program.
  if (kind === "file") {
    const file = localFile(v, app.getPath("home"));
    if (file) shell.showItemInFolder(file);
    else
      send(
        "notice",
        "Couldn’t find that file. It may have moved or been deleted.",
      );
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
  if (kind === "handsFree" && (!v || chatShown())) setHandsFree(v === true);
  if (kind === "micState" && handsFree && Object.hasOwn(micLabels, v))
    showMic(v);
  if (kind === "draft" && quick.isVisible())
    quick.webContents.send("update", "draft", v);
  if (kind === "layout") {
    if (v === "hidden") hideChat();
    else if (["full", "small", "input"].includes(v)) arrange(v);
  }
  if (kind === "motion" && avatar.isVisible()) motion.push(v);
  if (kind === "pose") {
    lastPose = v;
    pose(kind, v);
  }
  if (kind === "privateCharacter" && state.settings.incognito) showCharacter(v);
  if (kind === "chat" && !state.settings.incognito && chats.update(state, v)) {
    showCharacter(chats.activeChat(state).character);
    persist();
  }
  if (kind === "agent" && (chatShown() || quick.isVisible() || handsFree)) {
    closeBubble();
    reach.heard(state);
    agent.run(
      {
        ...v,
        characterId: character,
        profile: state.settings.characters[character],
        companions: {
          characters: state.settings.characters,
          bond: bondOf,
          reaches,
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
  }
  if (kind === "cancel") agent.stop();
  if (kind === "forget" && Object.hasOwn(state.bonds, v?.id)) {
    if (v.all) state.bonds[v.id] = bonds.create();
    else if (Number.isFinite(v.plan))
      state.bonds[v.id].plans = bonds
        .upcoming(state.bonds[v.id])
        .filter(({ at }) => at !== v.plan);
    else if (typeof v.about === "string")
      bonds.forget(state.bonds[v.id], v.about);
    bondChanged(v.id);
  }
  if (kind === "avatarVisible") {
    if (v) {
      place();
      avatar.showInactive();
    } else avatar.hide();
    reportAvatar();
  }
  if (
    kind === "radio" &&
    !smoke &&
    (chatShown() ||
      quick.isVisible() ||
      handsFree ||
      v.kind === "close" ||
      v.kind === "played")
  ) {
    const role = v.lane === "mic" ? "asr" : "tts";
    if (role === "tts" && v.kind === "open" && v.preview) {
      if (
        !["Gemini", "Cartesia", "ElevenLabs", "OpenRouter"].includes(v.provider)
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
      if (!handsFree || chatShown() || !avatar.isVisible()) return app.exit(1);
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
    const seat = artBounds(),
      floor = panel.getBounds();
    if (seat.y + seat.height !== floor.y + floor.height)
      throw Error("Avatar floats above the bottom of the chat");
    const edge = screen.getDisplayMatching(seat);
    for (const x of [-1e5, 1e5]) {
      const target = avatarBounds(edge, { x });
      moveArt(target);
      const area = edge.workArea,
        now = artBounds();
      if (
        now.x !== target.x ||
        (x < 0 ? now.x >= area.x : now.x + now.width <= area.x + area.width)
      )
        throw Error("Avatar cannot reach the screen edge");
    }
    const plateText = () =>
      avatar.webContents.executeJavaScript(
        "document.body.matches('.lifted') && document.querySelector('#plate').textContent",
      );
    const saved = state.positions[edge.id];
    for (const [lift, kept] of [
      [plateRoom - 4, 0],
      [60, 60],
      [240, 240],
    ]) {
      state.positions[edge.id] = { x: seat.x, y: seat.y - lift };
      place(edge);
      if (artBounds().y !== seat.y - kept)
        throw Error("Avatar did not stay where it was put");
    }
    state.positions[edge.id] = saved;
    followAvatar();
    if ((await plateText()) !== state.settings.characters[character].name)
      throw Error("Missing name plate");
    quick.showInactive();
    // A window that is still minimizing can hold this up for a moment.
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 100));
      if (!(await plateText())) break;
    }
    if (await plateText()) throw Error("Name plate beside the floating input");
    quick.hide();
    moveArt(seat);
    followAvatar();
    await new Promise((r) => setTimeout(r, 100));
    if (await plateText()) throw Error("Name plate at the screen edge");
    panel.blur();
    if (!deliver(character, "Mm... it's raining. Did you eat something warm?"))
      throw Error("Message not delivered");
    if (!bubble)
      showBubble({
        character,
        name: "Test",
        portrait: "mark.png",
        text: "Mm... it's raining. Did you eat something warm yet?",
      });
    for (let i = 0; !bubble.window.isVisible(); i++) {
      if (i > 100) throw Error("Message bubble missing");
      await new Promise((r) => setTimeout(r, 20));
    }
    const near = bubble.window.getBounds();
    if (near.x + near.width > seat.x + seat.width || near.height < 60)
      throw Error("Message bubble out of place");
    if (!app.isPackaged) {
      await new Promise((r) => setTimeout(r, 400));
      const shot = await bubble.window.webContents.capturePage();
      fs.writeFileSync(".build/bubble.png", shot.toPNG());
    }
    closeBubble();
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
          !chatShown() ||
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
          if (!chatShown() || !sources.length) return respond({});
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
              respond(chosen && chatShown() ? { video: chosen } : {}),
          });
        } catch {
          respond({});
        }
      },
      { useSystemPicker: !smoke },
    );
    session.defaultSession.setPermissionRequestHandler((web, p, cb, d) => {
      if (p === "display-capture")
        return cb(!smoke && web === panel.webContents && chatShown());
      const ok =
        web === panel.webContents &&
        chatShown() &&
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
    for (const event of ["show", "hide"]) quick.on(event, followAvatar);
    quick.on("close", (event) => {
      if (!quitting) {
        event.preventDefault();
        hideChat();
      }
    });
    // The internal name stays "ZeroWeight": saved data and encrypted keys
    // depend on it. Menus show the full name.
    if (process.platform === "darwin") {
      const name = "ZeroWeight AI";
      app.setAboutPanelOptions({ applicationName: name });
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          {
            label: name,
            submenu: [
              { role: "about", label: "About " + name },
              { type: "separator" },
              { role: "services" },
              { type: "separator" },
              { role: "hide", label: "Hide " + name },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit", label: "Quit " + name },
            ],
          },
          { role: "fileMenu" },
          { role: "editMenu" },
          { role: "viewMenu" },
          { role: "windowMenu" },
        ]),
      );
    }
    panel = new BrowserWindow({
      ...options,
      width: 444,
      height: 688,
      fullscreenable: true,
      minWidth: 360,
      minHeight: 470,
      title: "ZeroWeight AI",
      // The page colors the title bar on macOS.
      ...(process.platform === "darwin" && {
        titleBarStyle: "hidden",
        trafficLightPosition: { x: 14, y: 11 },
      }),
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
    if (minimizes) {
      // The minimize button does the same as Hide chat.
      panel.on("minimize", () => {
        if (!tucked && !quitting) hideChat();
      });
      // A click on the taskbar brings the chat back, also from the message bar.
      panel.on("restore", () => {
        tucked = false;
        if (waitingBounds) resize(waitingBounds);
        if (!quitting) open();
      });
    }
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
        if (!settingsLayout) reportAvatar();
      });

    const logo = nativeImage.createFromPath(
      path.join(__dirname, "../dist/ui/app-icon.png"),
    );
    app.dock?.setIcon(logo);
    tray = new Tray(logo.resize({ width: 18, height: 18 }));
    tray.setToolTip("ZeroWeight AI");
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
        if (chatShown() || quick.isVisible()) {
          arrange();
        }
      });
    for (const ev of ["suspend", "lock-screen", "user-did-resign-active"])
      powerMonitor.on(ev, sleep);
    avatar.on("hide", closeBubble);
    if (!smoke) setInterval(() => void outreach.tick(), 60000);
    if (app.isPackaged && !smoke) updates.start();
    // An Intel build runs slower on Apple Silicon.
    if (smoke)
      setTimeout(
        () => app.exit(1),
        app.runningUnderARM64Translation ? 120000 : 50000,
      );
  });
