import { paint } from "./colors.mjs";
import { signInProblem } from "./signin.mjs";
import {
  isConnected,
  keyPages,
  providers,
  voiceServices,
  withVoice,
  firstModel,
} from "./providers.mjs";

const $ = (id) => document.getElementById(id);
function el(tag, props = {}, ...children) {
  const { aria, ...rest } = props;
  const node = Object.assign(document.createElement(tag), rest);
  for (const [key, value] of Object.entries(aria || {}))
    node.setAttribute("aria-" + key, value);
  node.append(...children.filter((child) => child != null));
  return node;
}

// First launch walks through every step. Later, a missing or rejected connection
// opens only its own step, then resumes whatever the user was doing.
export function onboarding({
  state,
  current,
  companion,
  speechSettings,
  ready,
  save,
  characters,
  characterName,
  image,
  pickCharacter,
  react,
  finished,
}) {
  const dialog = $("setup"),
    body = $("setupBody");
  let step,
    single, // { role, reason, then, retry } while fixing one connection
    view, // sub-screen inside the current step
    attempt = 0, // invalidates replies that arrive after leaving a screen
    waiting = false;
  const name = () => characterName(companion());
  const link = (href) => () => window.zw.send("link", href);
  const ask = (kind, provider, key) =>
    window.zw.ask("connection", { kind, provider, key }).catch(() => false);
  const steps = () => ["character", "brain", "tasks", "voice"];

  function show(title, text, ...content) {
    attempt++;
    waiting = false;
    body.replaceChildren(
      el("h2", { id: "setupTitle", textContent: title, tabIndex: -1 }),
      ...(text ? [el("p", { textContent: text })] : []),
      ...content.filter(Boolean),
    );
    const order = steps(),
      index = order.indexOf(step);
    $("setupBack").style.visibility =
      view || (!single && index > 0) ? "visible" : "hidden";
    $("setupProgress").hidden = !!single;
    $("setupProgress").setAttribute(
      "aria-label",
      "Step " + (index + 1) + " of " + order.length,
    );
    $("setupProgress").replaceChildren(
      ...order.map((_, i) => el("i", { className: i <= index ? "on" : "" })),
    );
    $("setupLater").textContent = single ? "Not now" : "Set up later";
    (body.querySelector("[data-focus]") || $("setupTitle")).focus();
  }
  const focus = (node) => {
    node.dataset.focus = "";
    return node;
  };
  function choice(title, detail, onclick, extra) {
    return el(
      "button",
      { type: "button", className: "choice", onclick },
      extra,
      el(
        "span",
        {},
        el("strong", { textContent: title }),
        el("small", { textContent: detail }),
      ),
    );
  }
  const action = (textContent, onclick, className = "primary wide") =>
    el("button", { type: "button", textContent, onclick, className });

  async function store(patch, keys = {}) {
    if (await save({ ...structuredClone(current()), ...patch }, keys))
      return true;
    problem("Couldn’t save this. Check your disk space, then try again.");
    return false;
  }
  function problem(text) {
    let line = body.querySelector("[role=alert]");
    if (!line) body.append((line = el("p", { role: "alert" })));
    line.textContent = text;
  }

  async function next() {
    react();
    if (single) return finish();
    const order = steps(),
      following = order[order.indexOf(step) + 1];
    if (!following) return finish();
    if (!(await store({ setup: following }))) return;
    step = following;
    view = null;
    draw();
  }
  async function finish() {
    const done = single;
    if (!done && !(await store({ setup: "done" }))) return;
    dialog.close();
    if (done) done.then?.();
    else finished();
  }

  /* Screens */
  function drawCharacter() {
    const list = el("div", { className: "portraits" });
    for (const id of Object.keys(characters())) {
      const chosen = id === companion();
      const card = el(
        "button",
        {
          type: "button",
          onclick() {
            pickCharacter(id);
            react();
            drawCharacter();
            body.querySelector('[aria-pressed="true"]').focus();
          },
          aria: { pressed: chosen },
        },
        paint(el("img", { src: image(id), alt: "" }), id),
        characterName(id),
      );
      list.append(card);
    }
    show(
      "Choose your companion",
      "They’ll live on your desktop, ready to chat.",
      list,
      focus(
        action("Continue with " + name(), async () => {
          if (await store({ character: companion() })) next();
        }),
      ),
    );
  }

  function drawBrain() {
    show(
      single?.retry
        ? "Let’s reconnect " + name()
        : "Connect " + name() + " to an AI",
      single?.reason || "This is what lets " + name() + " think and reply.",
      el(
        "div",
        { className: "choices" },
        choice("ChatGPT", "Sign in with your ChatGPT plan", () =>
          signIn("OpenAI"),
        ),
        choice("I have an API key", "From OpenAI, Claude or DeepSeek", () => {
          view = "key";
          drawKey(current().llm || "OpenAI");
        }),
      ),
      !single && ready("llm")
        ? action("Keep current connection", next, "wide")
        : null,
    );
  }

  async function signIn(provider) {
    view = "signIn";
    show(
      "Finish in your browser",
      "Sign in to ChatGPT there, then come back. This page updates by itself.",
      el("div", {
        className: "spinner",
        role: "status",
        aria: { label: "Waiting for sign-in" },
      }),
      action("Cancel sign-in", back, "quiet wide"),
    );
    waiting = true;
    const mine = attempt;
    const result = await ask("connect", provider);
    if (mine !== attempt) return;
    if (result && !result.failed) {
      state.connections = result;
      const models = result.models || [];
      const model = models.some((m) => m.slug === current().model)
        ? current().model
        : firstModel(models);
      if (
        await store({
          llm: provider,
          model,
          methods: { ...current().methods, llm: "account" },
        })
      )
        next();
      return;
    }
    show(
      "Sign-in didn’t finish",
      signInProblem(result),
      focus(action("Try again", () => signIn(provider))),
      action("Choose another way", back, "quiet wide"),
    );
  }

  // One key field, shared by the chat and voice steps.
  function keyForm({ list, provider, pick, saved, submit, connect }) {
    const input = el("input", {
      type: "password",
      id: "setupKey",
      autocomplete: "off",
      spellcheck: false,
      maxLength: 1024,
    });
    const error = el("p", { role: "alert" });
    const button = el("button", {
      className: "primary wide",
      textContent: submit,
    });
    input.oninput = () => {
      error.textContent = "";
      input.removeAttribute("aria-invalid");
    };
    const fail = (text) => {
      error.textContent = text;
      if (!saved) {
        input.setAttribute("aria-invalid", "true");
        input.focus();
      }
    };
    return el(
      "form",
      {
        noValidate: true,
        async onsubmit(event) {
          event.preventDefault();
          if (button.ariaBusy === "true") return;
          const key = input.value.trim();
          const stored = state.connections.keys.includes(provider);
          if (!key && !stored) return fail("Paste your " + provider + " key.");
          const mine = attempt;
          button.ariaBusy = "true";
          button.textContent = "Checking…";
          const result = saved
            ? "ok"
            : await ask("check", provider, key || undefined);
          if (mine !== attempt) return;
          const done =
            result === "ok" && (await connect(key ? { [provider]: key } : {}));
          if (mine !== attempt) return;
          button.ariaBusy = "false";
          button.textContent = submit;
          if (result === "invalid")
            fail(
              provider +
                " didn’t accept this key. Copy it again and paste the whole key.",
            );
          else if (result !== "ok")
            fail(
              "Couldn’t reach " +
                provider +
                ". Check your internet, then try again.",
            );
          else if (done) next();
        },
      },
      list.length > 1
        ? el(
            "div",
            { className: "switch", role: "group", aria: { label: "Service" } },
            ...list.map((p) =>
              el("button", {
                type: "button",
                textContent: p,
                onclick: () => pick(p),
                aria: { pressed: p === provider },
              }),
            ),
          )
        : null,
      saved
        ? el("p", {
            textContent: "Your " + provider + " key is already saved.",
          })
        : el(
            "div",
            { className: "field" },
            el("label", {
              htmlFor: "setupKey",
              textContent: provider + " key",
            }),
            el("button", {
              type: "button",
              className: "quiet",
              textContent: "Get a key",
              onclick: link(keyPages[provider]),
            }),
            focus(input),
            state.connections.keys.includes(provider)
              ? el("small", {
                  textContent: "Leave this empty to test your saved key.",
                })
              : null,
          ),
      error,
      button,
    );
  }

  function drawKey(provider) {
    show(
      "Paste your key",
      "It’s kept in this computer’s secure storage.",
      keyForm({
        list: providers.llm,
        provider,
        pick: drawKey,
        saved: !single?.retry && state.connections.keys.includes(provider),
        submit: "Connect " + provider,
        connect: (keys) =>
          store(
            { llm: provider, methods: { ...current().methods, llm: "key" } },
            keys,
          ),
      }),
    );
  }

  function drawTasks() {
    const pick = (hermes) => async () => {
      if (await store({ hermes })) next();
    };
    show(
      "What can " + name() + " do?",
      "You can change this in Settings.",
      el(
        "div",
        { className: "choices" },
        choice("Just chat", "Conversation only", pick(false)),
        choice(
          "Chat and do tasks",
          "Can use your files, apps and the web. Most actions run without asking first.",
          pick(true),
        ),
      ),
    );
  }

  function drawVoice(chosen, all) {
    const speech = speechSettings();
    const needed = single
      ? speech[single.role]
      : voiceServices.includes(speech.tts)
        ? speech.tts
        : "Gemini";
    // A character can carry its own voice from a service outside the usual list.
    const choices = speechOverride()
      ? [needed]
      : voiceServices.includes(needed)
        ? voiceServices
        : [needed, ...voiceServices];
    const provider = chosen || (single?.retry ? needed : preferred(needed));
    show(
      single?.retry
        ? "Let’s fix " + name() + "’s voice"
        : "Talk out loud with " + name(),
      single?.reason ||
        "One " +
          provider +
          " key covers listening and speaking. " +
          provider +
          " may charge for use.",
      keyForm({
        list: all || single?.retry || chosen ? choices : [provider],
        provider,
        pick: (p) => drawVoice(p, true),
        saved: !single?.retry && state.connections.keys.includes(provider),
        submit: "Turn on voice",
        connect: (keys) =>
          store(
            withVoice(current(), provider, {
              tts:
                speechOverride() ||
                (ready("tts") && !(single?.retry && single.role === "tts")),
              asr: ready("asr") && !(single?.retry && single.role === "asr"),
            }),
            keys,
          ),
      }),
      choices.length === 1 || all || single?.retry || chosen
        ? null
        : action(
            "Use another service",
            () => drawVoice(provider, true),
            "quiet wide",
          ),
      single ? null : action("Skip, I’ll type", next, "quiet wide"),
    );
  }
  // Prefer a service that is already set up, then the simplest one to join.
  const preferred = (needed) =>
    speechOverride()
      ? needed
      : voiceServices.find((p) => state.connections.keys.includes(p)) ||
        "Gemini";
  const speechOverride = () =>
    single?.role === "tts" && speechSettings().tts !== current().tts;

  function draw() {
    ({
      character: drawCharacter,
      brain: drawBrain,
      tasks: drawTasks,
      voice: drawVoice,
    })[step]();
  }
  function back() {
    if (waiting) ask("cancel");
    if (view) view = null;
    else {
      const order = steps();
      step = order[Math.max(0, order.indexOf(step) - 1)];
    }
    draw();
  }
  async function leave() {
    if (waiting) ask("cancel");
    attempt++;
    waiting = false;
    dialog.close();
    // Leaving after the AI is connected means setup is good enough to stop asking.
    if (!single && ready("llm"))
      await save({ ...current(), setup: "done" }, {});
  }
  $("setupBack").onclick = back;
  $("setupLater").onclick = leave;
  dialog.oncancel = (event) => {
    event.preventDefault();
    leave();
  };
  dialog.onclose = () => {
    if (dialog.open) return;
    attempt++;
    // Never leave a pasted key in the page.
    body.replaceChildren();
    $("input").focus();
  };
  function open(first, options) {
    if (dialog.open) return;
    single = options;
    step = first;
    view = null;
    dialog.showModal();
    draw();
  }
  return {
    // Profiles from before this flow already work, so they are left alone.
    needed: () =>
      current().setup
        ? current().setup !== "done"
        : !isConnected(state.connections, current(), "llm"),
    start() {
      const saved = current().setup;
      open(steps().includes(saved) ? saved : "character");
    },
    require: (role, options = {}) =>
      open(role === "llm" ? "brain" : "voice", { role, ...options }),
    get open() {
      return dialog.open;
    },
  };
}
