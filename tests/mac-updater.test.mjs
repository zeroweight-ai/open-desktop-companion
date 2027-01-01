import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import mac from "../desktop/mac-updater.cjs";
import updater from "../desktop/updater.cjs";

const zip = Buffer.from(Array.from({ length: 300000 }, (_, i) => i % 251));
const address = "https://example.test/app.zip";
const feed = {
  currentRelease: "0.2.0",
  releases: [
    { version: "0.2.0", updateTo: { version: "0.2.0", url: address } },
  ],
};
function setup(t, { cut, ranges = true, url = address } = {}) {
  const folder = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), "zw-update-")),
    "files",
  );
  t.after(() => fs.rmSync(path.dirname(folder), { recursive: true }));
  const asked = [];
  const limits = { cut };
  const send = async (target, { headers } = {}) => {
    if (target === "https://example.test/feed")
      return Response.json({
        ...feed,
        releases: [{ version: "0.2.0", updateTo: { url } }],
      });
    const from = ranges && /=(\d+)-/.exec(headers?.Range || "")?.[1];
    asked.push(Number(from || 0));
    if (from >= zip.length) return new Response(null, { status: 416 });
    const rest = zip.subarray(Number(from || 0));
    const body = new ReadableStream({
      async start(c) {
        for (let i = 0; i < rest.length; i += 50000) {
          if (limits.cut && i >= limits.cut)
            return c.error(Error("connection lost"));
          c.enqueue(new Uint8Array(rest.subarray(i, i + 50000)));
          await new Promise((r) => setTimeout(r, 2));
        }
        c.close();
      },
    });
    return new Response(body, {
      status: from ? 206 : 200,
      headers: { "content-length": rest.length },
    });
  };
  // Like Electron: reads the feed, then the ZIP that it names.
  const squirrel = new EventEmitter();
  squirrel.setFeedURL = (options) => (squirrel.feed = options.url);
  squirrel.checkForUpdates = async () => {
    const { releases } = await (await fetch(squirrel.feed)).json();
    const file = await fetch(releases[0].updateTo.url);
    squirrel.got = Buffer.from(await file.arrayBuffer());
    squirrel.emit("update-downloaded");
  };
  const installer = mac(squirrel, folder, send);
  const seen = [];
  const updates = updater({
    version: "0.1.0",
    feed: "https://example.test/feed",
    installer,
    send,
    notify: (state) => seen.push({ ...state }),
  });
  const until = async (status) => {
    while (updates.state().status !== status)
      await new Promise((r) => setTimeout(r, 2));
  };
  return { folder, asked, limits, squirrel, updates, seen, until };
}

test("a Mac update shows progress, arrives intact and leaves no files", async (t) => {
  const { folder, squirrel, updates, seen, until } = setup(t);
  await updates.check();
  await until("ready");
  assert.deepEqual(squirrel.got, zip);
  const shown = seen.map((s) => s.percent).filter((p) => p !== undefined);
  assert.ok(shown.length > 3 && shown.at(-1) === 100);
  assert.deepEqual(
    shown,
    [...new Set(shown)].sort((a, b) => a - b),
  );
  assert.equal(fs.existsSync(folder), false);
  await assert.rejects(fetch(squirrel.feed));
});
test("a stopped download continues where it left off", async (t) => {
  for (const ranges of [true, false]) {
    const u = setup(t, { cut: 100000, ranges });
    await u.updates.check();
    await u.until("stopped");
    const [part] = fs.readdirSync(u.folder);
    assert.equal(part, "0.2.0.zip.part");
    const size = fs.statSync(path.join(u.folder, part)).size;
    assert.ok(size > 0);
    u.limits.cut = 0;
    await u.updates.check();
    await u.until("ready");
    assert.deepEqual(u.squirrel.got, zip);
    assert.deepEqual(u.asked, [0, ranges ? size : 0]);
  }
});
test("leftover files are removed and a damaged part starts over", async (t) => {
  const { folder, asked, squirrel, updates, until } = setup(t);
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, "0.1.5.zip"), "old");
  fs.writeFileSync(path.join(folder, "0.2.0.zip.part"), Buffer.alloc(400000));
  await updates.check();
  await until("ready");
  assert.deepEqual(squirrel.got, zip);
  assert.equal(asked.length, 2);
  assert.equal(fs.existsSync(folder), false);
});
test("an update address without encryption is refused", async (t) => {
  const { asked, updates, until } = setup(t, { url: "http://example.test/a" });
  await updates.check();
  await until("stopped");
  assert.deepEqual(asked, []);
});
