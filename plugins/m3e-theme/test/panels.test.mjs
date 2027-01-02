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
  assert.equal(styles.get(labels[0].id).color, 0xff4b2733);
  events.get("pageSelect")({ node: pages.id, payload: { index: 2 } });
  assert.equal(styles.get(labels[2].id).color, 0xff4b2733);
  assert.equal(styles.get(labels[0].id).color, 0xffcfbfc2);
  onAppearance({ dark: false });
  assert.equal(styles.get(card.id).background, 0xfffff8f8);
  const reused = add(card, "view", "channel.details.member:88", stock);
  notify(reused);
  assert.equal(styles.get(reused.id).background, 0xfffff8f8);
  for (const n of [name, art, avatar, custom]) assert.equal(styles.has(n.id), false);
});

test("picker with anonymous rows, a drag handle and an unlabelled segmented rail", () => {
  const { root, add, notify, styles, events, tags, originals, onSelected, onAppearance } = createChat();
  const host = add(root, "stack");
  const pane = add(host, "view", "xp-sheet", { ...stock, topLeft: 24, topRight: 24 });
  const content = add(pane, "view");
  const grip = add(content, "view", null, { horizontal: true, pressable: true, height: 20 });
  const handle = add(grip, "view", null, { ...stock, height: 4 });
  add(content, "stack", "xp-handle");
  const body = add(content, "view");
  const rail = add(add(body, "view"), "stack", null, stock);
  const thumb = add(rail, "view", null, { ...stock, height: 34 });
  const row = add(rail, "view", null, { horizontal: true });
  const tabs = [0, 1, 2].map(i => add(row, "view", "xp-tabs-control:segment:" + i,
    { pressable: true, selected: i === 0 }));
  const labels = tabs.map(n => add(n, "text"));
  const box = add(body, "view", null, { horizontal: true, ...stock });
  const icon = add(box, "image");
  const inner = add(box, "view", null, stock);
  const input = add(inner, "input", "expression.search");
  const grid = add(body, "list", "xp.grid");
  for (let i = 0; i < 12; i++) add(grid, "image");
  const opener = add(root, "view", "composer.expressions");
  events.get("press")({node: opener.id, accessibilityId: opener.accessibilityId});
  for (const n of [pane, input, ...tabs, grid]) notify(n);
  assert.equal(tags.has(pane.id), false, "corner overlays must not cover the tab row");
  assert.equal(styles.get(pane.id).radiusTopLeft ?? 24, 24);
  assert.equal(styles.get(handle.id).background, 0xffa38c93);
  assert.equal(styles.get(thumb.id).background, 0);
  assert.equal(styles.get(tabs[0].id).background, 0xffefb3c5);
  assert.equal(styles.get(labels[0].id).color, 0xff4b2733);
  originals.get(tabs[0].id).selected = false;
  originals.get(tabs[2].id).selected = true;
  onSelected(tabs[2]);
  assert.equal(styles.get(tabs[2].id).background, 0xffefb3c5);
  assert.equal(styles.get(tabs[0].id).background, 0);
  for (const n of [box, inner, input]) {
    assert.equal(styles.get(n.id).background, n === box ? 0xff35292c : 0);
    assert.equal(styles.get(n.id).borderWidth, 0);
  }
  assert.equal(styles.get(icon.id).tint, 0xffcfbfc2);
  onAppearance({ dark: false });
  assert.equal(styles.get(box.id).background, 0xfffff8f8);
  assert.equal(styles.get(handle.id).background, 0xff827378);
  assert.equal(styles.get(tabs[2].id).background, 0xff814d5f);
});

for (const named of [false, true]) {
  test("server search: shared icon/input surface, scoped tabs and focus, named=" + named, () => {
    const { root, add, notify, styles, events, originals, onSelected, onAppearance } = createChat();
    const bgChat = add(root, "view", "chat-body", stock);
    const screen = add(root, "view", named ? "search-screen" : null, stock);
    const top = add(screen, "view", null, { horizontal: true, ...stock });
    const back = add(top, "view", null, { pressable: true });
    add(back, "image");
    const box = add(top, "view", named ? "search-field" : null, stock);
    const row = add(box, "view", null, { horizontal: true, ...stock });
    const icon = add(add(row, "view"), "image");
    const field = add(row, "input", "search.input");
    const filters = add(top, "view", "search.filters", { pressable: true });
    add(filters, "image");
    const rail = add(screen, "hscroll", named ? "search-tabs" : null);
    const buttons = add(rail, "view", null, { horizontal: true });
    const tabs = [0, 1, 2, 3].map(i => add(buttons, "view", null,
      { pressable: true, role: "tab", selected: i === 0 }));
    const labels = tabs.map(tab => add(tab, "text"));
    const results = add(screen, "list", named ? "search-results" : null, stock);
    const result = add(results, "view", "search.result:7", { pressable: true, ...stock });
    const thumb = add(result, "image");
    const role = add(result, "text");
    for (const n of [screen, box, rail, field, filters, results]) notify(n);
    assert.equal(styles.get(screen.id).background, 0xff22171a);
    assert.equal(styles.get(results.id).background, 0xff22171a);
    assert.equal(styles.get(box.id).background, 0xff35292c);
    assert.equal(styles.get(icon.id).tint, 0xffcfbfc2);
    assert.equal(styles.get(row.id).background, 0);
    assert.equal(styles.get(field.id).background, 0);
    assert.equal(styles.get(labels[0].id).color, 0xff4b2733);
    styles.delete(box.id);
    events.get("focus")({ node: field.id, accessibilityId: field.accessibilityId });
    assert.equal(styles.get(box.id).focusBorderColor, 0);
    assert.equal(styles.get(box.id).borderWidth, 0);
    events.get("press")({ node: tabs[2].id });
    assert.equal(styles.get(labels[2].id).color, 0xff4b2733);
    originals.get(tabs[0].id).selected = false;
    originals.get(tabs[3].id).selected = true;
    onSelected(tabs[3]);
    assert.equal(styles.get(labels[2].id).color, 0xffcfbfc2);
    assert.equal(styles.get(labels[3].id).color, 0xff4b2733);
    onAppearance({ dark: false });
    assert.equal(styles.get(screen.id).background, 0xfffae9ed);
    assert.equal(styles.get(box.id).background, 0xfffff8f8);
    assert.equal(styles.get(labels[3].id).color, 0xffffffff);
    for (const n of [bgChat, result, thumb, role, back, filters]) assert.equal(styles.has(n.id), false);
  });
}

test("360208 picker resolves four anonymous rows from the empty stack beside its grip", () => {
  const { root, add, notify, styles, events, originals, tags, onSelected, onAppearance } = createChat();
  const host = add(root, "stack");
  const sheet = add(host, "view", "xp-sheet", { ...stock, topLeft: 24, topRight: 24 });
  const frame = add(sheet, "view");
  const grip = add(frame, "view", null, { horizontal: true, height: 20, pressable: true });
  const handle = add(grip, "view", null, { ...stock, height: 4 });
  const empty = add(frame, "stack", "xp-content");
  const body = add(frame, "view");
  const rail = add(body, "view");
  const lane = add(add(rail, "view"), "stack", null, stock);
  const thumb = add(lane, "view", null, stock);
  const buttons = add(lane, "view", null, { horizontal: true });
  const tabs = [0, 1, 2].map(i => add(buttons, "view", null, { pressable: true, selected: i === 0 }));
  const labels = tabs.map(n => add(n, "text"));
  const box = add(body, "view", null, { horizontal: true });
  const child = add(add(box, "view"), "view", null, { horizontal: true, ...stock });
  const icon = add(child, "image");
  const input = add(add(child, "view", null, stock), "input", "expression.search");
  const viewport = add(body, "stack");
  const grid = add(viewport, "view", "xp.grid", stock);
  const emoji = add(grid, "image");
  const fade = add(viewport, "stack", null, { gradient: true, height: 9 });
  const footer = add(body, "view", null, stock);
  const categoryRow = add(footer, "view", null, { horizontal: true, height: 40 });
  const category = add(categoryRow, "image");
  add(categoryRow, "image");
  notify(empty);
  assert.equal(styles.get(sheet.id).background, 0xff291e21);
  assert.equal(styles.get(handle.id).background, 0xffa38c93);
  assert.equal(styles.get(thumb.id).background, 0);
  assert.equal(styles.get(tabs[0].id).background, 0xffefb3c5);
  assert.equal(styles.get(box.id).background, 0xff35292c);
  assert.equal(styles.get(child.id).background, 0);
  assert.equal(styles.get(icon.id).tint, 0xffcfbfc2);
  assert.equal(styles.get(input.id).focusBorderColor, 0);
  assert.equal(styles.get(fade.id).gradient, null);
  assert.equal(styles.get(footer.id).background, 0xff291e21);
  events.get("press")({ node: tabs[1].id });
  assert.equal(styles.get(labels[1].id).color, 0xff4b2733);
  originals.get(tabs[0].id).selected = false;
  originals.get(tabs[2].id).selected = true;
  onSelected(tabs[2]);
  notify(grid);
  notify(input);
  assert.equal(styles.get(tabs[2].id).background, 0xffefb3c5);
  onAppearance({ dark: false });
  assert.equal(styles.get(footer.id).background, 0xfffff6f7);
  assert.equal(styles.get(tabs[2].id).background, 0xff814d5f);
  assert.equal(tags.has(sheet.id), false);
  for (const n of [empty, emoji, category]) assert.equal(styles.has(n.id), false);
});

test("drawer uses one round account row and a round bell inside a transparent slot", () => {
  const { root, add, notify, styles, events, onAppearance } = createChat();
  const outside = add(root, "stack", null, { bg: 0x80303030 });
  const dock = add(outside, "stack", "panels-dock-slot");
  const inset = add(dock, "view", null, { ...stock, height: 16 });
  const wrap = add(dock, "stack", null, { gradient: true });
  const row = add(wrap, "view", null, { horizontal: true, height: 60 });
  const left = add(row, "view", null, { ...stock, pressable: true });
  const pic = add(left, "stack");
  const avatar = add(pic, "image", "Avatar");
  const status = add(pic, "view", null, { fill: 0xff00ff00 });
  const label = add(left, "text");
  const slot = add(row, "view", null, stock);
  const bell = add(slot, "view", null, { ...stock, pressable: true });
  const face = add(bell, "view", null, stock);
  const icon = add(face, "image");
  const badge = add(face, "view", null, { fill: 0xffff0000 });
  const count = add(badge, "text");
  notify(dock);
  assert.equal(styles.get(row.id).background, 0xff35292c);
  assert.equal(styles.get(row.id).radius, 30);
  assert.equal(styles.get(row.id).padding, undefined);
  assert.equal(styles.get(left.id).background, 0);
  assert.equal(styles.get(wrap.id).gradient, null);
  for (const layer of [outside, dock, wrap]) {
    assert.equal(styles.get(layer.id).background, 0);
    assert.equal(styles.get(layer.id).bg, 0);
    assert.equal(styles.get(layer.id).backdropBlur, 0);
    assert.equal(styles.get(layer.id).shadow, null);
  }
  assert.equal(styles.get(row.id).bgRadius, 30);
  assert.equal(styles.get(inset.id).background, 0xff22171a);
  assert.equal(styles.get(slot.id).background, 0);
  assert.equal(styles.get(face.id).background, 0);
  styles.delete(bell.id);
  events.get("appeared")({node: dock.id, accessibilityId: dock.accessibilityId});
  assert.equal(styles.get(bell.id).radius, 22);
  assert.equal(styles.get(bell.id).background !== 0, true);
  onAppearance({ dark: false });
  assert.equal(styles.get(row.id).background, 0xfffff8f8);
  assert.equal(styles.get(inset.id).background, 0xfffae9ed);
  for (const n of [avatar, status, label, icon, badge, count]) assert.equal(styles.has(n.id), false);
});

test("server search finds a plain scrollable label strip but skips photo suggestions", () => {
  const { root, add, notify, styles, events } = createChat();
  const screen = add(root, "stack", null, stock);
  const top = add(screen, "view", null, { horizontal: true });
  const box = add(top, "view");
  const field = add(box, "input", "search.input");
  add(top, "view", "search.filters", { pressable: true });
  const strip = add(screen, "hscroll");
  const row = add(strip, "view", null, { horizontal: true });
  const tabs = [0, 1, 2].map(i => add(row, "view", null, { pressable: true, selected: i === 1 }));
  const labels = tabs.map(n => add(n, "text"));
  const underline = add(row, "view", null, { height: 2, brandFill: true });
  const photos = add(screen, "hscroll");
  const media = [0, 1, 2].map(i => add(photos, "view", null, { pressable: true, selected: i === 0 }));
  for (const n of media) { add(n, "text"); add(n, "image"); }
  notify(field);
  assert.equal(styles.get(labels[1].id).color, 0xff4b2733);
  assert.equal(styles.get(underline.id).opacity, 0);
  events.get("press")({node: tabs[2].id});
  assert.equal(styles.get(labels[2].id).color, 0xff4b2733);
  for (const n of media) assert.equal(styles.has(n.id), false);
});

test("search page selection survives focus without a selection property", () => {
  const { root, add, notify, events, styles } = createChat();
  const screen = add(root, "stack", "search-screen", stock);
  const frame = add(screen, "view", "search-frame");
  const field = add(frame, "input", "search.input");
  const bar = add(screen, "view", null, { horizontal: true });
  const tabs = [0, 1, 2].map(() => add(bar, "view", null, { role: "tab", pressable: true }));
  const labels = tabs.map(n => add(n, "text"));
  const pages = add(screen, "stack", "search-pages");
  notify(field);
  assert.equal(styles.get(labels[0].id).color, 0xff4b2733);
  events.get("pageSelect")({ node: pages.id, payload: { index: 2 } });
  events.get("focus")({node: field.id, accessibilityId: field.accessibilityId});
  assert.equal(styles.get(labels[0].id).color, 0xffcfbfc2);
  assert.equal(styles.get(labels[2].id).color, 0xff4b2733);
});

for (const scoped of [false, true]) {
  test("360208 search field covers the scrollable query and clears the focus overlay, scoped=" + scoped, () => {
    const { root, add, notify, events, styles, onAppearance } = createChat();
    const screen = add(root, "stack", "search-root");
    const column = add(screen, "view");
    const toolbar = add(column, "view", null, { horizontal: true });
    const back = add(toolbar, "view", null, { horizontal: true, pressable: true, height: 46 });
    add(back, "image");
    const box = add(toolbar, "view");
    const line = add(box, "view", null, { horizontal: true });
    const frame = add(line, "view");
    const row = add(frame, "view", null, { horizontal: true });
    const magnifier = add(add(row, "view"), "image");
    const query = add(row, "view", null, { horizontal: true });
    const scroll = add(query, "hscroll");
    const terms = add(scroll, "view", null, { horizontal: true });
    const chip = scoped ? add(terms, "view", "search-chip", { pressable: true }) : null;
    if (chip) add(chip, "text");
    const input = add(terms, "input", "search.input");
    const stroke = add(frame, "stack");
    add(add(line, "stack", null, { height: 1 }), "text");
    const filters = add(add(toolbar, "view"), "view", scoped ? null : "search.filters", { pressable: true });
    add(filters, "image");
    const result = add(add(column, "list"), "image");
    notify(input);
    for (const event of ["focus", "changeText"]) {
      styles.delete(stroke.id);
      events.get(event)({node: input.id, accessibilityId: input.accessibilityId});
      assert.equal(styles.get(box.id).background, 0xff35292c);
      assert.equal(styles.get(box.id).radius, 22);
      assert.equal(styles.get(magnifier.id).tint, 0xffcfbfc2);
      assert.equal(styles.get(stroke.id).opacity, 0);
      assert.equal(styles.get(stroke.id).worklet, null);
      assert.equal(styles.get(stroke.id).pointerEvents, "none");
      for (const n of [frame, scroll, terms, stroke, input]) {
        assert.equal(styles.get(n.id).focusBorderColor, 0);
        assert.equal(styles.get(n.id).borderWidth, 0);
        assert.equal(styles.get(n.id).background, 0);
      }
    }
    if (chip) assert.equal(styles.get(chip.id).background, 0xff4d4145);
    onAppearance({ dark: false });
    assert.equal(styles.get(box.id).background, 0xfffff8f8);
    for (const n of [back, filters, result]) assert.equal(styles.has(n.id), false);
  });
}

test("360208 composer clears the named stack and all three underlays behind the rounded row", () => {
  const { root, add, notify, events, styles } = createChat();
  const outer = add(root, "view", null, { ...stock, pressable: true });
  const layers = [null, null, "guard-gradient"].map(name => add(outer, "view", name));
  const plate = add(outer, "stack", "composer-floating");
  const bar = add(plate, "view", null, { horizontal: true });
  const actions = add(bar, "view", null, { horizontal: true });
  const plus = add(add(actions, "view"), "stack", "composer.attachments", { pressable: true });
  add(plus, "image");
  const input = add(add(add(actions, "stack"), "view"), "input", "composer");
  const right = add(actions, "view", null, { horizontal: true });
  for (const name of ["composer.gift", "composer.expressions"]) add(add(right, "view", name, {pressable:true}), "image");
  const record = add(add(bar, "stack"), "view", null, { horizontal: true });
  add(add(record, "view", "Record Voice Message"), "image");
  notify(input);
  for (const layer of [plate, ...layers]) {
    assert.equal(styles.get(layer.id).background, 0);
    assert.equal(styles.get(layer.id).bg, 0);
    assert.equal(styles.get(layer.id).backdropBlur, 0);
  }
  assert.equal(styles.get(outer.id).background !== stock.fill, true);
  assert.equal(styles.get(outer.id).pointerEvents, undefined);
  assert.equal(styles.get(bar.id).radius, 20);
  assert.equal(styles.get(bar.id).bgRadius, 20);
  events.get("focus")({node: input.id, accessibilityId:"composer"});
  assert.equal(styles.get(plate.id).background, 0);
  assert.equal(styles.get(bar.id).clip, true);
});

test("attachment sheet follows the native handle and media rail without touching photographs", () => {
  const { root, add, notify, styles, events, tags, onAppearance, onSelected, originals } = createChat();
  const opener = add(root, "view", "composer.attachments");
  events.get("press")({ node: opener.id, accessibilityId: opener.accessibilityId });
  const keyboard = add(root, "stack");
  const host = add(keyboard, "stack", null, stock);
  const face = add(host, "view", null, { ...stock, topLeft: 26, topRight: 26 });
  add(face, "stack");
  const handle = add(face, "view", null, { horizontal: true, pressable: true });
  const grip = add(handle, "view", null, { ...stock, height: 4 });
  const inner = add(add(add(face, "view"), "view"), "view");
  const grid = add(inner, "list", "media-grid");
  const camera = add(grid, "view", "media-camera", {pressable:true});
  const icon = add(camera, "image");
  const photos = [];
  for (let i = 0; i < 11; i++) photos.push(add(add(grid, "view"), "image"));
  const bar = add(add(keyboard, "stack", "mk-bar-wrap"), "view", null, { horizontal:true });
  const buttons = ["mk-photos","mk-poll","mk-thread","mk-apps","mk-files"].map((name, i) => {
    const n = add(bar, "view", name, { pressable:true, selected: i === 0 });
    add(n, "image");
    add(n, "text");
    return n;
  });
  notify(grid);
  notify(camera);
  assert.equal(styles.get(face.id).radiusTopLeft, 26);
  assert.equal(styles.get(face.id).background, 0xff291e21);
  assert.equal(styles.get(grip.id).background, 0xffa38c93);
  assert.equal(styles.get(grid.id).background, 0);
  assert.equal(styles.get(icon.id).tint, 0xffefb3c5);
  assert.equal(styles.get(bar.id).background, 0xff35292c);
  assert.equal(styles.get(buttons[0].id).background, 0xff4d4145);
  originals.get(buttons[0].id).selected = false;
  originals.get(buttons[1].id).selected = true;
  onSelected(buttons[1]);
  assert.equal(styles.get(buttons[1].id).background, 0xff4d4145);
  assert.equal(styles.get(buttons[0].id).background, 0);
  onAppearance({ dark:false });
  assert.equal(styles.get(face.id).background, 0xfffff6f7);
  assert.equal(styles.get(bar.id).background, 0xfffff8f8);
  assert.equal(tags.has(face.id), false);
  for (const n of photos) assert.equal(styles.has(n.id), false);
});

test("360208 drawer clears only the nested 56dp backing behind the 60dp account row", () => {
  const { root, add, notify, styles, onAppearance } = createChat();
  const dock = add(root, "stack", "panels-dock-slot");
  const frame = add(dock, "stack", null, {height:60});
  const backing = add(frame, "stack", null, {height:56});
  const shade = add(backing, "stack", "you-bar-card", stock);
  const row = add(frame, "view", null, {horizontal:true});
  const left = add(row, "stack");
  const info = add(left, "stack", "you_bar_profile_button", {pressable:true,height:32});
  const name = add(add(add(add(info, "stack", null, {height:56}), "view", null, {horizontal:true}), "view"), "view", null, {horizontal:true});
  const label = add(name, "text");
  const avatar = add(add(left, "stack", null, {height:60}), "stack", null, {pressable:true,height:60});
  const mat = add(avatar, "stack", null, {...stock, height:60});
  const image = add(avatar, "image", null, {height:60});
  const status = add(add(avatar,"view",null,{height:20,horizontal:true}),"image",null,{height:14});
  const ring = add(add(avatar,"stack",null,{height:62}),"view",null,{height:62});
  const slot = add(row, "view", null, {horizontal:true,height:56});
  const bell = add(slot, "view", "notifications", {pressable:true,horizontal:true});
  const icon = add(add(add(bell,"stack"),"view"),"image");
  const badge = add(add(bell, "view"),"view",null,{fill:0xffd51d34,height:16,horizontal:true});
  const count = add(badge,"text");
  notify(dock);
  for (const layer of [backing, shade]) {
    assert.equal(styles.get(layer.id).opacity, 0);
    assert.equal(styles.get(layer.id).background, 0);
    assert.equal(styles.get(layer.id).bg, 0);
  }
  assert.equal(styles.get(row.id).radius, 30);
  onAppearance({dark:false});
  assert.equal(styles.get(row.id).background, 0xfffff8f8);
  assert.equal(styles.get(bell.id).radius, 22);
  for (const n of [label, info, mat, image, status, ring, icon, badge, count]) assert.equal(styles.has(n.id), false);
});

function tabFixture(add, column) {
  const wrapper = add(add(add(column,"view"),"view"),"stack");
  const strip = add(wrapper,"view");
  const bar = add(strip, "hscroll");
  const row = add(bar,"view",null,{horizontal:true});
  const buttons = Array.from({length:6}, () => add(row,"view",null,{horizontal:true,pressable:true}));
  const labels = buttons.map(n=>add(n,"text"));
  const indicator = add(row,"stack",null,{height:2,fill:0xff5865f2,brandFill:true});
  const fade = add(strip,"stack",null,{gradient:true});
  return {bar,buttons,labels,indicator,fade};
}

for (const channel of [false,true]) {
  test("a scrollable pill strip hides its fade and underline without affecting photos, details="+channel, () => {
    const { root, add, notify, styles, events, onAppearance } = createChat();
    const page = add(root, "view", channel ? "channel.details" : "search-root", stock);
    let frame=page;
    if (channel) for (const kind of ["view","navigator","view","stack","view","view"]) frame=add(frame,kind);
    const column = add(frame,"view");
    const header = add(column,"view",null,{horizontal:true});
    if (!channel) add(header, "input", "search.input");
    const {bar,buttons,labels,indicator,fade} = tabFixture(add,column);
    const pages = add(column, "hscroll",channel ? "channel-details-pages" : "search-pages");
    const gallery = add(add(pages,"view"),"view");
    const photos = add(gallery,"hscroll");
    const image = add(photos,"image");
    const photoFade = add(gallery,"stack",null,{gradient:true});
    notify(page);
    assert.equal(styles.get(fade.id).opacity, 0);
    assert.equal(styles.get(fade.id).gradient, null);
    assert.equal(styles.get(bar.id).scrollFade.length, 0);
    assert.equal(styles.get(indicator.id).opacity, 0);
    assert.equal(styles.get(indicator.id).worklet, null);
    assert.equal(styles.get(labels[0].id).color, 0xff4b2733);
    assert.equal(styles.get(labels[0].id).worklet, null);
    events.get("press")({node:buttons[1].id});
    assert.equal(styles.get(labels[1].id).color, 0xff4b2733);
    events.get("pageSelect")({node:pages.id,payload:{index:3}});
    assert.equal(styles.get(labels[3].id).color, 0xff4b2733);
    styles.delete(fade.id);
    events.get("scrollSettle")({node:bar.id});
    assert.equal(styles.get(fade.id).opacity, 0);
    onAppearance({dark:false});
    assert.equal(styles.get(labels[3].id).color, 0xffffffff);
    for (const n of [image,photoFade]) assert.equal(styles.has(n.id),false);
  });
}

test("focused server search masks the native outline without hiding the input or chip", () => {
  const { root, add, notify, styles, events, onAppearance } = createChat();
  const screen = add(root,"stack","search-root");
  const header = add(screen,"view",null,{horizontal:true});
  add(header,"view",null,{pressable:true});
  const field = add(header,"view");
  const row = add(add(field,"view"),"view");
  const content = add(row,"view",null,{horizontal:true});
  add(content,"image");
  const terms = add(content,"view",null,{horizontal:true});
  const chip = add(terms,"view","search-chip",{pressable:true});
  const input = add(terms,"input","search.input");
  const outline = add(row,"stack");
  add(header,"view","search.filters",{pressable:true});
  notify(input);
  events.get("focus")({node:input.id,accessibilityId:"search.input"});
  assert.equal(styles.get(outline.id).opacity,0);
  assert.equal(styles.get(input.id).selectionColor,0xffefb3c5);
  assert.equal(styles.get(input.id).opacity,undefined);
  assert.equal(styles.get(chip.id).opacity,undefined);
  onAppearance({dark:false});
  assert.equal(styles.get(outline.id).opacity,0);
  assert.equal(styles.get(input.id).selectionColor,0xff814d5f);
});

for (const named of [true, false]) {
  test("personal profile handles its own pager, edit control, shortcuts and personal artwork, named="+named, () => {
    const { root, add, notify, styles, events, onAppearance } = createChat();
    const elsewhere = add(root, "view", "profile-sheet", stock);
    const frame = add(root, "stack", named ? "you-frame-root" : null, stock);
    const scroll = add(frame, "scroll", named ? "you-scroll" : null, stock);
    const column = add(scroll, "view", null, stock);
    const header = add(column, "view");
    const banner = add(header, "stack", "you-banner-color", {fill:0xffc48080,height:120});
    const avatar = add(header, "image", "you-avatar-large");
    const displayName = add(header, "text", "you-display-name");
    const edit = add(header,"view",null,{pressable:true, horizontal:true, ...stock, brandFill:true,fill:0xff5865f2});
    const pencil = add(edit,"image");
    const caption = add(edit,"text");
    const {bar,labels,buttons,indicator,fade} = tabFixture(add,column);
    const pages = add(add(column,"view"), "hscroll","you-tab-pages");
    const page = add(add(pages,"view",null,{horizontal:true}),"view");
    const card = add(page,"view",null,{...stock,topLeft:16});
    const friend = add(card,"image");
    const nav = add(frame, "view", named ? "you-nav" : null, { ...stock, horizontal:true });
    const icons = Array.from({length:4}, (_,i) => {
      const n = add(nav,"view",i===3?"you_tab_settings_button":null,{pressable:true});
      const icon = add(n,"image");
      add(n,"text");
      return icon;
    });
    const alert = add(icons[0], "view", null, {height:6,fill:0xffeb3030});
    notify(pages);
    assert.equal(styles.get(edit.id).background, 0xffefb3c5);
    assert.equal(styles.get(caption.id).color, 0xff4b2733);
    assert.equal(styles.get(pencil.id).tint, 0xff4b2733);
    assert.equal(styles.get(scroll.id).background, 0xff22171a);
    assert.equal(styles.get(card.id).background, 0xff35292c);
    assert.equal(styles.get(nav.id).background, 0xff35292c);
    assert.equal(styles.get(icons[2].id).tint, 0xfff1dfe3);
    assert.equal(styles.get(fade.id).opacity,0);
    assert.equal(styles.get(indicator.id).opacity,0);
    assert.equal(styles.get(buttons[0].id).background,0xffefb3c5);
    events.get("press")({node:buttons[1].id});
    assert.equal(styles.get(labels[1].id).color,0xff4b2733);
    events.get("pageSettle")({node:pages.id,payload:{index:2}});
    assert.equal(styles.get(buttons[2].id).background,0xffefb3c5);
    assert.equal(styles.get(buttons[1].id).background,0);
    onAppearance({dark:false});
    assert.equal(styles.get(buttons[2].id).background,0xff814d5f);
    assert.equal(styles.get(nav.id).background,0xfffff8f8);
    assert.equal(styles.get(edit.id).background,0xff814d5f);
    for (const n of [elsewhere,banner,avatar,displayName,friend,alert]) assert.equal(styles.has(n.id),false);
  });
}

test("personal profile keeps a custom palette and clears a separate edit backing", () => {
  const { root, add, notify, styles, events, mounts } = createChat();
  const frame = add(root,"stack","you-frame-root",{gradient:true,gradientColors:[0xff1b3024,0xffbcfcd0]});
  const scroll = add(frame,"scroll","you-scroll");
  const column = add(scroll,"view");
  const header = add(add(column,"view"),"view");
  const identity = add(header,"view","you.status_large_circle",stock);
  const wrapper = add(header,"stack");
  const backdrop = add(wrapper,"stack",null,{brandFill:true,fill:0xff5865f2});
  const edit = add(wrapper,"stack",null,{pressable:true});
  const pencil = add(edit,"image");
  const caption = add(edit,"text");
  const {labels,buttons} = tabFixture(add,column);
  const pages = add(column, "hscroll", "you-tab-pages");
  const body = add(pages,"view",null,stock);
  const gallery = add(body,"hscroll");
  add(gallery,"image");
  notify(pages);
  assert.equal(styles.get(edit.id).background,0xffbcfcd0);
  assert.equal([...mounts].find(m => m.parent === edit.id).child.props.background, 0xffbcfcd0);
  assert.equal(styles.get(caption.id).color,0xff000000);
  assert.equal(styles.get(pencil.id).tint,0xff000000);
  assert.equal(styles.get(backdrop.id).background,0);
  assert.equal(styles.get(buttons[0].id).background,0xffbcfcd0);
  events.get("pageSelect")({node:pages.id,payload:1});
  events.get("pageSettle")({node:gallery.id,payload:2});
  assert.equal(styles.get(buttons[1].id).background,0xffbcfcd0);
  assert.equal(styles.get(labels[1].id).color,0xff000000);
  for (const n of [frame,identity,body,gallery]) assert.equal(styles.has(n.id),false);
});

function outlinedField(add, parent, name) {
  const frame = add(parent, "view", null, stock);
  const row = add(frame, "view", null, {horizontal:true});
  add(add(row, "view", null, {horizontal:true}), "image", null, {height:16});
  const input = add(add(row, "view"), "input", name);
  const clear = add(row, "stack", null, {pressable:true});
  const ring = add(frame, "stack");
  return {frame, input, clear, ring};
}

test("the deep expression rail and focused search keep one rounded surface through redraws", () => {
  const {root, add, notify, styles, events, redraw, onAppearance, held, unload} = createChat();
  const sheet = add(root, "view", "xp-sheet", stock);
  const frame = add(sheet, "view");
  const grip = add(frame, "view", null, {horizontal:true, pressable:true, height:20});
  add(grip, "view", null, {height:4});
  add(frame, "stack", "xp-content");
  const body = add(frame, "view");
  const rail = add(body, "view");
  const scroller = add(add(rail, "view"), "hscroll");
  const lane = add(add(scroller, "stack"), "view", null, {horizontal:true});
  const row = add(lane, "view", null, {horizontal:true});
  const thumb = add(row, "stack");
  const cells = add(thumb, "view", null, {horizontal:true});
  const tabs = [0,1,2].map(i => {
    add(cells, "view", null, stock);
    return add(row, "view", "xp-tabs-control:segment:"+i, {horizontal:true, pressable:true});
  });
  const labels = tabs.map(t => add(add(t, "view"), "text"));
  const box = add(body, "view", null, {horizontal:true, margin:[6,0,6,2]});
  const wrapper = add(add(box, "view"), "view", null, {horizontal:true});
  const {input, clear, ring} = outlinedField(add, add(wrapper, "view", null, {horizontal:true}), "expression.search");
  add(add(body, "stack"), "view", "xp.grid");
  add(body, "view", null, stock);
  notify(sheet);
  events.get("press")({node:tabs[1].id});
  for (const dark of [true, false, true]) {
    onAppearance({dark});
    events.get("focus")({node:input.id, accessibilityId:input.accessibilityId});
    redraw(box, {margin:[6,0,6,2]});
    assert.equal(styles.get(box.id).margin.join(), "6,8,6,2");
    redraw(thumb, {opacity:1});
    redraw(ring, {opacity:1, worklet:1});
    redraw(tabs[1], {radius:6, background:0xff5865f2});
    assert.equal(styles.get(thumb.id).opacity, 0);
    assert.equal(styles.get(ring.id).opacity, 0);
    assert.equal(styles.get(ring.id).worklet, null);
    assert.equal(styles.get(clear.id).pointerEvents, undefined);
    assert.equal(styles.get(tabs[1].id).radius, 22);
    assert.equal(styles.get(tabs[1].id).background, dark ? 0xffefb3c5 : 0xff814d5f);
    assert.equal(styles.get(labels[1].id).color, dark ? 0xff4b2733 : 0xffffffff);
    assert.equal(styles.get(box.id).background, styles.get(rail.id).background);
    assert.equal(styles.get(box.id).radius, 22);
    assert.equal(styles.get(input.id).background, 0);
  }
  unload();
  assert.equal(held.size, 0);
});

test("settings search suppresses the focus layer, preserving the clear target and divider", () => {
  const {root, add, notify, events, styles, redraw, onAppearance} = createChat();
  const host = add(add(root, "view"), "stack");
  const {frame, input, clear, ring} = outlinedField(add, add(host, "view", null, {horizontal:true}), "user_settings_search_input");
  const divider = add(host, "stack", null, {height:1});
  add(divider, "text");
  notify(input);
  for (const dark of [false,true]) {
    onAppearance({dark});
    events.get("focus")({node:input.id, accessibilityId:input.accessibilityId});
    redraw(ring, {opacity:1, focusBorderColor:0xff5865f2});
    redraw(frame, {borderWidth:1, radius:8});
    assert.equal(styles.get(frame.id).radius, 22);
    assert.equal(styles.get(frame.id).margin, undefined);
    assert.equal(styles.get(frame.id).borderWidth, 0);
    assert.equal(styles.get(ring.id).opacity, 0);
    assert.equal(styles.get(ring.id).focusBorderColor, 0);
    assert.equal(styles.get(input.id).selectionColor, dark ? 0xffefb3c5 : 0xff814d5f);
    assert.equal(styles.get(clear.id).opacity, undefined);
    assert.equal(styles.has(divider.id), false);
  }
});

test("channel form matches the canvas above the scroll view without changing the save state", () => {
  const {root, add, notify, styles, onAppearance} = createChat();
  const screen = add(root, "stack", "channel-settings", stock);
  const scroll = add(add(screen, "view"), "scroll");
  const name = add(add(scroll, "view"), "input", "channel.settings.name");
  const header = add(screen, "view", null, stock);
  const row = add(header, "view", null, {horizontal:true, opaque:true, fill:0xffffffff});
  const back = add(row, "view", "nav.back", {pressable:true});
  add(back, "image");
  const title = add(row, "text");
  const save = add(row, "text", null, {pressable:true});
  const other = add(root, "view", "nav.back");
  notify(name);
  assert.equal(styles.get(header.id).background, 0xff22171a);
  onAppearance({dark:false});
  assert.equal(styles.get(header.id).background, 0xfffae9ed);
  assert.equal(styles.get(row.id).background, 0);
  for (const n of [other, name, back, title, save]) assert.equal(styles.has(n.id), false);
});

test("the personal shortcut fade is independent of the banner, edit button and centred profile tabs", () => {
  const {root, add, notify, styles, onAppearance, redraw, events, mounts, unload} = createChat();
  const frame = add(root, "stack", "you-frame-root", stock);
  const scroll = add(frame, "scroll", "you-scroll", stock);
  const column = add(add(scroll, "stack"), "view");
  const banner = add(column, "stack", null, stock);
  for (let i=0; i<5; i++) add(banner, "stack", null, stock);
  const body = add(column, "view");
  add(body, "view");
  const edit = add(add(body, "stack"), "view", null, {horizontal:true, pressable:true, opaque:true});
  const label = add(edit, "view", null, {horizontal:true});
  const pencil = add(label, "image");
  const caption = add(label, "text");
  const bar = add(add(add(add(body,"view"),"stack"),"view"),"hscroll");
  const rail = add(bar, "view", null, {horizontal:true});
  const tabs = [0,1,2].map(() => add(rail, "view", null, {horizontal:true, pressable:true}));
  const labels = tabs.map(n => add(n, "text"));
  const indicator = add(rail, "stack", null, {height:2, ...stock});
  const pager = add(add(body, "view"), "hscroll", "you-tab-pages");
  const card = add(add(add(pager, "view"), "view"), "view", null, {...stock, topLeft:12});
  add(card, "text");
  const nav = add(frame, "view", "you-nav", {horizontal:true, gradient:true, gradientColors:[0xff111111,0xffeeeeee]});
  const holder = add(nav, "view", "you-bar", {horizontal:true, pressable:true, ...stock});
  add(holder, "view");
  const actions = add(add(holder, "view"), "view", null, {horizontal:true});
  const dots = [0,1,2,3].map(() => {
    const action = add(actions, "view", null, {pressable:true});
    const badge = add(action, "stack");
    add(add(badge, "view"), "image");
    add(action, "text");
    return add(badge, "stack", null, {height:8, fill:0xffff0000});
  });
  add(holder, "view");
  add(frame, "view");
  notify(scroll);
  const faces = () => [...mounts].filter(m => m.parent === edit.id);
  assert.equal(faces()[0].child.props.background, 0xffefb3c5);
  events.get("pageSettle")({node:pager.id,payload:{index:2}});
  onAppearance({dark:false});
  notify(scroll);
  redraw(edit, {background:0xff5865f2, blur:{fallback:0xff5865f2}, worklet:1});
  assert.equal(styles.get(edit.id).worklet, null);
  assert.equal(faces().length, 1);
  const face = faces()[0];
  assert.equal(face.before, "start");
  assert.equal(face.child.props.absolute, true);
  assert.equal(face.child.props.width, "fill");
  assert.equal(face.child.props.height, "fill");
  assert.equal(face.child.props.radius, 22);
  assert.equal(face.child.props.background, 0xff814d5f);
  assert.equal(face.child.props.pointerEvents, "none");
  assert.equal(face.child.props.accessibilityHidden, true);
  redraw(caption, {color:0xff000000});
  assert.equal(styles.get(edit.id).background, 0xff814d5f);
  assert.equal(styles.get(edit.id).blur.fallback, 0xff814d5f);
  assert.equal(styles.get(caption.id).color, 0xffffffff);
  assert.equal(styles.get(pencil.id).tint, 0xffffffff);
  assert.equal(styles.get(scroll.id).background, 0xfffae9ed);
  assert.equal(styles.get(card.id).background, 0xfffff8f8);
  assert.equal(styles.get(holder.id).background, 0xfffff8f8);
  assert.equal(styles.get(tabs[2].id).background, 0xff814d5f);
  assert.equal(styles.get(tabs[2].id).align, "center");
  assert.equal(styles.get(labels[2].id).gravity, "center");
  assert.equal(styles.get(indicator.id).opacity, 0);
  for (const n of [banner, ...dots]) assert.equal(styles.has(n.id), false);
  unload();
  assert.equal(faces().length, 0);
});

test("other named tab bars use the same pill on press and pager changes", () => {
  const {root, add, notify, events, styles, redraw} = createChat();
  for (const name of ["members-tabs", "profile-edit-tab-bar", "profile-refresh-tab-bar", "nitro-home-tabs-bar"]) {
    const screen = add(root, "view");
    const bar = add(screen, "hscroll", name);
    const row = add(bar, "view", null, {horizontal:true});
    const tabs = [0,1,2].map(() => add(row, "view", null, {horizontal:true, pressable:true}));
    const labels = tabs.map(t => add(t, "text"));
    const line = add(row, "stack", null, {...stock, height:2});
    const pages = add(screen, "hscroll", name.startsWith("profile-") ? name.replace("-tab-bar", "-pages") : null);
    notify(bar);
    events.get("press")({node:tabs[1].id});
    assert.equal(styles.get(tabs[1].id).background, 0xffefb3c5);
    assert.equal(styles.get(tabs[0].id).background, 0);
    events.get("pageSelect")({node:pages.id, payload:{index:2}});
    redraw(line, {opacity:1});
    assert.equal(styles.get(line.id).opacity, 0);
    assert.equal(styles.get(tabs[2].id).radius, 22);
    assert.equal(styles.get(tabs[2].id).background, 0xffefb3c5);
    assert.equal(styles.get(labels[2].id).color, 0xff4b2733);
  }
});

test("opening another profile does not replace the personal edit button face", () => {
  const {root, add, notify, styles, mounts, onAppearance, unload} = createChat();
  const own = add(root, "stack", "you-frame-root");
  const edit = add(own, "view", null, {pressable:true, brandFill:true});
  add(edit, "image");
  add(edit, "text");
  notify(own);

  const sheet = add(root, "view", "profile-sheet");
  const actions = add(sheet, "view", null, {horizontal:true});
  const primary = add(actions, "view", null, {pressable:true, brandFill:true});
  add(primary, "text");
  for (let i=0; i<2; i++) add(add(actions, "view", null, {pressable:true}), "image");
  const column = add(sheet, "view");
  const strip = add(add(add(column, "view"), "stack"), "view");
  const row = add(add(strip, "hscroll"), "view", null, {horizontal:true});
  for (let i=0; i<2; i++) add(add(row, "view", null, {pressable:true}), "text");
  add(row, "stack", null, {height:2});
  const pages = add(add(column, "view"), "hscroll", "profile-tab-pages");
  notify(pages);
  onAppearance({dark:false});
  for (const button of [edit, primary]) {
    const faces = [...mounts].filter(m => m.parent === button.id);
    assert.equal(faces.length, 1);
    assert.equal(faces[0].child.props.background, 0xff814d5f);
    assert.equal(styles.get(button.id).background, 0xff814d5f);
  }
  unload();
  assert.equal(mounts.size, 0);
});

test("picker keeps larger native gaps and credits existing tab margins", () => {
  const {root, add, notify, styles, originals} = createChat();
  const sheet = add(root, "view", "xp-sheet", stock);
  const frame = add(sheet, "view");
  const grip = add(frame, "view", null, {horizontal:true, pressable:true, height:20});
  add(grip, "view", null, {height:4});
  add(frame, "stack", "xp-content");
  const body = add(frame, "view");
  const rail = add(body, "view", null, {margin:[0,0,0,3]});
  const tabs = add(rail, "view");
  for (let i=0; i<3; i++) add(add(tabs, "view", null, {pressable:true}), "text");
  const box = add(body, "view", null, {horizontal:true, margin:[4,1,4,5]});
  outlinedField(add, box, "expression.search");
  add(body, "stack");
  add(body, "view");
  notify(sheet);
  assert.equal(styles.get(box.id).margin.join(), "4,5,4,5");
  originals.get(box.id).margin = [4,10,4,5];
  notify(sheet);
  assert.equal(styles.get(box.id).margin.join(), "4,10,4,5");
});

function messageFixture(options) {
  const chat = createChat(options);
  const {add, box, notify, nodes, styles} = chat;
  const line = nodes.get(box.parent);
  const row = nodes.get(line.parent);
  row.accessibilityId = "message-row";
  const plate = add(row, "stack", "gutter");
  row.children.reverse();
  const content = add(box, "view", "message.content:1");
  add(content, "text");
  const otherRow = add(nodes.get(row.list), "view", "message-row");
  otherRow.list = row.list;
  const otherLine = add(otherRow, "view", null, {horizontal:true});
  add(otherLine, "view");
  const otherBox = add(otherLine, "view");
  const other = add(otherBox, "view", "message.content:2");
  add(other, "text");
  notify(other);
  notify(content);
  return {...chat, row, plate, content, otherBox, normal:styles.get(box.id).background};
}

function addSwipe({add,row}) {
  add(add(row, "stack"), "stack");
  const field = add(row, "swipeFill");
  const icons = add(add(row, "stack"), "stack");
  const circles = add(add(icons, "stack"), "stack");
  const resource = (parent, name) => {
    const n = add(parent, "image");
    n.uri = "res://" + name;
    return n;
  };
  const disk = resource(circles, "ic_circle_fill");
  const second = resource(circles, "ic_circle_fill");
  const arrow = resource(icons, "ic_swipe_reply");
  const pencil = resource(icons, "ic_mana_pencil");
  return {field,disk,second,arrow,pencil};
}

function openContext({add, root, notify}, mode) {
  const dock = add(root, "view");
  const lane = add(dock, "view", null, {horizontal:true});
  add(add(lane, "view"), "text");
  const trailing = add(lane, "view", null, {horizontal:true});
  if (mode === "reply") {
    add(trailing, "view", "composer.reply_mention", {pressable:true});
    add(trailing, "view");
  }
  const cancel = add(trailing, "view", "composer.context.cancel", {pressable:true});
  add(cancel, "image");
  const bar = add(dock, "view", null, {horizontal:true});
  add(add(bar, "stack", "composer.attachments", {pressable:true}), "image");
  const input = add(bar, "input", "composer");
  notify(cancel);
  notify(input);
  return cancel;
}

test("a delayed swipe tints the two circle images and both glyphs before release", () => {
  const chat = messageFixture();
  const {row, add, box, events, styles, pending, redraw, onAppearance, unload, held} = chat;
  const media = add(add(box, "stack"), "image");
  media.uri = "res://ic_circle_fill";
  events.get("rowPressDown")({node:row.list, messageId:"1"});
  const {field,disk,second,arrow,pencil} = addSwipe(chat);
  pending.shift()();
  assert.equal(styles.get(field.id).color, 0xffefb3c5);
  redraw(disk, {tint:0xff5865f2});
  for (const n of [disk, second]) assert.equal(styles.get(n.id).tint, 0xff4b2733);
  for (const n of [arrow, pencil]) {
    assert.equal(styles.get(n.id).tint, 0xffefb3c5);
    assert.equal(styles.get(n.id).worklet, undefined);
  }
  assert.equal(styles.has(media.id), false);
  assert.equal(styles.get(box.id).background, chat.normal);
  onAppearance({dark:false});
  assert.equal(styles.get(disk.id).tint, 0xffffffff);
  assert.equal(styles.get(arrow.id).tint, 0xff814d5f);
  assert.equal(styles.has(media.id), false);
  unload();
  assert.equal(held.size, 0);
});

for (const mode of ["edit", "reply", "swipe", "press"]) {
  test(mode + " keeps the highlight inside the target bubble and releases it on cancel", () => {
    const chat = messageFixture();
    const {events, row, plate, box, styles, redraw, otherBox, originals, held, notify, content, onAppearance} = chat;
    if (mode === "press" || mode === "swipe") {
      events.get(mode === "press" ? "rowPressDown" : "rowSwipe")({node:row.list, messageId:"1"});
    } else {
      events.get("rowLongPress")({node:row.list, messageId:"1"});
      events.get("press")({node:0, accessibilityId:"message.actions." + mode});
    }
    originals.get(plate.id).background = 0xff342945;
    const cancel = openContext(chat, mode === "edit" ? "edit" : "reply");
    redraw(row, {bg:0x405865f2});
    redraw(plate, {background:0xff342945});
    assert.equal(styles.get(plate.id).background, 0);
    assert.equal(styles.get(row.id).bg, 0);
    assert.equal(styles.get(box.id).background, 0xff49373e);
    assert.equal(styles.get(otherBox.id).background, chat.normal);
    notify(content);
    assert.equal(styles.get(box.id).background, 0xff49373e);
    onAppearance({dark:false});
    assert.equal(styles.get(box.id).background, 0xffefdee3);
    events.get("press")({node:cancel.id, accessibilityId:cancel.accessibilityId});
    assert.equal(styles.get(box.id).background, styles.get(otherBox.id).background);
    assert.equal(held.has(plate.id), false);
    assert.equal(held.has(row.id), false);
    assert.equal(styles.get(plate.id).background, 0);
  });
}

test("a cancelled swipe never selects a row or recolours a recycled image", () => {
  const chat = messageFixture();
  const {row, box, pending, content, styles, events} = chat;
  events.get("rowPressDown")({node:row.list,messageId:"1"});
  const {disk} = addSwipe(chat);
  content.accessibilityId = "message.content:3";
  pending.shift()();
  assert.equal(styles.has(disk.id), false);
  assert.equal(styles.get(box.id).background, chat.normal);
});

test("submitting an edit restores the original mention bubble and not the row stripe", () => {
  const chat = messageFixture();
  const {row, plate, box, originals, events, notify, content, styles, held} = chat;
  originals.get(plate.id).background = 0x30ffaa33;
  notify(content);
  const mentioned = styles.get(box.id).background;
  assert.equal(mentioned === chat.normal, false);
  events.get("press")({node:0, messageId:"1", accessibilityId:"message.actions.edit"});
  openContext(chat, "edit");
  assert.equal(styles.get(box.id).background, 0xff49373e);
  events.get("submit")({accessibilityId:"composer"});
  assert.equal(styles.get(box.id).background, mentioned);
  assert.equal(styles.get(plate.id).background, 0);
  assert.equal(held.has(plate.id), false);
  assert.equal(held.has(row.id), false);
});

test("recycling a selected row releases both backing layers", () => {
  const chat = messageFixture();
  const {row, plate, box, author, content, events, styles, held, notify} = chat;
  events.get("rowSwipe")({node:row.list, messageId:"1"});
  openContext(chat, "reply");
  assert.equal(styles.get(box.id).background, 0xff49373e);
  content.accessibilityId = "message.content:3";
  author.accessibilityId = "message.author:3";
  notify(content);
  assert.equal(held.has(row.id), false);
  assert.equal(held.has(plate.id), false);
  assert.equal(styles.get(box.id).background, chat.normal);
});

test("a composer without a list event picks up a delayed swipe and clears the trailing wash", () => {
  const chat = messageFixture({androidReplyPaint:true});
  const {box, row, styles, pending, events, mounts, held, nodes, redraw, otherBox} = chat;
  const cancel = openContext(chat, "reply");
  assert.equal(styles.get(box.id).background, chat.normal);
  const {disk, arrow, field} = addSwipe(chat);
  const cover = nodes.get(row.children[2]);
  const wash = nodes.get(cover.children[0]);
  pending.shift()();
  redraw(wash, {background:0x405865f2});
  assert.equal(styles.get(wash.id).background, 0);
  assert.equal(styles.get(box.id).background, 0xff49373e);
  assert.equal(styles.get(otherBox.id).background, chat.normal);
  const back = [...mounts].find(m => m.parent === row.id);
  assert.equal(back.before, box.parent);
  assert.equal(back.child.props.pointerEvents, "none");
  assert.equal(back.child.props.absolute, true);
  assert.equal(styles.get(field.id).color, 0xffefb3c5);
  assert.equal(held.has(disk.id), false);
  assert.equal(held.has(arrow.id), false);
  events.get("press")({node:cancel.id,accessibilityId:cancel.accessibilityId});
  assert.equal(mounts.has(back), false);
  assert.equal(held.has(wash.id), false);
  assert.equal(styles.get(box.id).background, chat.normal);
});

test("an edit can be identified by the original row paint alone", () => {
  const chat = messageFixture();
  const {box,row,originals,styles,notify,content,mounts,otherBox,onAppearance,unload} = chat;
  originals.get(row.id).background = originals.get(row.id).fill = 0xff342945;
  openContext(chat, "edit");
  notify(content);
  const faces = () => [...mounts].filter(m => m.parent === row.id);
  assert.equal(faces().length, 1);
  assert.equal(styles.get(row.id).background, 0);
  assert.equal(styles.get(box.id).background, 0xff49373e);
  assert.equal(styles.get(otherBox.id).background, chat.normal);
  const dark = faces()[0].child.props.background;
  onAppearance({dark:false});
  assert.equal(faces().length, 1);
  assert.equal(faces()[0].child.props.background !== dark, true);
  unload();
  assert.equal(faces().length, 0);
});

test("a long press menu remembers the unique action row after the gesture is removed", () => {
  const chat = messageFixture();
  const {row,add,root,events,box,styles,notify,otherBox} = chat;
  addSwipe(chat);
  const menu = add(root, "view", "message.actions.root");
  notify(menu);
  row.children.splice(2);
  events.get("press")({node:0,accessibilityId:"message.actions.edit"});
  openContext(chat, "edit");
  assert.equal(styles.get(box.id).background, 0xff49373e);
  assert.equal(styles.get(otherBox.id).background, chat.normal);
});

test("multiple candidate rows and a late callback after cancel never guess a target", () => {
  const chat = messageFixture();
  const {row,otherBox,nodes,pending,events,styles,mounts,box} = chat;
  const other = nodes.get(nodes.get(otherBox.parent).parent);
  addSwipe(chat);
  addSwipe({...chat,row:other});
  const cancel = openContext(chat, "reply");
  assert.equal(styles.get(box.id).background, chat.normal);
  assert.equal(styles.get(otherBox.id).background, chat.normal);
  events.get("press")({node:cancel.id,accessibilityId:cancel.accessibilityId});
  other.children.splice(1);
  pending.shift()();
  assert.equal(styles.get(box.id).background, chat.normal);
  assert.equal([...mounts].some(m => m.parent === row.id || m.parent === other.id), false);
});

test("Android themes the selected column through a late redraw without covering the swipe field", () => {
  const chat = messageFixture({androidReplyPaint:true, androidReplySurfaces:true});
  const {row,box,otherBox,events,styles,redraw,mounts,tags,held,unload} = chat;
  const {field} = addSwipe(chat);
  assert.equal(tags.get(box.id), "sunbird.m3e/message/normal/2/" + chat.normal.toString(16));
  events.get("rowSwipe")({node:row.list,messageId:"1"});
  const cancel = openContext(chat, "reply");
  assert.equal(tags.get(box.id), "sunbird.m3e/message/selected/2/" + chat.normal.toString(16));
  assert.equal(tags.get(otherBox.id), "sunbird.m3e/message/normal/2/" + chat.normal.toString(16));
  assert.equal([...mounts].some(m => m.parent === row.id), false);
  assert.equal(held.has(field.id), false);
  redraw(box, {background:0xff342945, bg:0x405865f2});
  assert.equal(styles.get(box.id).background, 0xff49373e);
  assert.equal(styles.get(box.id).bg, 0);
  events.get("press")({node:cancel.id,accessibilityId:cancel.accessibilityId});
  assert.equal(held.has(box.id), false);
  assert.equal(tags.get(box.id), "sunbird.m3e/message/normal/2/" + chat.normal.toString(16));
  assert.equal(styles.get(box.id).background, chat.normal);
  unload();
  assert.equal(tags.has(box.id), false);
});

test("a renamed list row with a violet column is found without any swipe event", () => {
  const chat = messageFixture({androidReplyPaint:true, androidReplySurfaces:true});
  const {row,box,otherBox,styles,originals,tags,events} = chat;
  row.accessibilityId = "other-host-row";
  originals.get(box.id).background = 0xff342945;
  openContext(chat, "edit");
  assert.equal(styles.get(box.id).background, 0xff49373e);
  assert.equal(tags.get(box.id), "sunbird.m3e/message/selected/2/" + chat.normal.toString(16));
  assert.equal(styles.get(otherBox.id).background, chat.normal);
  events.get("submit")({accessibilityId:"composer"});
  assert.equal(styles.get(box.id).background, chat.normal);
});

test("legacy Android keeps the original accent through a neutral swipe field redraw", () => {
  const chat = messageFixture();
  const {row,events,styles,pending,redraw} = chat;
  events.get("rowPressDown")({node:row.list, messageId:"1"});
  const {field} = addSwipe(chat);
  pending.shift()();
  redraw(field, {color:0xff19171d});
  assert.equal(styles.get(field.id).color,0xffefb3c5);
});
