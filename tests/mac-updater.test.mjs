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
function setup(
  t,
  { cut, ranges = true, url = address, inside = "0.2.0", refused } = {},
) {
  const folder = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), "zw-update-")),
    "files",
  );
  t.after(() =>
    fs.rmSync(path.dirname(folder), { recursive: true, force: true }),
  );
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
  const root = path.dirname(folder);
  const make = (bundle, version) => {
    fs.mkdirSync(path.join(bundle, "Contents"), { recursive: true });
    fs.writeFileSync(
      path.join(bundle, "Contents/Info.plist"),
      `<key>CFBundleShortVersionString</key>\n<string>${version}</string>`,
    );
  };
  const bundle = path.join(root, "apps/My App.app");
  make(bundle, "0.1.0");
  const app = new EventEmitter();
  app.quit = () => app.emit("quit");
  const got = [],
    reopened = [];
  const installer = mac({
    app,
    bundle,
    folder,
    send,
    unpack: async (file, to) => {
      got.push(fs.readFileSync(file));
      make(path.join(to, "ZeroWeight AI.app"), inside);
    },
    verify: async (next, current) => {
      assert.equal(current, bundle);
      if (refused) throw Error("signed by someone else");
    },
    reopen: (target) => reopened.push(target),
  });
  const installed = () =>
    /<string>(.*)</.exec(
      fs.readFileSync(path.join(bundle, "Contents/Info.plist"), "utf8"),
    )[1];
  const seen = [];
  const updates = updater({
    version: "0.1.0",
    feed: "https://example.test/feed",
    installer,
    send,
    notify: (state) => seen.push({ ...state }),
    beforeInstall: async () => {},
  });
  const until = async (status) => {
    while (updates.state().status !== status)
      await new Promise((r) => setTimeout(r, 2));
  };
  return {
    ...{ folder, asked, limits, updates, seen, until },
    ...{ app, bundle, got, reopened, installed },
  };
}

test("a Mac update shows progress, arrives intact and is unpacked before it is ready", async (t) => {
  const { folder, got, installed, updates, seen, until } = setup(t);
  await updates.check();
  await until("ready");
  assert.deepEqual(got, [zip]);
  const shown = seen.map((s) => s.percent).filter((p) => p !== undefined);
  assert.ok(shown.length > 3 && shown.at(-1) === 100);
  assert.deepEqual(
    shown,
    [...new Set(shown)].sort((a, b) => a - b),
  );
  assert.ok(fs.existsSync(path.join(folder, "next/ZeroWeight AI.app")));
  assert.equal(installed(), "0.1.0", "the running app is left alone");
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
    assert.deepEqual(u.got, [zip]);
    assert.deepEqual(u.asked, [0, ranges ? size : 0]);
  }
});
test("leftover files are removed and a damaged part starts over", async (t) => {
  const { folder, asked, got, updates, until } = setup(t);
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, "0.1.5.zip"), "old");
  fs.writeFileSync(path.join(folder, "0.2.0.zip.part"), Buffer.alloc(400000));
  await updates.check();
  await until("ready");
  assert.deepEqual(got, [zip]);
  assert.equal(asked.length, 2);
  assert.deepEqual(fs.readdirSync(folder).sort(), ["0.2.0.zip", "next"]);
});
test("an update address without encryption is refused", async (t) => {
  const { asked, updates, until } = setup(t, { url: "http://example.test/a" });
  await updates.check();
  await until("stopped");
  assert.deepEqual(asked, []);
});
test("restarting swaps the app at once and opens it again", async (t) => {
  const { bundle, installed, reopened, updates, until } = setup(t);
  await updates.check();
  await until("ready");
  await updates.install();
  assert.equal(installed(), "0.2.0");
  assert.deepEqual(reopened, [bundle]);
});
test("quitting normally installs too, without opening the app", async (t) => {
  const { app, installed, reopened, updates, until } = setup(t);
  await updates.check();
  await until("ready");
  app.quit();
  assert.equal(installed(), "0.2.0");
  assert.deepEqual(reopened, []);
});
test("a wrong signature or version is never installed or tried again", async (t) => {
  for (const options of [{ refused: true }, { inside: "0.1.9" }]) {
    const { app, asked, installed, folder, updates, until } = setup(t, options);
    await updates.check();
    await until("available");
    app.quit();
    assert.equal(installed(), "0.1.0");
    assert.equal(asked.length, 1);
    assert.deepEqual(fs.readdirSync(folder), ["failed"]);
  }
});
test("a failed swap keeps the old app", async (t) => {
  const { app, folder, installed, updates, until } = setup(t);
  await updates.check();
  await until("ready");
  fs.rmSync(path.join(folder, "next"), { recursive: true });
  app.quit();
  assert.equal(installed(), "0.1.0");
  assert.equal(fs.readFileSync(path.join(folder, "failed"), "utf8"), "0.2.0");
});
test("a folder that cannot be changed offers the download page", async (t) => {
  const { asked, bundle, updates, until } = setup(t);
  fs.chmodSync(path.dirname(bundle), 0o500);

  await updates.check();
  await until("available");
  assert.deepEqual(asked, []);
  fs.chmodSync(path.dirname(bundle), 0o700);
});
