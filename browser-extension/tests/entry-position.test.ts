// entry-position.test.ts — 入口拖动阈值/靠边吸附/位置钳制/面板跟随纯函数单测。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clampEntryPosition,
  defaultEntryPosition,
  isDragMovement,
  panelPlacement,
  parseEntryPosition,
  serializeEntryPosition,
  snapEntryPosition,
} from "../src/entry-position.ts";

const size = { width: 96, height: 32 };
const viewport = { width: 1280, height: 800 };

test("拖动阈值：6px 内算点击，超过算拖动", () => {
  assert.equal(isDragMovement(0, 0), false);
  assert.equal(isDragMovement(3, 4), false); // hypot=5
  assert.equal(isDragMovement(6, 0), false);
  assert.equal(isDragMovement(7, 0), true);
  assert.equal(isDragMovement(-20, 20), true);
  assert.equal(isDragMovement(NaN as any, 0), false);
});

test("靠边吸附：中心在左半区吸左、右半区吸右，上下钳制", () => {
  const left = snapEntryPosition({ left: 300, top: 200 }, size, viewport);
  assert.deepEqual(left, { left: 12, top: 200, side: "left" });
  const right = snapEntryPosition({ left: 900, top: 200 }, size, viewport);
  assert.deepEqual(right, { left: 1280 - 96 - 12, top: 200, side: "right" });
  // 拖出上下界钳制
  assert.equal(snapEntryPosition({ left: 100, top: -500 }, size, viewport).top, 12);
  assert.equal(snapEntryPosition({ left: 100, top: 9999 }, size, viewport).top, 800 - 32 - 12);
});

test("位置钳制：四边不越界，小视口贴边", () => {
  assert.deepEqual(clampEntryPosition({ left: -100, top: -100 }, size, viewport), { left: 12, top: 12 });
  assert.deepEqual(
    clampEntryPosition({ left: 9999, top: 9999 }, size, viewport),
    { left: 1280 - 96 - 12, top: 800 - 32 - 12 },
  );
  const tiny = { width: 100, height: 60 };
  const clamped = clampEntryPosition({ left: 50, top: 50 }, size, tiny);
  assert.ok(clamped.left >= 12 && clamped.top >= 12);
});

test("默认位置右下角吸附", () => {
  const pos = defaultEntryPosition(size, viewport);
  assert.equal(pos.side, "right");
  assert.equal(pos.left, 1280 - 96 - 12);
  assert.equal(pos.top, 800 - 32 - 12);
});

test("持久化解析：合法回环，损坏返回 null", () => {
  const pos = { left: 12, top: 300, side: "left" as const };
  assert.deepEqual(parseEntryPosition(serializeEntryPosition(pos)), pos);
  assert.equal(parseEntryPosition(null), null);
  assert.equal(parseEntryPosition(""), null);
  assert.equal(parseEntryPosition("not-json"), null);
  assert.equal(parseEntryPosition('{"left":"x","top":1}'), null);
  assert.equal(parseEntryPosition('{"left":12}'), null);
});

test("面板跟随：靠左向右展开、靠右向左展开、不越界", () => {
  const panel = { width: 680, height: 640 };
  const leftEntry = { left: 12, top: 100, side: "left" as const, ...size };
  const placedLeft = panelPlacement(leftEntry, panel, viewport);
  assert.equal(placedLeft.left, 12 + 96 + 8);
  assert.equal(placedLeft.top, 100);

  const rightEntry = { left: 1280 - 96 - 12, top: 100, side: "right" as const, ...size };
  const placedRight = panelPlacement(rightEntry, panel, viewport);
  assert.equal(placedRight.left, 1280 - 96 - 12 - 680 - 8);
  assert.ok(placedRight.left + panel.width <= viewport.width - 12);

  // 入口靠下：面板底对齐入口底，不溢出
  const bottomEntry = { left: 12, top: 756, side: "left" as const, ...size };
  const placedBottom = panelPlacement(bottomEntry, panel, viewport);
  assert.ok(placedBottom.top + panel.height <= viewport.height - 12);
  assert.ok(placedBottom.top >= 12);
});

test("面板小屏适配：面板近全宽时钳制贴边", () => {
  const small = { width: 390, height: 700 };
  const panel = { width: 366, height: 616 };
  const entry = { left: 282, top: 650, side: "right" as const, ...size };
  const placed = panelPlacement(entry, panel, small);
  assert.ok(placed.left >= 12);
  assert.ok(placed.left + panel.width <= small.width - 12 + 1);
  assert.ok(placed.top >= 12 && placed.top + panel.height <= small.height - 12 + 1);
});

test("属性：随机位置吸附后恒在可视区且贴左右边", () => {
  let seed = 42;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let i = 0; i < 500; i++) {
    const vp = { width: 320 + rand() * 2000, height: 480 + rand() * 1200 };
    const pos = snapEntryPosition(
      { left: (rand() - 0.2) * vp.width * 1.4, top: (rand() - 0.2) * vp.height * 1.4 },
      size,
      vp,
    );
    assert.ok(pos.left === 12 || pos.left === Math.max(12, vp.width - size.width - 12), `left=${pos.left}`);
    assert.ok(pos.top >= 12 && pos.top + size.height <= vp.height - 12 + 1);
    assert.equal(pos.side, pos.left === 12 && vp.width > size.width + 24 ? "left" : pos.side);
  }
});
