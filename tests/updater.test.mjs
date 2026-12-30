import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import updater from "../desktop/updater.cjs";

const reply = (currentRelease) => async () => Response.json({ currentRelease });
function setup({ send, installer = null }) {
  const seen = [],
    calls = [];
  const updates = updater({
    version: "0.1.0",
    feed: "https://example.test/update.json",
    page: "https://example.test/latest",
    installer,
    send,
    notify: (state) => seen.push(state.status),
    openPage: async (page) => calls.push(page),
    beforeInstall: async () => calls.push("closed"),
  });
  return { updates, seen, calls };
}
function squirrel() {
  const fake = new EventEmitter();
  fake.checked = 0;
  fake.setFeedURL = (options) => (fake.options = options);
  fake.checkForUpdates = () => fake.checked++;
  fake.quitAndInstall = () => (fake.installed = true);
  return fake;
}

test("versions compare by number and reject malformed values", () => {
  assert.equal(updater.newer("0.10.0", "0.9.9"), true);
  assert.equal(updater.newer("1.0.0", "1.0.0"), false);
  assert.equal(updater.newer("0.9.0", "0.10.0"), false);
  assert.equal(updater.newer("latest", "0.1.0"), false);
});

test("an unsigned build offers the download page", async () => {
  const { updates, calls } = setup({ send: reply("0.2.0") });
  assert.equal((await updates.check()).status, "available");
  await updates.install();
  assert.deepEqual(calls, ["https://example.test/latest"]);
});

test("a signed build downloads once and closes cleanly before installing", async () => {
  const installer = squirrel();
  const { updates, calls } = setup({ send: reply("0.2.0"), installer });
  assert.equal((await updates.check()).status, "downloading");
  await updates.check();
  assert.equal(installer.checked, 1);
  assert.equal(installer.options.serverType, "json");
  await updates.install();
  assert.equal(installer.installed, undefined);
  installer.emit("update-downloaded");
  assert.deepEqual(updates.state(), {
    status: "ready",
    current: "0.1.0",
    version: "0.2.0",
  });
  await updates.install();
  assert.deepEqual(calls, ["closed"]);
  assert.equal(installer.installed, true);
});

test("a failed install falls back to the download page", async () => {
  const installer = squirrel();
  const { updates } = setup({ send: reply("0.2.0"), installer });
  await updates.check();
  installer.emit("error", Error("read-only volume"));
  assert.equal(updates.state().status, "available");
});

test("offline, missing and malformed feeds never claim to be current", async () => {
  for (const send of [
    async () => {
      throw Error("offline");
    },
    async () => new Response("Not Found", { status: 404 }),
    async () => new Response("<html>"),
    async () => Response.json({}),
  ]) {
    const { updates } = setup({ send });
    assert.equal((await updates.check()).status, "failed");
  }
  const { updates } = setup({ send: reply("0.1.0") });
  assert.equal((await updates.check()).status, "current");
});

test("an installer that finds nothing falls back to the download page", async () => {
  const installer = squirrel();
  const { updates } = setup({ send: reply("0.2.0"), installer });
  await updates.check();
  installer.emit("update-not-available");
  assert.equal(updates.state().status, "available");
});

test("Windows downloads from the feed folder and reopens after a silent install", async () => {
  const fake = new EventEmitter();
  fake.setFeedURL = (options) => (fake.options = options);
  fake.checkForUpdates = async () => {
    fake.checked = true;
    return { downloadPromise: Promise.reject(Error("offline")) };
  };
  fake.quitAndInstall = (...args) => (fake.installed = args);
  const installer = updater.windows(fake, "https://example.test/files");
  const { updates } = setup({ send: reply("0.2.0"), installer });
  assert.equal((await updates.check()).status, "downloading");
  assert.equal(fake.checked, true);
  assert.deepEqual(fake.options, {
    provider: "generic",
    url: "https://example.test/files",
  });
  fake.emit("update-downloaded");
  assert.equal(updates.state().status, "ready");
  await updates.install();
  assert.deepEqual(fake.installed, [true, true]);
});
