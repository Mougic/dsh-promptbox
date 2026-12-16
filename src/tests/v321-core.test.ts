// v321-core.test.ts — v3.2.1 全部标签下拉点开后无法选择回归
// 根因：标签菜单挂 body 顶层后不在触发器容器内，点击选项时焦点移入菜单，
// 触发器 focusout 误判离开并在 click 到达前关菜单。判定必须认触发器+菜单两容器。
import { test } from "node:test";
import assert from "node:assert/strict";
import { isPopoverInternalTarget, shouldClosePopoverOnFocusOut, toggleTagSelection } from "../client/logic.ts";

// 最小 DOM 替身：parent 链 + contains
class FakeNode {
  parent: FakeNode | null = null;
  constructor(parent: FakeNode | null = null) { this.parent = parent; }
  contains(node: any): boolean {
    let cur: any = node;
    while (cur) { if (cur === this) return true; cur = cur.parent; }
    return false;
  }
}

test("isPopoverInternalTarget：触发器内、菜单内都算内部，外部不算", () => {
  const triggerWrap = new FakeNode();
  const trigger = new FakeNode(triggerWrap);
  const menu = new FakeNode(); // 挂 body 顶层，与触发器无祖先关系
  const option = new FakeNode(menu);
  const optionLabel = new FakeNode(option);
  const outside = new FakeNode();
  assert.equal(isPopoverInternalTarget(trigger, [triggerWrap, menu]), true);
  assert.equal(isPopoverInternalTarget(option, [triggerWrap, menu]), true, "菜单选项是内部目标（根因回归）");
  assert.equal(isPopoverInternalTarget(optionLabel, [triggerWrap, menu]), true);
  assert.equal(isPopoverInternalTarget(menu, [triggerWrap, menu]), true);
  assert.equal(isPopoverInternalTarget(outside, [triggerWrap, menu]), false);
  assert.equal(isPopoverInternalTarget(null, [triggerWrap, menu]), false);
  assert.equal(isPopoverInternalTarget(option, [triggerWrap, null]), false, "菜单未开时选项不算内部");
});

test("shouldClosePopoverOnFocusOut：焦点移入菜单不关，移出才关，内部按下不关", () => {
  const triggerWrap = new FakeNode();
  const menu = new FakeNode();
  const option = new FakeNode(menu);
  const search = new FakeNode();
  const body = new FakeNode();
  // Chromium：mousedown 选项后焦点落在选项（菜单内）→ 不关，click 能到达
  assert.equal(shouldClosePopoverOnFocusOut(option, [triggerWrap, menu]), false);
  // Safari：点按钮不聚焦，activeElement 落 body，但正按在菜单内 → 不关
  assert.equal(shouldClosePopoverOnFocusOut(body, [triggerWrap, menu], true), false);
  // 焦点真离开到搜索框 → 关
  assert.equal(shouldClosePopoverOnFocusOut(search, [triggerWrap, menu]), true);
  // 焦点落 body 且无内部按下（点外部）→ 关
  assert.equal(shouldClosePopoverOnFocusOut(body, [triggerWrap, menu], false), true);
  assert.equal(shouldClosePopoverOnFocusOut(null, [triggerWrap, menu]), true);
});

test("toggleTagSelection：多标签 AND 点选切换、再点取消、顺序不重复", () => {
  assert.deepEqual(toggleTagSelection([], "通用"), ["通用"]);
  assert.deepEqual(toggleTagSelection(["通用"], "高频"), ["通用", "高频"]);
  assert.deepEqual(toggleTagSelection(["通用", "高频"], "通用"), ["高频"]);
  assert.deepEqual(toggleTagSelection(["高频"], "高频"), [], "取消最后一个=清除筛选");
  // 属性：任意序列点选后无重复，且点两次同一标签回到原集合
  let seed = 42;
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pool = ["a", "b", "c", "d", "e"];
  for (let i = 0; i < 200; i++) {
    let tags: string[] = [];
    for (let j = 0; j < 12; j++) tags = toggleTagSelection(tags, pool[Math.floor(rand() * pool.length)]);
    assert.equal(new Set(tags).size, tags.length, "无重复");
    const tag = pool[Math.floor(rand() * pool.length)];
    assert.deepEqual(
      [...toggleTagSelection(toggleTagSelection(tags, tag), tag)].sort(),
      [...tags].sort(),
      "同标签点两次回到原集合",
    );
  }
});
