import { test } from "node:test";
import assert from "node:assert/strict";
import localFile from "../desktop/files.cjs";
import { renderMarkdown } from "../ui/markdown.mjs";

const file = (text) => /data-file="([^"]*)"/.exec(renderMarkdown(text))?.[1];
test("file links work with spaces, brackets and accents", () => {
  for (const path of [
    "/Volumes/Data/filename.pdf",
    "/Volumes/My Drive/Báo cáo (1).pdf",
    "~/Downloads/a b.pdf",
    "file:///Users/me/a%20b.pdf",
    "C:\\Users\\me\\My Files\\a.pdf",
  ])
    assert.equal(file(`Here: [download **file**](${path}).`), path);
  assert.equal(file("[a](</tmp/a b.pdf>)"), "/tmp/a b.pdf");
  assert.equal(file('[a](/tmp/a.pdf "Report")'), "/tmp/a.pdf");
  const two = renderMarkdown("[a](/x/1.pdf) and [b](/x/2.pdf)");
  assert.equal(two.match(/data-file/g).length, 2);
  assert.match(two, /<a [^>]*>a<\/a> and <a [^>]*>b<\/a>/);
});
test("other links, code and unsafe addresses are unchanged", () => {
  assert.match(renderMarkdown("[a](https://x.test/b)"), /href="https:\/\/x/);
  for (const text of [
    "`[a](/tmp/a.pdf)`",
    "[a](javascript:alert(1))",
    "[a](//server/share)",
    "[a](/tmp/unfinished",
  ])
    assert.doesNotMatch(renderMarkdown(text), /<a /);
  assert.doesNotMatch(
    renderMarkdown('[a](/tmp/"><img src=x onerror=alert(1)>.pdf)'),
    /<img/,
  );
});
test("a file link becomes a path only when the file is on this computer", () => {
  const find = (link, files, platform = "darwin", home = "/Users/me") =>
    localFile(link, home, { platform, exists: (p) => files.includes(p) });
  assert.equal(
    find("/Volumes/D/a.pdf", ["/Volumes/D/a.pdf"]),
    "/Volumes/D/a.pdf",
  );
  assert.equal(find("~/a b.pdf", ["/Users/me/a b.pdf"]), "/Users/me/a b.pdf");
  assert.equal(find("file:///x/a%20b.pdf", ["/x/a b.pdf"]), "/x/a b.pdf");
  assert.equal(
    find("/x/a%20b.pdf", ["/x/a%20b.pdf", "/x/a b.pdf"]),
    "/x/a%20b.pdf",
  );
  assert.equal(find("/x/100%.pdf", ["/x/100%.pdf"]), "/x/100%.pdf");
  assert.equal(find("/gone.pdf", []), null);
  assert.equal(find("a.pdf", ["a.pdf"]), null);
  assert.equal(find("file:///C:/a.pdf", ["C:\\a.pdf"], "win32"), "C:\\a.pdf");
  const asked = [];
  const network = { platform: "win32", exists: (p) => asked.push(p) };
  for (const link of [
    "\\\\evil\\a",
    "//evil/a",
    "file://evil/a",
    "file:////evil/a",
    "file:///%5C%5Cevil/a",
    "/%2Fevil/a",
  ])
    assert.equal(localFile(link, "C:\\Users\\me", network), null, link);
  assert.deepEqual(asked, []);
});
