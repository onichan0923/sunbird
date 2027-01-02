import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const theme = readFileSync(new URL("../src/theme.js", import.meta.url), "utf8");

export function createChat({ androidReplyPaint = false, androidReplySurfaces = false } = {}) {
  const nodes = new Map(), originals = new Map(), styles = new Map();
  const held = new Map(), mounts = new Set(), pending = [];
  function redraw(node, props) {
    const overrides = held.get(node.id);
    for (const key of Object.keys(props)) if (overrides && key in overrides) props[key] = overrides[key];
    ui.update(node.id, props);
  }
  const watches = [], events = new Map(), tags = new Map();
  let unload, onAppearance, onSelected;
  function add(parent, kind, accessibilityId = null, props = {}) {
    const id = nodes.size + 1;
    const node = { id, accessibilityId, parent: parent?.id ?? null, kind: null, children: [],
      sheet: null, list: parent?.list ?? null, on: props.pressable ? ["press"] : [] };
    nodes.set(id, node);
    originals.set(id, { kind, ...props });
    if (parent) parent.children.push(id);
    return node;
  }
  const matches = (node, match) => typeof match === "string" ? node.accessibilityId === match :
    node.accessibilityId != null && node.accessibilityId.startsWith(match.prefix);
  const root = add(null, "stack"), list = add(root, "list");
  const ui = {
    androidControlSurfaces: true, androidUploadInsets: true, androidReplyPaint, androidReplySurfaces,
    mount(parent, child, options) {
      const entry = {parent, child, before: options?.before};
      mounts.add(entry);
      tags.set(parent, child.props.nativeID);
      const remove = () => { mounts.delete(entry); tags.delete(parent); };
      remove.isMounted = () => mounts.has(entry);
      return remove;
    },
    root: () => root.id,
    node: id => nodes.get(id),
    surface: id => originals.get(id),
    find: match => [...nodes.values()].filter(n => matches(n, match)).map(n => n.id),
    findDown(id, match, depth = 8) {
      const node = nodes.get(id);
      if (matches(node, match)) return id;
      if (depth) for (const child of node.children) {
        const found = ui.findDown(child, match, depth - 1);
        if (found != null) return found;
      }
      return null;
    },
    update(id, props) { styles.set(id, { ...styles.get(id), ...structuredClone(props) }); },
    holdProps(id, props) {
      ui.update(id, props);
      held.set(id, props);
      return () => held.delete(id);
    },
    patchProps: () => () => {},
    onSelected(fn) { onSelected = fn; return () => {}; },
    onNode(match, fn) { watches.push([match, fn]); return () => {}; },
    onEvent(name, fn) { events.set(name, fn); return () => {}; },
  };
  runInNewContext(theme, { phoenix: { ui, sleep: () => ({ then(fn) { pending.push(fn); } }), appearance: { get: () => ({ dark: true }),
    onChange(fn) { onAppearance = fn; return () => {}; } }, settings: { define: () => ({}) },
    onUnload(fn) { unload = fn; } } });
  const row = add(list, "view");
  row.list = list.id;
  const line = add(row, "view", null, { horizontal: true });
  add(line, "image", "message.avatar:1", { height: 40 });
  const box = add(line, "view", null, { padding: [2, 0, 3, 0] });
  const header = add(box, "view", null, { horizontal: true });
  const author = add(header, "text", "message.author:1");
  function notify(n) {
    for (const [match, fn] of watches) if (matches(n, match)) fn(n);
  }
  return { root, held, redraw, mounts, pending, box, header, author, add, notify, events, styles, unload, nodes, tags, originals, onAppearance, onSelected };
}
