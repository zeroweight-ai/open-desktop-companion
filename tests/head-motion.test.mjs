import test from "node:test";
import assert from "node:assert/strict";
import { HeadMotion, reaction } from "../ui/reactions.mjs";

test("shake turns both ways over speech and eases back after an interruption", () => {
  const head = new HeadMotion();
  const speech = { HeadYaw: 10, HeadPitch: 3, HeadRoll: 1 };
  const yaw = [];
  for (let ms = 0; ms <= 560; ms += 40) {
    const shake = reaction({ action: "shake" }, ms);
    head.step(0.04, speech, ms, shake.HeadYaw);
    yaw.push(head.angles.HeadYaw);
  }
  assert.ok(Math.min(...yaw) < -6 && Math.max(...yaw) > 8);
  assert.ok(Math.max(...yaw) < 15);
  const before = head.angles.HeadYaw;
  head.step(0.04, { ...speech, HeadYaw: -10 });
  assert.ok(head.angles.HeadYaw < before && head.angles.HeadYaw > 0);
  for (let i = 0; i < 15; i++) head.step(0.04, speech);
  assert.ok(Math.abs(head.angles.HeadYaw - 10) < 0.01);
});
