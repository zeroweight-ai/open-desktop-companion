import test from "node:test";
import assert from "node:assert/strict";
import { HeadMotion, reaction } from "../ui/reactions.mjs";

test("shake turns both ways over speech and eases back after an interruption", () => {
  const head = new HeadMotion();
  const speech = { HeadYaw: 10, HeadPitch: 3, HeadRoll: 1 };
  const yaw = [];
  for (let ms = 0; ms <= 560; ms += 40) {
    const shake = reaction({ action: "shake" }, ms);
    head.step(0.04, speech, [8, 4], ms, shake.HeadYaw);
    yaw.push(head.angles.HeadYaw);
  }
  assert.ok(Math.min(...yaw) < -6 && Math.max(...yaw) > 8);
  assert.ok(Math.max(...yaw) < 15);
  const before = head.angles.HeadYaw;
  head.step(0.04, { ...speech, HeadYaw: -10 }, [-8, -4]);
  assert.ok(head.angles.HeadYaw < before && head.angles.HeadYaw > 0);
  assert.ok(head.pan[0] > 0 && head.pan[0] < 8);
  for (let i = 0; i < 15; i++) head.step(0.04, speech, [0, 0]);
  assert.ok(
    Math.abs(head.angles.HeadYaw - 10) < 0.01 && Math.abs(head.pan[0]) < 0.01,
  );
});
