import test from "node:test";
import assert from "node:assert/strict";
import { dialogue, promptFor, withoutCues } from "../desktop/dialogue.cjs";
import { Conversation, Transcript, sentences } from "../ui/core.mjs";
import { reaction } from "../ui/reactions.mjs";

function stream(parts, question = "question") {
  const c = new Conversation();
  const id = c.start(question, "voice");
  let seq = 0;
  const emit = dialogue(
    (kind, text) => {
      assert.ok(c.accept({ id, seq: ++seq, kind, text }));
    },
    "voice",
    question,
  );
  for (const part of parts) emit("delta", part);
  emit("done");
  return c;
}

test("fragmented cues stay out of speech and history, retry removes the whole reply", () => {
  const input =
    "[happy:nod] Yes!\n[curious:tilt] What next?\n\nOne more thing.";
  for (const parts of [[input], [...input]]) {
    const c = stream(parts);
    assert.deepEqual(
      c.rows.map((m) => m.text),
      ["question", "Yes!", "What next?", "One more thing."],
    );
    assert.deepEqual(c.rows[2].cue, { emotion: "curious", action: "tilt" });
    assert.equal(c.retryQuestion().text, "question");
    assert.equal(c.rows.length, 1);
  }
});
test("requested lists and fenced examples stay literal", () => {
  const text =
    "[link](example)\n- one\n- two\n```js\n[happy:nod] Hey\n\n```\nhi";
  assert.equal(stream([...text], "Show me a list").rows[1].text, text);
});
test("the system prefix stays stable across repeated openings, voice and images", () => {
  const row = { role: "assistant", text: "Great question! Private" };
  assert.match(promptFor([row, row]), /Vary/);
  assert.doesNotMatch(promptFor([row]), /Private/);
  assert.equal(
    promptFor([row, row], "voice", { frame: "test" }),
    promptFor([], "text"),
  );
});
test("semantic accents return to neutral and leave lip sync and blinks intact", () => {
  for (const action of [
    "nod",
    "slow_nod",
    "double_nod",
    "shake",
    "surprise",
    "tilt",
  ]) {
    const cue = { emotion: "happy", action };
    assert.equal(reaction(cue, 200, 0), undefined);
    const pose = reaction(cue, 200);
    assert.ok(Object.values(pose).every(Number.isFinite));
    assert.equal(pose.MouthOpen, undefined);
    assert.equal(pose.EyeOpenL, undefined);
    assert.equal(reaction(cue, 2600), undefined);
  }
  assert.equal(reaction({ action: "nod" }, 310).HeadPitch, -22);
  assert.ok(reaction({ action: "shake" }, 120).HeadYaw > 0);
});

const sent = [];
globalThis.window = { zw: { send: (_, msg) => sent.push(msg) } };
const { AudioSession } = await import("../ui/audio.mjs");
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};
const starts = [];
globalThis.AudioContext = class {
  currentTime = 1;
  createGain() {
    return { gain: { setTargetAtTime() {} }, connect: (x) => x };
  }
  createAnalyser() {
    return { connect() {}, getFloatTimeDomainData() {} };
  }
  getOutputTimestamp() {
    return { contextTime: this.currentTime };
  }
  createBuffer(_, length, rate) {
    return {
      duration: length / rate,
      getChannelData: () => new Float32Array(length),
    };
  }
  createBufferSource() {
    return {
      connect() {},
      start(t) {
        starts.push(t);
      },
      stop() {},
    };
  }
  close() {}
};
function session(tts = "ElevenLabs") {
  sent.length = starts.length = 0;
  return new AudioSession({
    settings: () => ({ tts }),
    mark() {},
    caption() {},
    pose() {},
  });
}
test("finish-only speech starts early, drains each live row once, and cancels queued speech", () => {
  const a = session();
  const row = { text: "Yes! I" };
  a.reply(row);
  assert.equal(sent.at(-1).kind, "finish");
  assert.equal(sent.at(-1).data.trim(), "Yes!");
  row.text += " can.";
  a.reply(row, true);
  a.reply({ text: "Next." }, true);
  a.stopOutput("done");
  assert.equal(sent.at(-1).data.trim(), "I can.");
  a.stopOutput();
  assert.equal(a.queue.length, 0);
  assert.equal(
    sent.some((m) => m.data?.includes("Next")),
    false,
  );
});
test("a long streamed reply is spoken sentence by sentence, not at the end", () => {
  const parts = [
    "Vậy cũng tính ra hợp lý đó anh, đỡ lo vụ riêng tư. ",
    "Đúng rồi. Mà máy người dùng yếu thì chịu không nổi model nặng đâu ạ. ",
    "Anh thích cách nào hơn? ",
    "Em nghĩ nên gọi `api.call` trước đã. ",
    "Xem thêm ở https://example.com/a?b nha anh. ",
    "Xong rồi mình tối ưu.",
  ];
  for (const provider of ["Gemini", "Cartesia", "Deepgram"]) {
    const a = session(provider);
    const row = { text: "" };
    const spokenBy = [];
    for (const part of parts) {
      for (const letter of part) {
        row.text += letter;
        a.reply(row);
      }
      spokenBy.push(sent.filter((m) => m.kind === "write").length);
    }
    // Every sentence is out before the next one begins, except a short one.
    assert.deepEqual(spokenBy, [1, 2, 3, 4, 5, 5], provider);
    a.reply(row, true);
    assert.equal(sent.at(-1).kind, "finish");
    const all = sent.map((m) => m.data || "").join("");
    assert.match(all, /tối ưu\. $/);
    assert.doesNotMatch(all, /example/);
    a.stopOutput();
  }
});
test("sentence ends are found in any language, and never inside a link or number", () => {
  for (const [text, expected] of [
    ["Hợp lý đó. Mà", "Hợp lý đó. "],
    ["Dạ vâng ạ. Em", "Dạ vâng ạ. "],
    ["Hồi năm 2025. Giờ", "Hồi năm 2025. "],
    ["**Xong rồi.** Giờ", "**Xong rồi.** "],
    ["了解です。次", "了解です。"],
    ["Hmm... để em", "Hmm... "],
    ["Có ba cách:\n1. Chạy", "Có ba cách:\n"],
    ["1. Chạy", ""],
    ["Bản 3.5 và example.com", ""],
    ["Vào example.", ""],
    ["Dùng `a. b", ""],
    ["J. Cole", ""],
    ["Ví dụ e.g. cái", ""],
  ])
    assert.equal(sentences(text), expected, text);
});
test("speech stays silent through a likely endpoint and commit until the model replies", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const a = session();
  const turns = [];
  Object.assign(a.ui, {
    busy: () => false,
    live() {},
    submit: (text) => turns.push(text),
  });
  a.mic = {
    config: {},
    id: "mic",
    t: new Transcript(),
    last: performance.now() - 500,
  };
  for (const [index, event] of ["likely", "resume", "end"].entries()) {
    a.asr({ id: "mic", seq: index + 1, event, data: "Mấy giờ rồi?" });
    t.mock.timers.tick(1200);
  }
  assert.deepEqual(turns, ["Mấy giờ rồi?"]);
  assert.deepEqual(starts, []);
  assert.deepEqual(sent, []);
});
test("tool events close the current message and preserve subsequent cues", () => {
  const c = new Conversation();
  const id = c.start("request", "text");
  let seq = 0;
  const emit = dialogue((kind, text) =>
    c.accept({ id, seq: ++seq, kind, text }),
  );
  emit("delta", "Sure.\n");
  emit("tool", "read_file");
  emit("toolComplete");
  emit("delta", "[curious:tilt] Here it is.");
  emit("done");
  assert.deepEqual(
    c.rows.map((m) => m.text),
    ["request", "Sure.", "Here it is."],
  );
  assert.equal(c.rows.at(-1).cue.action, "tilt");
});

test("tool activity stays silent and preserves model-generated dialect", () => {
  const events = [];
  const emit = dialogue((kind, text) => events.push([kind, text]), "voice");
  emit("tool", "terminal");
  emit("toolComplete");
  emit("delta", "Để tui coi nghen.");
  emit("done");
  assert.deepEqual(
    events.filter(([kind]) => kind === "delta"),
    [["delta", "Để tui coi nghen."]],
  );
  assert.match(promptFor([], "voice"), /requested dialect/);
});
test("refinements update voice history without changing the active reply or a later turn", () => {
  const c = new Conversation();
  const original = "what thyme is it";
  const id = c.start(original, "voice");
  const edit = { id, original, text: "What time is it?" };
  c.accept({ id, seq: 1, kind: "delta", text: "It's " });
  assert.equal(c.refine(edit), true);
  assert.equal(c.active.text, "It's ");
  assert.equal(c.rows[0].text, edit.text);
  c.accept({ id, seq: 2, kind: "done" });
  const next = c.start(original, "text");
  assert.equal(c.refine(edit), false);
  assert.equal(c.refine({ ...edit, id: next }), false);
  assert.equal(c.rows.at(-1).text, original);
});

test("trailing Vietnamese double nod stays on its sentence across all stream splits", () => {
  const intro = "Rồi anh, giờ em thấy rồi!";
  const next = "Anh đang ngồi trong phòng, tóc hơi rối.";
  const text = intro + " [happy:double_nod]\n\n" + next;
  for (const parts of [
    [...text],
    ...Array.from({ length: text.length }, (_, i) => [
      text.slice(0, i),
      text.slice(i),
    ]),
  ]) {
    const c = stream(parts);
    assert.deepEqual(
      c.rows.map((m) => m.text),
      ["question", intro, next],
    );
    assert.deepEqual(c.rows[1].cue, { emotion: "happy", action: "double_nod" });
    assert.equal(c.rows[2].cue, undefined);
  }
});

test("invented gesture tags are never shown and play the closest gesture", () => {
  const next = "Chào Minh Anh. Rất vui được làm quen.";
  for (const [tag, cue] of [
    ["[happy:small_nod]", { emotion: "happy", action: "nod" }],
    ["[very_happy: gentle_head_tilt]", { emotion: "neutral", action: "tilt" }],
    ["[cheerful:wave]", { emotion: "neutral", action: "none" }],
  ]) {
    for (const chunks of [[...(tag + " " + next)], [tag + " " + next]]) {
      const row = stream(chunks).rows[1];
      assert.equal(row.text, next);
      assert.deepEqual(row.cue, cue);
    }
    for (const text of [next + " " + tag, "Chào " + tag + " bạn"])
      assert.doesNotMatch(stream([...text]).rows[1].text, /[[\]]/);
    assert.equal(withoutCues(tag + " " + next), next);
  }
  const kept = "`[happy:nod]` [happy:nod](https://example.org) [Image #1]";
  assert.equal(withoutCues(kept), kept);
});

test("inline tags in code and link labels remain literal", () => {
  const text = "Try `[happy:nod]` or [happy:shake](https://example.org).";
  const c = stream([...text]);
  assert.equal(c.rows[1].text, text);
  assert.equal(c.rows[1].cue, undefined);
});

test("speech never receives a fragmented trailing cue, even when synthesis starts early", () => {
  const a = session();
  const fired = [];
  a.ui.react = (cue) => fired.push(cue);
  const c = new Conversation();
  const id = c.start("xin chào", "text");
  let seq = 0;
  const emit = dialogue((kind, text) => {
    const row = c.active;
    c.accept({ id, seq: ++seq, kind, text });
    if (kind === "delta" || kind === "done") a.reply(row, kind === "done");
    if (kind === "cue") a.cueFor(row);
  }, "text");
  for (const ch of "Rồi anh, giờ em thấy rồi! [happy:double_nod]")
    emit("delta", ch);
  emit("done");
  assert.equal(a.out.cue.action, "double_nod");
  assert.deepEqual(fired, []);
  assert.equal(
    sent
      .filter((m) => m.kind === "finish")
      .map((m) => m.data.trim())
      .join(""),
    "Rồi anh, giờ em thấy rồi!",
  );
  a.out.playing = true;
  a.cueFor(c.rows[1]);
  assert.deepEqual(fired, [{ emotion: "happy", action: "double_nod" }]);
  a.stopOutput("done");
  assert.equal(a.out, null);
});

test("multiple mid-sentence gestures preserve Vietnamese words and punctuation at every split", () => {
  const input = "Rồi anh, [happy:double_nod]giờ em thấy [curious:tilt] rõ rồi!";
  const output = "Rồi anh, giờ em thấy rõ rồi!";
  for (const parts of [
    [...input],
    ...Array.from({ length: input.length }, (_, i) => [
      input.slice(0, i),
      input.slice(i),
    ]),
  ]) {
    const c = stream(parts);
    assert.equal(c.rows.length, 2);
    const row = c.rows[1];
    assert.equal(row.text, output);
    assert.equal(row.cue, undefined);
    assert.deepEqual(row.inlineCues, [
      {
        offset: "Rồi anh,".length,
        cue: { emotion: "happy", action: "double_nod" },
      },
      {
        offset: "Rồi anh, giờ em thấy".length,
        cue: { emotion: "curious", action: "tilt" },
      },
    ]);
    assert.equal(c.modelHistory()[1].text, output);
  }
});

test("inline cues fire once at spoken word boundaries and stay out of synthesis", () => {
  const a = session();
  const fired = [];
  a.ui.react = (cue) => fired.push(cue.action);
  const row = stream(["Anh [happy:nod] thấy [curious:tilt] chưa?"]).rows[1];
  a.reply(row, true);
  const out = a.out;
  assert.equal(sent.at(-1).data.trim(), "Anh thấy chưa?");
  a.receive({
    id: out.id,
    seq: 1,
    lane: "out",
    event: "alignment",
    data: { words: ["Anh", "thấy", "chưa?"], start: [0, 0.2, 0.5] },
  });
  out.playedLength = 3;
  a.playInlineCues(out, 0.15);
  assert.deepEqual(fired, []);
  out.playedLength += 4;
  a.playInlineCues(out, 0.2);
  a.playInlineCues(out, 0.3);
  assert.deepEqual(fired, ["nod"]);
  out.playedLength += 5;
  a.playInlineCues(out, 0.5);
  assert.deepEqual(fired, ["nod", "tilt"]);
  a.stopOutput();
});

test("a cue in a queued sentence waits for its own audio without word timings", () => {
  const a = session();
  const fired = [];
  a.ui.react = (cue) => fired.push(cue.action);
  const row = stream(["First! Then [happy:nod] again."]).rows[1];
  a.reply(row);
  a.reply(row, true);
  a.playInlineCues(a.out, 10);
  assert.deepEqual(fired, []);
  a.stopOutput("done");
  Object.assign(a.out, { start: 1, until: 3, complete: true });
  a.playInlineCues(a.out, 0.1);
  assert.deepEqual(fired, []);
  a.playInlineCues(a.out, 1.1);
  assert.deepEqual(fired, ["nod"]);
  a.stopOutput();
});

test("direct gesture requests animate an untagged response once", () => {
  for (const [question, action] of [
    ["đâu gật đi", "nod"],
    ["Em gật đầu cho anh xem đi", "nod"],
    ["gật đầu hai lần nhé", "double_nod"],
    ["Can you nod slowly?", "slow_nod"],
    ["lắc đầu đi", "shake"],
    ["Tilt your head please", "tilt"],
  ]) {
    const row = stream([..."Đây anh."], question).rows[1];
    assert.equal(row.cue?.action, action, question);
    assert.equal(row.text, "Đây anh.");
  }
  const reply =
    "Đây anh, em gật đây.\n\nNhưng mà em vẫn chưa thấy anh gật đâu nha.";
  for (const question of ["đâu gật đi", "xin chào"]) {
    const c = stream([...reply], question);
    assert.equal(c.rows[1].cue?.action, "nod");
    assert.equal(c.rows[2].cue, undefined);
  }
});
test("gesture commands avoid duplicate tags, negation and camera questions", () => {
  for (const reply of [
    "[happy:nod] Đây anh!",
    "Đây [happy:nod] anh!",
    "Đây anh! [happy:nod]",
  ]) {
    const c = stream([...reply], "đâu gật đi");
    assert.equal(c.rows.length, 2);
    assert.equal(c.rows[1].text, "Đây anh!");
    assert.equal(c.rows[1].cue.action, "nod");
    assert.equal(c.rows[1].inlineCues, undefined);
  }
  for (const question of [
    "Đừng gật đầu",
    "Em có thấy anh gật đầu không?",
    "Did I nod?",
    "What does nod mean?",
    "Don't nod",
  ]) {
    assert.equal(stream(["OK"], question).rows[1].cue, undefined);
  }
});

test("a slow YouTube request gets one Vietnamese acknowledgment across tool calls", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const c = new Conversation();
  const q = "oke luôn. mở youtube xem gần đây MTP có bài gì mới k";
  const id = c.start(q, "text");
  const shown = [];
  c.waitForReply(q, (text) => shown.push(text));
  t.mock.timers.tick(1000);
  c.accept({ id, seq: 1, kind: "tool", text: "browser" });
  t.mock.timers.tick(2499);
  assert.deepEqual(shown, []);
  t.mock.timers.tick(1);
  assert.match(c.rows.at(-1).text, /Để mình.*YouTube/);
  c.accept({ id, seq: 2, kind: "toolComplete" });
  c.accept({ id, seq: 3, kind: "tool", text: "browser" });
  t.mock.timers.tick(120000);
  assert.deepEqual(shown, [c.rows.at(-1).text]);
  assert.deepEqual(c.modelHistory(), [{ role: "user", text: q }]);
  c.accept({ id, seq: 4, kind: "delta", text: "Có nè." });
  assert.equal(c.rows.at(-1).acknowledgment, true);
  c.accept({ id, seq: 5, kind: "done" });
  assert.deepEqual(
    c.rows.map((r) => r.text),
    [q, shown[0], "Có nè."],
  );
  assert.deepEqual(
    c.modelHistory().map((row) => row.text),
    [q, "Có nè."],
  );
  assert.equal(c.retryQuestion().text, q);
  assert.equal(c.rows.length, 1);
});
test("ordinary chat goes straight to the answer", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const c = new Conversation();
  const q = "tốn tiền server quá nên giờ chuyển qua desktop app";
  let id = c.start(q, "voice");
  c.waitForReply(q, () => assert.fail("interrupted the answer"));
  t.mock.timers.tick(7000);
  c.accept({ id, seq: 1, kind: "delta", text: "Hợp lý đó." });
  t.mock.timers.tick(9000);
  c.accept({ id, seq: 2, kind: "done" });
  // The model's own lead-in is enough before a task.
  id = c.start("mở nhạc", "voice");
  c.waitForReply("mở nhạc", () => assert.fail("said it twice"));
  c.accept({ id, seq: 1, kind: "delta", text: "Để mình mở nhạc nha." });
  c.accept({ id, seq: 2, kind: "tool", text: "browser" });
  t.mock.timers.tick(20000);
});
test("fast replies, canceled turns, and errors never trigger a delayed acknowledgment", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const c = new Conversation();
  for (const kind of ["delta", "error", "auth", "done", "stop", "replace"]) {
    const id = c.start("Check YouTube", "voice");
    c.waitForReply("Check YouTube", () => assert.fail(kind));
    if (kind === "stop") c.stop();
    else if (kind === "replace") c.start("Next", "text");
    else c.accept({ id, seq: 1, kind, text: "ok" });
    t.mock.timers.tick(9000);
  }
});
test("a slow speech provider cannot hold up the answer behind a waiting message", () => {
  const a = session();
  a.reply({ text: "Let me check.", waiting: true }, true);
  const waiting = a.out.id;
  a.reply({ text: "Here's the answer." }, true);
  assert.notEqual(a.out.id, waiting);
  assert.equal(a.queue.length, 0);
  assert.equal(sent.at(-1).data.trim(), "Here's the answer.");
  a.stopOutput();
});
test("conversational punctuation survives split tokens, names, ranges and code", () => {
  const input =
    "Sơn Tùng M-TP — có bài mới.\n- SUPERCAR – mới ra\n- Video khác - xem sau.\n10–12, 5 - 2, `a — b`\n```sh\n- foo — bar\n```";
  const expected =
    "Sơn Tùng M-TP, có bài mới.\nSUPERCAR, mới ra\nVideo khác, xem sau.\n10–12, 5 - 2, `a — b`\n```sh\n- foo — bar\n```";
  for (const parts of [
    [input],
    [...input],
    ...Array.from(input, (_, i) => [input.slice(0, i), input.slice(i)]),
  ])
    assert.equal(stream(parts).rows[1].text, expected);
});

test("activity tracks overlapping calls and retains only public labels", () => {
  let now = 0;
  const c = new Conversation(() => now);
  const id = c.start("Look this up", "text");
  const tool = (seq, kind, text) => c.accept({ id, seq, kind, text });
  now = 500;
  tool(1, "tool", {
    id: "a",
    name: "browser_exec",
    label: "Opening the page",
    code: "secret",
  });
  now = 700;
  tool(2, "tool", { id: "b", name: "read_file" });
  now = 900;
  tool(3, "toolComplete", { id: "b", failed: true });
  now = 2300;
  tool(4, "toolComplete", { id: "a" });
  tool(5, "delta", "Found it.");
  tool(6, "done");
  const history = JSON.parse(JSON.stringify(c.rows));
  const activity = history[0].activity;
  assert.equal(activity.elapsed, 2300);
  assert.equal(activity.steps[0].label, "Opening the page");
  assert.equal(activity.steps[0].end, 2300);
  assert.equal(activity.steps[1].state, "Failed");
  assert.equal(activity.steps[1].end, 900);
  assert.ok(!JSON.stringify(history).includes("secret"));
  assert.ok(!JSON.stringify(c.modelHistory()).includes("browser_exec"));
  const retry = c.start(c.retryQuestion().text, "text", true);
  assert.deepEqual(c.activity.steps, []);
  c.accept({ id: retry, seq: 1, kind: "tool", text: "browser" });
  c.stop();
  assert.equal(c.rows[0].activity.steps[0].state, "Stopped");
});

test("a late model preamble before tools never becomes a second bubble or speech request", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const q = "oke cũng hay. Thôi giờ mở nhạc lofi nghe chơi";
  for (const lead of [
    "Để mình mở nhạc lofi cho bạn nghe hen.",
    "Sure, let me check.",
  ]) {
    const c = new Conversation(),
      audio = session();
    let seq = 0;
    const id = c.start(q, "text");
    const emit = dialogue(
      (kind, text) => {
        const previous = c.active;
        if (!c.accept({ id, seq: ++seq, kind, text })) return;
        if (kind === "delta") audio.reply(previous);
        else if (["tool", "done", "message"].includes(kind))
          audio.reply(previous, true);
      },
      "text",
      q,
    );
    c.waitForReply(q, (text) => audio.reply({ waiting: true, text }, true));
    t.mock.timers.tick(8000);
    const ack = c.rows.at(-1);
    assert.ok(ack.acknowledgment);
    audio.stopOutput("done");
    for (const tool of ["skill_view", "browser_exec"]) {
      for (const ch of lead) emit("delta", ch);
      emit("tool", tool);
      emit("toolComplete");
    }
    emit("delta", "Mở rồi nha.");
    emit("done");
    assert.deepEqual(
      c.rows.map((r) => r.text),
      [q, ack.text, "Mở rồi nha."],
    );
    assert.deepEqual(
      sent.filter((m) => m.kind === "finish").map((m) => m.data.trim()),
      [ack.text, "Mở rồi nha."],
    );
    assert.equal(c.rows[0].activity.steps.length, 2);
    audio.stopOutput();
  }
});
test("a legitimate final answer starting like a lead-in is retained", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const c = new Conversation();
  const id = c.start("Translate this", "voice");
  c.waitForReply("Translate this", () => {});
  t.mock.timers.tick(8000);
  c.accept({ id, kind: "delta", seq: 1, text: "Let me know." });
  c.accept({ id, kind: "done", seq: 2 });
  assert.equal(c.rows.at(-1).text, "Let me know.");
});
