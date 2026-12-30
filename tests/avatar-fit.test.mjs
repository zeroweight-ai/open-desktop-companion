import test from "node:test";
import assert from "node:assert/strict";
import { AvatarFit } from "../ui/avatar-fit.mjs";
import { moveBody } from "../ui/performer.mjs";

const crop = [153.5, 5, 1020.9, 1531];
const idle = [90, 13, 1244, 1540];
// Where a mesh point lands in the window, in pixels.
function project(frame, [x, y], width, height) {
  const scale = Math.min(width / crop[2], height / crop[3]) * frame.zoom;
  return [
    width / 2 + (x - crop[0] - crop[2] / 2 - frame.pan[0]) * scale,
    height / 2 + (y - crop[1] - crop[3] / 2 - frame.pan[1]) * scale,
  ];
}

test("the head and arms stay in view while the waist sits below the window", () => {
  const fit = new AvatarFit(crop);
  const { size } = fit.measure(idle, 280, 414);
  assert.ok(size.width / size.height > crop[2] / crop[3]);
  for (const [points, width, height] of [
    [idle, 280, 414],
    [idle, 500, 230],
    [[-60, 13, 1094, 1540], 280, 414],
    [[260, 13, 1420, 1540], 280, 414],
  ]) {
    const frame = fit.measure(points, width, height);
    assert.equal(frame.size, undefined);
    const [left, top] = project(frame, points, width, height);
    const [right, bottom] = project(frame, points.slice(2), width, height);
    assert.ok(left > 0 && right < width && top > 0);
    assert.ok(bottom > height);
  }
});

test("the camera holds still, so moving the body moves it on screen", () => {
  const fit = new AvatarFit(crop);
  const rest = fit.measure(idle, 375, 380);
  for (const x of [-0.06, 0.06]) {
    const points = [...idle];
    moveBody(points, { x, y: 0.03, zoom: 1, lean: 0 }, fit.body);
    const frame = fit.measure(points, 375, 380);
    assert.deepEqual(frame.pan, rest.pan);
    assert.equal(frame.zoom, rest.zoom);
    assert.ok(Math.abs(points[2] - idle[2] - x * 1527) < 1e-6);
    // Even at its highest the cut-off waist stays hidden.
    assert.ok(project(frame, points.slice(2), 375, 380)[1] > 380);
  }
});
