import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import png from "png2icons/lib/UPNG.js";
import { desktopIcon } from "../scripts/icon.mjs";

test("native icon has transparent rounded corners and an intact center", () => {
  const original = fs.readFileSync("ui/mark.png");
  const icon = png.decode(desktopIcon(original));
  const { width: w, height: h } = icon;
  const rgba = new Uint8Array(png.toRGBA8(icon)[0]);
  for (const i of [0, w - 1, w * (h - 1), w * h - 1])
    assert.equal(rgba[4 * i + 3], 0);
  const src = new Uint8Array(png.toRGBA8(png.decode(original))[0]);
  assert.deepEqual(rgba.slice(w * h, 3 * w * h), src.slice(w * h, 3 * w * h));
  assert.equal(rgba[4 * (w / 2) + 3], 255);
});
