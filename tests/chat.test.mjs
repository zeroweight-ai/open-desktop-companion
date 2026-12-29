import { dialogue } from "../desktop/dialogue.cjs";
import test from "node:test";
import assert from "node:assert/strict";
import { renderMarkdown } from "../ui/markdown.mjs";
import { insertTags } from "../ui/attachments.mjs";
import agent from "../desktop/agent.cjs";

test("Markdown formats rich text without loading remote content or executing HTML", () => {
  const html = renderMarkdown(
    "# Title\n\n**bold** and *italic*\n\n- item\n\n~~~js\nx < y\n~~~\n\na|b\n---|---\n1|2\n\n[docs](https://example.com)\n<img src=x> ![track](https://example.com/t) [bad](javascript:alert(1)) [local](file:///etc/passwd)",
  );
  for (const tag of ["h1", "strong", "em", "li", "pre", "table", "a"])
    assert.match(html, new RegExp("<" + tag + "[ >]"));
  assert.match(html, /x &lt; y/);
  assert.doesNotMatch(html, /<img|href="(?:javascript|file):/i);
});

test("image tags replace the selection and preserve surrounding words", () => {
  const input = {
    value: "compare this now",
    selectionStart: 8,
    selectionEnd: 12,
    maxLength: 8000,
    setRangeText(text, start, end, mode) {
      assert.equal(mode, "end");
      this.value = this.value.slice(0, start) + text + this.value.slice(end);
    },
  };
  insertTags(input, [{ id: 2 }, { id: 4 }]);
  assert.equal(input.value, "compare [Image #2] [Image #4] now");
  input.maxLength = 10;
  assert.throws(() => insertTags(input, [{ id: 1 }]));
});

test("reject oversized image sets before calling the provider", async () => {
  let called = false;
  const events = [];
  await agent.run(
    { id: 1, images: Array(6).fill({}) },
    "",
    async () => {
      called = true;
    },
    (_, event) => events.push(event),
  );
  assert.equal(called, false);
  assert.equal(events.at(-1).kind, "error");
});

test("Text mode keeps multiline Markdown in one bubble across streamed chunks", () => {
  const chunks = [];
  const send = dialogue((kind, text) => chunks.push([kind, text]), "text");
  const message =
    "1. Alpha\n\n   More detail\n\n2. Beta\n\n```js\n[happy:nod]\n```";
  for (const char of message) send("delta", char);
  send("done");
  assert.equal(
    chunks.some(([kind]) => kind === "message"),
    false,
  );
  assert.equal(chunks.map(([, text]) => text).join(""), message);
});
