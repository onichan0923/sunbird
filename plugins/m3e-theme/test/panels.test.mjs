import assert from "node:assert/strict";
import test from "node:test";
import { createChat } from "./host.mjs";

const stock = { fill: 0xff242429, opaque: true };

test("expression picker colours its shell even before the grid exists, without touching emoji", () => {
  const { root, add, notify, styles, events, originals, onSelected, onAppearance } = createChat();
  const pane = add(root, "view", "xp-sheet", stock);
  const content = add(pane, "view", "xp-content", stock);
  const rail = add(content, "view", "xp-tabs-control", stock);
  const items = [0, 1, 2].map(i => {
    const tab = add(rail, "view", "xp-tabs-control:segment:" + i, { pressable: true, selected: i === 0 });
    return { tab, label: add(tab, "text") };
  });
  const box = add(content, "view", "xp-search", stock);
  const search = add(box, "input", "expression.search");
  for (const node of [pane, content, rail, search]) notify(node);
  assert.equal(styles.get(pane.id).background, 0xff291e21);
  assert.equal(styles.get(content.id).background, 0xff291e21);
  assert.equal(styles.get(box.id).background, 0xff35292c);
  assert.equal(styles.get(search.id).selectionColor, 0xffefb3c5);
  assert.equal(styles.get(items[0].tab.id).background, 0xffefb3c5);
  const grid = add(content, "list", "xp.grid", stock);
  const emoji = add(grid, "image", "expression.emoji:custom:4");
  notify(grid);
  events.get("press")({ node: items[1].tab.id });
  assert.equal(styles.get(items[1].label.id).color, 0xff4b2733);
  originals.get(items[0].tab.id).selected = false;
  originals.get(items[2].tab.id).selected = true;
  onSelected(items[2].tab);
  assert.equal(styles.get(items[2].tab.id).background, 0xffefb3c5);
  assert.equal(styles.get(items[1].tab.id).background, 0);
  onAppearance({ dark: false });
  assert.equal(styles.get(grid.id).background, 0xfffff6f7);
  assert.equal(styles.get(items[2].tab.id).background, 0xff814d5f);
  assert.equal(styles.has(emoji.id), false);
});

test("channel details follow paging, reused member rows and theme changes without tinting role or custom art", () => {
  const { root, add, notify, events, styles, onAppearance } = createChat();
  const pane = add(root, "view", "channel.details", stock);
  const header = add(pane, "view", "channel-details-header", stock);
  const bar = add(pane, "hscroll", "channel-details-tab-bar", stock);
  const labels = [0, 1, 2, 3].map(i => add(add(bar, "view", null, { role: "tab", selected: i === 0 }), "text"));
  const pages = add(pane, "stack", "channel-details-pages", stock);
  const list = add(pages, "list", null, stock);
  const card = add(list, "view", null, stock);
  const member = add(card, "view", "channel.details.member:3", { pressable: true });
  const avatar = add(member, "image");
  const name = add(member, "text");
  const custom = add(card, "stack", "channel.details.member:4", { gradient: true, ...stock });
  const art = add(custom, "image");
  for (const n of [pane, header, bar, pages, member, custom]) notify(n);
  assert.equal(styles.get(pane.id).background, 0xff22171a);
  assert.equal(styles.get(header.id).background, 0xff22171a);
  assert.equal(styles.get(card.id).background, 0xff35292c);
  assert.equal(styles.get(labels[0].id).color, 0xffefb3c5);
  events.get("pageSelect")({ node: pages.id, payload: { index: 2 } });
  assert.equal(styles.get(labels[2].id).color, 0xffefb3c5);
  assert.equal(styles.get(labels[0].id).color, 0xffcfbfc2);
  onAppearance({ dark: false });
  assert.equal(styles.get(card.id).background, 0xfffff8f8);
  const reused = add(card, "view", "channel.details.member:88", stock);
  notify(reused);
  assert.equal(styles.get(reused.id).background, 0xfffff8f8);
  for (const n of [name, art, avatar, custom]) assert.equal(styles.has(n.id), false);
});
