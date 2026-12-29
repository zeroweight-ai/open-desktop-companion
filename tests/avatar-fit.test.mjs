import test from "node:test";
import assert from "node:assert/strict";
import { AvatarFit } from "../ui/avatar-fit.mjs";

test("mesh beyond the authored crop fits during motion, pan and window resize", () => {
  const crop = [153.5, 5, 1020.9, 1531];
  const fit = new AvatarFit(crop);
  function check(points, pan, width, height) {
    const frame = fit.measure(points, pan, width, height);
    const scale = Math.min(width / crop[2], height / crop[3]) * frame.zoom;
    for (let i = 0; i < points.length; i += 2) {
      assert.ok(
        Math.abs(points[i] - crop[0] - crop[2] / 2 - frame.pan[0]) * scale <
          width / 2,
      );
      assert.ok(
        Math.abs(points[i + 1] - crop[1] - crop[3] / 2 - frame.pan[1]) * scale <
          height / 2,
      );
    }
    return frame.size;
  }
  const idle = [90, 13, 1244, 1540];
  const size = check(idle, [0, 0], 280, 414);
  assert.ok(size.width / size.height > crop[2] / crop[3]);
  assert.equal(check(idle, [2, 2], 280, 414), undefined);
  const wide = check([-84, -40, 1390, 1620], [60, -15], 280, 414);
  assert.equal(wide, undefined);
  assert.equal(check(idle, [0, 0], 500, 230), undefined);
});

test("a moving silhouette and tracking drift leave zoom and window size stable", () => {
  const fit = new AvatarFit([153.5, 5, 1020.9, 1531]);
  const initial = fit.measure([90, 13, 1244, 1540], [0, 0], 354, 437);
  for (const direction of [-1, 1, 0]) {
    const x = 48 * direction;
    const frame = fit.measure([90 + x, 13, 1244 + x, 1540], [-x, x], 354, 437);
    assert.equal(frame.size, undefined);
    assert.equal(frame.zoom, initial.zoom);
  }
});
