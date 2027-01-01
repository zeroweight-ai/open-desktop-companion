import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import keyFile from "../desktop/keyfile.cjs";

test("saved keys survive a restart, stay private and can be deleted", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "zw-keys-"));
  const file = path.join(home, "keys.json");
  try {
    assert.equal(await keyFile(file)("Gemini").getPassword(), null);
    fs.writeFileSync(file + ".tmp", "", { mode: 0o644 });
    await keyFile(file)("Gemini").setPassword("one");
    await keyFile(file)("Claude").setPassword("two");
    if (process.platform !== "win32")
      assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(await keyFile(file)("Gemini").getPassword(), "one");
    assert.equal(await keyFile(file)("Gemini").deleteCredential(), true);
    assert.equal(await keyFile(file)("Gemini").deleteCredential(), false);
    assert.equal(await keyFile(file)("Gemini").getPassword(), null);
    assert.equal(await keyFile(file)("Claude").getPassword(), "two");
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
