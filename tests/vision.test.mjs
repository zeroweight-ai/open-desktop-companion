import test from "node:test";
import assert from "node:assert/strict";
import { needsFrame, RecentViews } from "../ui/vision.mjs";

test("a visual question followed by a joke request shares only the first frame", () => {
  const camera = { screen: false };
  camera.lastVisual = needsFrame(
    "Anh có thấy mình đang mặc cái áo màu gì không?",
    camera,
  );
  assert.equal(camera.lastVisual, true);
  assert.equal(needsFrame("Còn bây giờ thì sao?", camera), true);
  assert.equal(
    needsFrame("Ok, giờ kể cái gì đó vui vui nghe đi.", camera),
    false,
  );
  assert.equal(needsFrame("Now tell me a joke", camera), false);
  assert.equal(needsFrame("Còn bây giờ thì sao?", { screen: false }), false);
});
test("requests are specific to the shared source", () => {
  for (const [screen, text] of [
    [false, "Bạn có thấy là mình đang mặc áo màu gì không?"],
    [false, "Tôi đang cầm cái gì?"],
    [false, "What color is my shirt?"],
    [false, "How do I look?"],
    [true, "Bạn có thấy màn hình của mình không?"],
    [true, "Trên màn hình có gì?"],
    [true, "Bạn thấy gì trên màn hình?"],
    [true, "What can you see on my screen?"],
    [true, "What's on my screen?"],
    [true, "Where should I click?"],
  ]) {
    assert.equal(needsFrame(text, { screen }), true, text);
    assert.equal(needsFrame(text, { screen: !screen }), false, text);
  }
});
test("avoid incidental mentions, past questions, refusals and unrelated uploads", () => {
  for (const screen of [false, true]) {
    const view = { screen, lastVisual: true };
    for (const text of [
      "Don't look at my screen",
      "What color is my shirt in the photo?",
      "Can you see my point?",
      "Đừng nhìn vào camera",
      "Mình cảm thấy vui",
      "How do I look up a word?",
      "How do I share my screen?",
      "Bạn thấy mình nên làm gì?",
      "Mình giờ nên làm gì?",
      "What am I doing wrong with this code?",
      "What time is it?",
    ]) {
      assert.equal(needsFrame(text, view), false, text);
    }
    assert.equal(needsFrame("What do you see?", view, 1), false);
    assert.equal(needsFrame("/look compare these", view, 1), true);
  }
});

test("recent images expire independently and recall never refreshes their lifetime", (t) => {
  let now = 0,
    count;
  const views = new RecentViews(
    (n) => (count = n),
    () => now,
  );
  t.after(() => views.clear());
  for (let i = 0; i < 4; i++) {
    views.remember("frame" + i, false);
    now += 1000;
  }
  assert.equal(count, 3);
  assert.equal(views.recall("/recall 3 describe", false).url, "frame1");
  assert.equal(views.recall("/recall 2", true).url, "frame2");
  assert.equal(views.recall("Áo mình màu gì lúc nãy?", false).url, "frame3");
  assert.equal(views.recall("What was I wearing?", true).url, "frame3");
  assert.equal(views.recall("Do I have glasses on?", false).url, "frame3");
  now = 121000;
  assert.equal(views.recall("/recall 3", false), undefined);
  assert.equal(count, 2);
  now = 123000;
  assert.equal(views.recall("/recall", false), undefined);
  assert.equal(count, 0);
});
test("screen recall respects topic changes, active capture, uploads and forgetting", (t) => {
  const views = new RecentViews(() => {});
  t.after(() => views.clear());
  views.remember("screen1", true);
  assert.equal(
    views.recall("Lúc nãy trên màn hình có gì?", false).url,
    "screen1",
  );
  assert.equal(views.recall("What was on my screen?", true).url, "screen1");
  assert.equal(views.recall("What's on my screen?", true), undefined);
  for (const text of [
    "xin chào",
    "Ok, giờ kể cái gì đó vui vui nghe đi.",
    "Don't send the screenshot",
    "How do I take a screenshot?",
    "What color was my shirt?",
  ]) {
    assert.equal(views.recall(text, false), undefined, text);
  }
  assert.equal(views.recall("Read the screenshot", false, 1), undefined);
  views.clear();
  assert.equal(views.recall("/recall", false), undefined);
});

test("Vietnamese visibility checks work on the first turn, including casual spelling", () => {
  for (const text of [
    "thấy anh ko",
    "giờ thấy chưa",
    "Em nhìn thấy anh không?",
    "thay anh k",
    "Có thấy rõ mình hông?",
    "Bây giờ em thấy chưa?",
    "thấy anh rõ ko em?",
  ]) {
    assert.equal(needsFrame(text, { screen: false }), true, text);
  }
  assert.equal(needsFrame("giờ thấy chưa", { screen: true }), true);
  for (const text of ["thấy anh ko", "thấy anh rõ ko em?"])
    assert.equal(needsFrame(text, { screen: true }), false, text);
  for (const text of [
    "anh cảm thấy không vui",
    "giờ kể chuyện đi",
    "em thấy anh nên làm gì",
    "ko cần nhìn camera",
  ]) {
    assert.equal(
      needsFrame(text, { screen: false, lastVisual: true }),
      false,
      text,
    );
  }
});
