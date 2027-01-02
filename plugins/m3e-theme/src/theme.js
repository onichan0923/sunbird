(() => {
  const ui = phoenix.ui;
  if (!phoenix.appearance) {
    throw new Error("M3E 需要支援系統外觀的 Android 版 Sunbird，請用 M3E 修補器重新修補。");
  }
  if (typeof ui?.onNode !== "function" || typeof ui.onEvent !== "function" ||
      typeof ui.patchProps !== "function") {
    throw new Error("M3E 缺少 Hooks 權限，請更新 m3e-theme 插件或還原 APK 內建版。");
  }
  // Fixed approximation of the supplied Monet palette: rose A1/A2 and warm N1/N2.
  const palettes = {
    dark: {
      canvas: 0xff22171a, sheet: 0xff291e21, row: 0xff35292c, pressed: 0xff49373e,
      ink: 0xfff1dfe3, muted: 0xffcfbfc2, accent: 0xffefb3c5,
      onAccent: 0xff4b2733, track: 0xff4d4145, handle: 0xffa38c93, ripple: 0x28efb3c5,
    },
    light: {
      canvas: 0xfffae9ed, sheet: 0xfffff6f7, row: 0xfffff8f8, pressed: 0xffefdee3,
      ink: 0xff35292c, muted: 0xff68585d, accent: 0xff814d5f,
      onAccent: 0xffffffff, track: 0xffe8dbe0, handle: 0xff827378, ripple: 0x20814d5f,
    },
  };
  const clearFill = {
    background: 0, backgroundGradient: null, activeBackgroundGradient: null,
    borderWidth: 0, borderColor: 0, focusBorderColor: 0, bgBorderWidth: 0, elevation: 0,
  };
  const corners = { outer: 22, inner: 3, gap: 2 };
  const menuRoot = "message.actions.root";
  const menuMatch = { prefix: "message.actions." };
  const settingsMatch = { prefix: "settings.row." };
  const dividerName = /(?:^|[.:_-])(?:divider|separator)(?:$|[.:_-])/i;
  const searchId = "user_settings_search_input";
  const messageMatch = { prefix: "message.content:" };
  const sendNames = ["send", "composer.send", "Send", "Send Message", "send-slot", "send-voice-message"];
  const voiceNames = ["voice-slot", "record-voice-message", "Record Voice Message"];
  const toolNames = ["composer.expressions", "composer.attachments", "composer.gift", ...voiceNames, ...sendNames];
  const sidebarMatches = ["navigation.messages", "navigation.add_server", ...[
    "navigation.channel:", "navigation.category:", "navigation.server:", "dm.row:",
  ].map(prefix => ({ prefix }))];
  const headerNames = ["chat-header", "chat-sticky-header", "dm.header"];
  const channelPanel = "channel-list-panel";
  const guildHeads = ["guild.menu", "guild-header-row", "guild-title", "guild-search"];
  const contextCancel = "composer.context.cancel";
  const detailMatches = ["account-username","account-email","account-phone","account-mfa","account-age-group", "notif-in-app", "notif-behavior", "notif-other", "notif-system",
    "chat-swipe", "chat-media", "chat-camera", "chat-video-quality", "advanced-launch-pad", "contact-sync", "sensitive-content",
    "friend-request-settings", "build-status-launch-client"];
  const watchers = [];
  const recentGroups = new Map();
  const switchOwners = new Map();
  const switchSkins = new Map();
  const detailLists = new Map();
  let rules = [];
  let conversation;
  let palette, activeDark, selectedScheme;
  const appearance = phoenix.appearance;
  let system = appearance && appearance.get ? appearance.get() : null;

  function mix(first, second, fraction) {
    const channel = shift => Math.round(((first >>> shift) & 255) * (1 - fraction) + ((second >>> shift) & 255) * fraction);
    return (0xff000000 | channel(16) << 16 | channel(8) << 8 | channel(0)) >>> 0;
  }

  function colorsFor(dark) {
    const fallback = dark ? palettes.dark : palettes.light;
    const scales = system && system.monet;
    if (!scales) return fallback;
    const { accent1: a, neutral1: n, neutral2: v } = scales;
    const valid = (scale, tones) => scale && tones.every(tone => Number.isInteger(scale[tone]) && (scale[tone] >>> 24) === 255);
    if (!valid(a, [100, 200, 600, 800, 900]) || !valid(n, [0, 50, 100, 800, 900]) ||
        !valid(v, [100, 200, 400, 500, 700, 800])) return fallback;
    // Settings uses a tonal page with brighter preference surfaces. Use N1
    // for both elevations; N2 is the variant scale for outlines and labels.
    const canvas = dark ? mix(n[900], a[900], 0.16) : mix(n[50], a[100], 0.20);
    const row = dark ? mix(canvas, mix(n[800], a[800], 0.16), 0.72) : mix(n[0], canvas, 0.34);
    const accent = dark ? a[200] : a[600];
    return {
      canvas, row, sheet: mix(canvas, row, dark ? 0.42 : 0.80), pressed: mix(row, accent, 0.12),
      ink: dark ? mix(n[100], a[100], 0.14) : mix(n[800], a[800], 0.12), muted: dark ? v[200] : v[700],
      accent, onAccent: dark ? a[800] : n[0], track: dark ? mix(v[800], v[700], 0.6) : v[100],
      handle: dark ? v[400] : v[500], ripple: ((accent & 0xffffff) | (dark ? 0x28000000 : 0x20000000)) >>> 0,
    };
  }
  let lastList = null;
  let lastSettings = null;
  let lastSweep = 0;
  let draftInput = null;
  let hasDraft = false;
  let inferredSend = null;
  let pickedMessage = null, editingMessage = null, pendingDialog = 0;
  const menuTargets = new Map();
  let joinedBar = null, replyTarget = null;
  let activeCancel = null, pressedRow = null, swipeGeneration = 0;
  const replyPaints = new Map(), replyFaces = new Map();
  let contextGeneration = 0;
  let dialogWatch = null;
  const seenPanels = new Map();
  const layouts = new Map();
  let recordLayouts = false;
  let nativeScheme = null, lastNativeAt = 0;

  // AppState.setTheme uses the host method's field keys, a separate table
  // from ui.update's view property keys. The Android host applies background
  // to its content view and consumes these tokens for native controls/dialogs.
  const hostTheme = { dark: 583, lightBarIcons: 584, background: 587, surface: 588, surfaceHigh: 589,
    border: 591, pressed: 592, ripple: 593, raised: 594, raisedBorder: 595, brand: 596, brandText: 597,
    sliderTrack: 598, textMuted: 599, scrim: 600, navScrim: 601, textDefault: 602, baseLow: 603 };

  function applyNativePalette(force = false) {
    if (!palette || !phoenix.bridge || typeof phoenix.bridge.invoke !== "function") return;
    if (!force && nativeScheme === palette && Date.now() - lastNativeAt < 1200) return;
    const dark = activeDark;
    const colors = { dark, lightBarIcons: dark, background: palette.canvas, surface: palette.row, surfaceHigh: palette.sheet,
      border: palette.track, pressed: palette.pressed, ripple: palette.ripple, raised: palette.row, raisedBorder: palette.track,
      brand: palette.accent, brandText: palette.onAccent, sliderTrack: palette.track, textMuted: palette.muted,
      scrim: 0x99000000, navScrim: palette.canvas, textDefault: palette.ink, baseLow: palette.canvas };
    const fields = {};
    for (const key of Object.keys(colors)) fields[hostTheme[key]] = colors[key];
    if (phoenix.bridge.invoke(9, 84, fields)) {
      nativeScheme = palette;
      lastNativeAt = Date.now();
    }
  }

  function rememberLayout(name, root, depth = 5) {
    if (!recordLayouts || !root) return;
    let budget = 90;
    function shape(n, depth) {
      if (!n || budget-- <= 0) return "…";
      // Only fixed vocabulary is exported. Localized labels, account names,
      // message text and numeric identifiers never enter the report.
      const aid = n.accessibilityId || "";
      const known = [menuRoot, searchId, contextCancel, "composer", "guild.menu", "search.entry",
        ...headerNames, ...toolNames].includes(aid) ? aid : action(n) ? "action" : reaction(aid) ? "reaction" :
        aid.startsWith("message.content:") ? "message" : sidebarRow(n) ? "channel" : aid ? "named" : "";
      const surface = original(n);
      const flags = surface ? [(surface.opaque || surface.backplate) && "fill", surface.gradient && "gradient",
        surface.horizontal && "row", surface.pressable && "press",
        surface.height > 0 && surface.height <= 80 && Math.ceil(surface.height)].filter(Boolean).join("+") : "";
      const label = [n.kind || surface?.kind || "?", known, flags, n.children.length].filter(x => x !== "").join("/");
      return depth && n.children.length ? [label, ...children(n).slice(0, 12).map(c => shape(c, depth - 1))] : label;
    }
    layouts.set(name, shape(root, depth));
  }

  function parent(node) {
    return node && node.parent != null ? ui.node(node.parent) : null;
  }

  function children(node) {
    return node ? node.children.map(id => ui.node(id)).filter(Boolean) : [];
  }

  function contains(node, match, depth = 3) {
    if (!node) return false;
    if (match(node)) return true;
    return depth > 0 && node.children.length <= 10 && children(node).some(n => contains(n, match, depth - 1));
  }

  function pressable(node) {
    return node && Array.isArray(node.on) && node.on.includes("press");
  }

  function shellNode(node) {
    return node && node.id !== ui.root() && (!node.kind || node.kind === "view" || node.kind === "stack");
  }

  function original(node) {
    return node && typeof ui.surface === "function" ? ui.surface(node.id) : null;
  }

  function kindOf(n) { return n && (n.kind || original(n)?.kind); }
  function interactive(n) { return !!n && (pressable(n) || original(n)?.pressable); }

  function descendants(root, depth, limit) {
    const found = [], queue = root ? [[root, 0]] : [];
    for (let i = 0; i < queue.length && found.length < limit; i++) {
      const [node, level] = queue[i];
      found.push(node);
      if (level < depth) for (const n of children(node)) queue.push([n, level + 1]);
    }
    return found;
  }

  function forLive(match, visit) {
    for (const id of ui.find(match)) {
      const node = ui.node(id);
      if (node) visit(node);
    }
  }

  function watch(match, visit) {
    watchers.push(ui.onNode(match, snapshot => {
      const node = ui.node(snapshot.id);
      if (node && node.accessibilityId === snapshot.accessibilityId) visit(node);
    }));
  }

  function patch(match, props) {
    rules.push(ui.patchProps(match, props));
    forLive(match, node => ui.update(node.id, props));
  }

  function tintIcon(button, color) {
    if (!button.children.length) return;
    const icon = ui.node(button.children[0]);
    if (icon && (icon.kind == null || icon.kind === "image")) ui.update(icon.id, { tint: color });
  }

  function iconBranch(node) {
    if (!node || /^(message\.|channel|profile|search\.)/.test(node.accessibilityId || "")) return false;
    let icon = node;
    for (let i = 0; i < 3 && shellNode(icon) && icon.children.length === 1; i++) icon = ui.node(icon.children[0]);
    return !!icon && !icon.children.length && (icon.kind === "image" || (!icon.kind && icon.id !== node.id));
  }

  // Restrict composer edits to a compact toolbar containing both the input and
  // at least one known action. The microphone can be outside the emoji/input row.
  function toolbarControls(group, inputId) {
    if (group.id === ui.root()) return null;
    const todo = [group.id], seen = new Set(), tools = [];
    let found = false;
    while (todo.length) {
      const id = todo.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      if (seen.size > 72) return null;
      const node = ui.node(id);
      if (!node || ["navigator", "list", "scroll", "sheet"].includes(node.kind)) return null;
      const name = node.accessibilityId || "";
      if (id === inputId) found = true;
      else if (toolNames.includes(name)) tools.push(node);
      else if (name && name !== "guard-gradient" && !name.toLowerCase().includes("composer") &&
        (id === group.id || node.children.length > 1 || /^(message\.|channel|profile|search\.)/.test(name))) return null;
      for (const child of node.children) todo.push(child);
    }
    return found && tools.length ? tools : null;
  }

  const flat = {
    ...clearFill, bg: 0, bgBorder: 0, shadow: null, bgShadow: null, activeShadow: null,
    shadowOutset: null, activeBorderWidth: 0, activeBorderColor: 0, elevationColor: 0,
  };

  function aboveChatList(host, branch) {
    return shellNode(host) && kindOf(host) === "view" && !original(host)?.horizontal && host.children.length <= 16 &&
      children(host).some(n => n.id !== branch.id && contains(n, c =>
        ["list", "scroll"].includes(kindOf(c)) && (c.id === lastList || c.accessibilityId === "chat-list" ||
          c.children.slice(0, 5).some(id => contains(ui.node(id), x => x.accessibilityId?.startsWith("message."), 3))), 4));
  }

  function paintDock(bar, notice = false) {
    let branch = bar;
    // In 360208 the row sits in a named stack above three passive layers.
    // The outer press target paints behind the corners even when the row
    // itself has no stroke. Keep it live and clear only its backing paint.
    if (!notice) {
      const stack = parent(bar), slot = parent(stack);
      if (kindOf(stack) === "stack" && stack.children.length === 1 && shellNode(slot) &&
          slot.children.length === 4 && slot.children[3] === stack.id && interactive(slot)) {
        const layers = children(slot).slice(0, 3);
        if (layers.length === 3 && layers.every(n => kindOf(n) === "view" && !n.children.length && !interactive(n))) {
          for (const n of [stack, ...layers]) ui.update(n.id, clearBacking());
          ui.update(slot.id, { ...clearBacking(), background: conversation.body });
          branch = slot;
        }
      }
    }
    for (let depth = 0; depth < 6; depth++) {
      const host = parent(branch);
      if (notice && aboveChatList(host, branch)) {
        ui.update(host.id, { background: conversation.body, ...(original(host)?.backplate ? { bg: conversation.body } : {}) });
        break;
      }
      if (!shellNode(host) || host.list != null || host.sheet != null ||
          (host.accessibilityId && !/^composer(?:[.:-]|$)/.test(host.accessibilityId) &&
           !(notice && /^(?:thread-footer|chat-footer|chat-bottom|channel-footer)(?:$|[.:-])/.test(host.accessibilityId)))) break;
      const others = children(host).filter(n => n.id !== branch.id);
      const backing = n => !n.accessibilityId && shellNode(n) && !interactive(n) &&
        (!n.children.length || (n.children.length === 1 && children(n).every(c => shellNode(c) && !c.accessibilityId && !c.children.length)));
      // On release builds anonymous backdrop nodes have no kind. Clear their
      // paint, never their visibility or size, so an untagged child stays usable.
      if (others.length > 3 || !others.every(n => n.accessibilityId === "guard-gradient" || backing(n) ||
          contains(n, c => c.accessibilityId === contextCancel))) break;
      for (const n of others) {
        if (contains(n, c => c.accessibilityId === contextCancel)) continue;
        for (const layer of [n, ...children(n)]) ui.update(layer.id, { ...plainSurface, blur: null });
      }
      // An unmeasured stack may be a full-screen overlay above the messages.
      const dock = (notice && (original(host)?.height > 0 || aboveChatList(parent(host), host))) || host.accessibilityId === "composer-floating" ||
        (!notice && (others.some(n => n.accessibilityId === "guard-gradient") || (others.length === 2 && others.every(backing))));
      ui.update(host.id, { ...plainSurface, blur: null, background: dock ? conversation.body : 0, radius: 0 });
      branch = host;
    }
  }

  function barRadii(top, bottom) {
    return { radius: 0, radiusTopLeft: top, radiusTopRight: top,
      radiusBottomLeft: bottom, radiusBottomRight: bottom };
  }

  function clearBacking() {
    return { ...plainSurface, ...drawerEdge, blur: null, activeBlur: null, activeBackground: 0, bgRadius: 0 };
  }

  function roundBacking(radius) {
    return { ...clearBacking(), ...barRadii(radius, radius), radius, bgRadius: radius, activeRadius: radius };
  }

  function commonFrame(a, b) {
    const chain = new Set();
    for (let i = 0; a && a.id !== ui.root() && i < 9; a = parent(a), i++) chain.add(a.id);
    for (let i = 0; b && b.id !== ui.root() && i < 9; b = parent(b), i++) {
      if (chain.has(b.id)) return b;
    }
    return null;
  }

  function styleComposer(input, knownContext) {
    applyNativePalette();
    let group = parent(input), bar = null, buttons = [];
    for (let depth = 0; group && depth < 5; depth++, group = parent(group)) {
      const tools = toolbarControls(group, input.id);
      const extra = bar && group.children.length === 2 && group.children.includes(bar.id)
        ? ui.node(group.children.find(id => id !== bar.id)) : null;
      if (tools && (tools.length > buttons.length || (tools.length === buttons.length && iconBranch(extra)))) {
        bar = group;
        buttons = tools;
      }
    }
    if (!bar) return;
    rememberLayout("composer", parent(parent(bar)) || parent(bar) || bar);
    // Paint only the common outer bar. Clear nested backgrounds along control
    // paths without changing native height, hit targets, padding or flex layout.
    const cancel = ui.find(contextCancel).map(id => ui.node(id)).find(n => n && commonFrame(n, bar));
    const contextBar = cancel && (knownContext?.id === cancel.id || paintContextBar(cancel));
    ui.update(bar.id, { ...roundBacking(20), background: conversation.control, clip: true,
      ...(contextBar && barRadii(0, 20)) });
    if (contextBar) {
      joinedBar = { bar: bar.id, cancel: cancel.id };
      if (activeCancel !== cancel.id) enterContext(cancel);
    }
    paintDock(bar);
    const cleared = new Set();
    for (const control of [input, ...buttons]) {
      for (let n = parent(control); n && n.id !== bar.id && !cleared.has(n.id); n = parent(n)) {
        cleared.add(n.id);
        ui.update(n.id, { ...plainSurface, blur: null });
      }
    }
    const trailing = ui.node(bar.children[bar.children.length - 1]);
    const anonymousAction = !buttons.some(b => sendNames.includes(b.accessibilityId) || voiceNames.includes(b.accessibilityId))
      && trailing && !trailing.accessibilityId && iconBranch(trailing) &&
      !contains(trailing, n => toolNames.includes(n.accessibilityId)) ? trailing : null;
    if (inferredSend != null && (!anonymousAction || inferredSend !== anonymousAction.id)) {
      const previous = ui.node(inferredSend);
      if (previous && !previous.accessibilityId && iconBranch(previous)) paintTool(previous, false);
      inferredSend = null;
    }
    if (anonymousAction) {
      inferredSend = anonymousAction.id;
      paintTool(anonymousAction, draftInput === input.id && hasDraft);
    }
    for (const button of buttons) {
      if (button.accessibilityId === "send-slot" && buttons.some(n => n.id !== button.id && voiceNames.includes(n.accessibilityId))) {
        paintTool(button, false);
        continue;
      }
      paintTool(button, sendNames.includes(button.accessibilityId));
    }
  }

  function paintTool(button, send) {
    ui.update(button.id, { ...clearFill, background: send ? palette.accent : 0, activeBackground: palette.ripple, radius: 20 });
    let glyph = button;
    for (let depth = 0; depth < 4 && glyph.children.length === 1; depth++) {
      glyph = ui.node(glyph.children[0]);
      if (!glyph) return;
      if (send && shellNode(glyph) && glyph.children.length) ui.update(glyph.id, clearFill);
    }
    if (glyph.id !== button.id && !glyph.children.length && (!glyph.kind || glyph.kind === "image")) {
      ui.update(glyph.id, { tint: send ? palette.onAccent : palette.accent });
    }
  }

  // Phoenix can redraw a focus ring or an animated selection after the
  // focus/press event. Hold only the decoration of the matched controls.
  const heldPaint = new Map();
  function keepPaint(id, props) {
    if (typeof ui.holdProps !== "function") return ui.update(id, props);
    const key = JSON.stringify(props), old = heldPaint.get(id);
    if (old?.key === key) return ui.update(id, props);
    old?.remove();
    if (!old && heldPaint.size >= 128) {
      const first = heldPaint.keys().next().value;
      heldPaint.get(first).remove();
      heldPaint.delete(first);
    }
    heldPaint.set(id, { key, remove: ui.holdProps(id, props) });
  }

  function releasePaint() {
    for (const paint of heldPaint.values()) paint.remove();
    heldPaint.clear();
  }

  function suppressDecoration(node) {
    keepPaint(node.id, { ...clearBacking(), worklet: null, opacity: 0, activeOpacity: 0, pointerEvents: "none" });
  }

  // Only the passive sibling of the query row paints the outline. The
  // pressable empty stack inside that row is the clear button.
  function outlinedSearch(input, stop) {
    for (let row = parent(input), i = 0; row && i < 12 && row.id !== stop; row = parent(row), i++) {
      const frame = parent(row);
      if (!shellNode(frame) || frame.children.length !== 2 || frame.children[0] !== row.id ||
          !original(row)?.horizontal || row.children.length < 2) continue;
      const overlay = ui.node(frame.children[1]);
      if (kindOf(overlay) === "stack" && !overlay.children.length && !interactive(overlay))
        return { frame, overlay };
    }
  }

  function styleSearch(input) {
    const outlined = outlinedSearch(input);
    if (outlined) return paintPanelSearch(input, outlined.frame);
    // Captured Discord layout: frame > row > [search icon wrapper, input].
    const row = parent(input), frame = parent(row);
    if (!frame || row.children.length !== 2 || row.children[1] !== input.id ||
        frame.children.length !== 1 || frame.children[0] !== row.id || frame.id === ui.root()) return;
    const leading = ui.node(row.children[0]);
    if (!leading) return;
    ui.update(frame.id, { ...clearFill, background: conversation.control, radius: 20 });
    ui.update(row.id, clearFill);
    if (leading.kind === "image") ui.update(leading.id, { tint: palette.accent });
    else tintIcon(leading, palette.accent);
  }

  function reaction(id) {
    return id === "message.actions.add_reaction" || (id || "").startsWith("message.actions.quick_reaction:");
  }

  function action(node) {
    const id = node && node.accessibilityId;
    return typeof id === "string" && id.startsWith(menuMatch.prefix) && id !== menuRoot && !reaction(id) && !dividerName.test(id);
  }

  // The client mixes named commands, attachment commands with localized or
  // absent IDs, and Sunbird's injected rows in the same action sheet.
  function menuRow(node) {
    if (!node || reaction(node.accessibilityId) || node.accessibilityId === menuRoot || !shellNode(node)) return false;
    if (action(node) || (node.accessibilityId || "").startsWith("phoenix.")) return true;
    let body = node;
    for (let depth = 0; depth < 3 && body.children.length === 1; depth++) {
      body = ui.node(body.children[0]);
      if (!body || reaction(body.accessibilityId)) return false;
      if (action(body)) return true;
    }
    const parts = children(body);
    if (parts.length < 2 || parts.length > 3 || parts.some(n => action(n) || reaction(n.accessibilityId))) return false;
    const fits = (branch, kind) => {
      let item = branch;
      for (let depth = 0; depth < 2 && shellNode(item) && item.children.length === 1; depth++) item = ui.node(item.children[0]);
      return item && !item.children.length && (!item.kind || item.kind === kind);
    };
    return fits(parts[0], "image") && fits(parts[1], "text") && (parts.length === 2 || fits(parts[2], "image"));
  }

  function menuAncestor(node) {
    for (let depth = 0; node && depth < 9; depth++, node = parent(node)) {
      if (node.accessibilityId === menuRoot) return node;
    }
    return null;
  }

  function paintMenuGroups(root) {
    // Same insertion point used by Sunbird's Target::Action.
    const groups = ui.node(root.children[root.children.length - 1]);
    if (!groups || reaction(groups.accessibilityId)) return;
    for (const group of children(groups)) {
      if (!shellNode(group) || group.accessibilityId || !group.children.length) continue;
      const kids = children(group);
      if (kids.some(reactionNode => reaction(reactionNode.accessibilityId))) continue;
      if (kids.some(action) || (kids.some(menuRow) && kids.every(n => menuRow(n) || divider(n)))) styleGroup(group, menuRow);
    }
  }

  function settingsRow(node) {
    if (!node || node.accessibilityId === searchId || isSocialTab(node)) return false;
    const name = node.accessibilityId || "";
    if (dividerName.test(name)) return false;
    if (name.startsWith(settingsMatch.prefix) || name === "phoenix-Sunbird") return true;
    // Other settings rows can have localized or absent IDs. Only call this
    // matcher inside a settings section established from a settings screen anchor.
    if (node.kind != null && node.kind !== "view") return false;
    if (node.children.length !== 1 && !pressable(node)) return false;
    const inner = node.children.length === 1 ? ui.node(node.children[0]) : node;
    if (!inner || inner.children.length < 2 || inner.children.length > 4) return false;
    const lead = ui.node(inner.children[0]);
    if (!lead || (lead.children.length ? !switchParts(node) :
        lead.kind && lead.kind !== "text" && lead.kind !== "image")) return false;
    return !inner.children.some(id => {
      const child = ui.node(id);
      return child && (child.kind === "input" || child.accessibilityId === searchId);
    });
  }

  function divider(node) {
    if (!node || (node.accessibilityId && !dividerName.test(node.accessibilityId))
      || (node.kind != null && node.kind !== "view")) return false;
    if (!node.children.length) return true;
    if (node.children.length !== 1) return false;
    const line = ui.node(node.children[0]);
    return !!line && !line.accessibilityId && !line.children.length && (line.kind == null || line.kind === "view");
  }

  function styleGroup(group, isRow) {
    if (!group) return false;
    const kids = group.children.map(id => ui.node(id));
    const rows = kids.map(isRow);
    if (isRow === menuRow && rows.some(Boolean)) {
      for (let i = 0; i < kids.length; i++) {
        const n = kids[i];
        if (rows[i] || !shellNode(n) || !n.children.length || reaction(n.accessibilityId) || divider(n)) continue;
        // Unnamed attachment actions still occupy a native row slot between
        // the same separator nodes, including at either end of a group.
        const left = i > 0 && divider(kids[i - 1]);
        const right = i + 1 < kids.length && divider(kids[i + 1]);
        if ((left || right) && contains(n, c => c.children.length >= 2, 3)) rows[i] = true;
      }
    }
    if (!rows.some(Boolean)) return false;
    const lines = kids.map((node, i) => rows[i - 1] && rows[i + 1] && divider(node));
    // Phoenix notifies once per named row in a mount batch. Write each group
    // once per burst; newly attached rows or dividers change the signature.
    const signature = kids.map((child, i) => {
      if (!child) return "-";
      const role = rows[i] ? "row" : lines[i] ? "divider" : "other";
      return [child.id, role, ...child.children].join(".");
    }).join(",");
    const previous = recentGroups.get(group.id), now = Date.now();
    if (previous && previous.signature === signature && now - previous.time < 120) return true;
    if (recentGroups.size >= 128) recentGroups.clear();
    recentGroups.set(group.id, { signature, time: now });
    if (group.accessibilityId !== menuRoot && group.kind !== "sheet" && kids.every((_, i) => rows[i] || lines[i])) {
      ui.update(group.id, { background: 0, radius: corners.outer, gap: 0, borderWidth: 0, borderColor: 0 });
    }
    for (let i = 0; i < kids.length; i++) {
      const node = kids[i];
      if (lines[i]) {
        // This is the native separator between two recognized rows. Collapse
        // its original inset and make the line invisible even if it has a child.
        ui.update(node.id, { opacity: 0, height: 0, minHeight: 0, margin: 0, padding: 0, background: 0, borderWidth: 0 });
        if (node.children.length === 1) {
          ui.update(node.children[0], { background: 0, opacity: 0, height: 0, borderWidth: 0 });
        }
        continue;
      }
      if (!rows[i]) continue;
      const before = rows[i-1] || lines[i-1], after = rows[i+1] || lines[i+1];
      ui.update(node.id, {
        background: isRow === menuRow ? conversation.control : palette.row, activeBackground: palette.pressed, borderWidth: 0, borderColor: 0,
        radiusTopLeft: before ? corners.inner : corners.outer, radiusTopRight: before ? corners.inner : corners.outer,
        radiusBottomLeft: after ? corners.inner : corners.outer, radiusBottomRight: after ? corners.inner : corners.outer,
        margin: [0, 0, 0, after ? corners.gap : 0],
      });
      if (isRow === settingsRow) { clearRowFace(node); tintSettingsRow(node); }
      if (isRow === menuRow) tintMenuIcon(node, kids);
    }
    return true;
  }

  function tintMenuIcon(row, group) {
    const aid = row.accessibilityId || "";
    if (/(?:delete|remove|report|block|ban|kick|削除|刪除|删除)/i.test(aid)) return;
    if (!action(row) && group.some(n => n && n.accessibilityId === "message.actions.delete")) return;
    let lane = row;
    for (let d = 0; lane && lane.children.length === 1 && d < 3; d++) lane = ui.node(lane.children[0]);
    if (!lane || lane.children.length < 2 || lane.children.length > 3) return;
    let icon = ui.node(lane.children[0]);
    for (let d = 0; icon && icon.children.length === 1 && d < 2; d++) icon = ui.node(icon.children[0]);
    if (icon && !icon.children.length && (!icon.kind || icon.kind === "image")) ui.update(icon.id, { tint: palette.accent });
  }

  function isSocialTab(node) {
    for (let i = 0; node && i < 6; i++, node = parent(node)) {
      if (node.accessibilityId === "social-tabs" || original(node)?.role === "tablist" || original(node)?.role === "tab") return true;
    }
    return false;
  }

  function switchParts(row) {
    if (!row || isSocialTab(row) || ["radio","radiogroup"].includes(original(row)?.role)) return null;
    // A row may expose the checked state on itself, its accessory, or a nested switch.
    const semantic = descendants(row, 4, 18).find(n => original(n)?.role === "switch");
    if (semantic && (semantic.id === row.id || (original(row)?.horizontal || interactive(row))) &&
        !descendants(row, 4, 18).some(n => n.id !== semantic.id && original(n)?.role === "switch")) {
      const track = descendants(semantic, 5, 20).find(n => {
        const knob = n.children.length === 1 && ui.node(n.children[0]);
        const h = original(n)?.height, kh = original(knob)?.height;
        return knob && shellNode(n) && shellNode(knob) && !knob.children.length && h >= 22 && h <= 36 && kh >= 12 && kh <= 30;
      });
      if (track && parent(track)) return {track, knob: ui.node(track.children[0]), control: semantic};
    }
    const inner = row.children.length === 1 ? ui.node(row.children[0]) : row;
    const parts = children(inner);
    if (parts.length < 2 || parts.length > 3) return null;
    const label = parts[parts.length - 2], wrap = parts[parts.length - 1];
    if (wrap.children.length !== 1 || label.children.length > 2 || (label.kind === "image")) return null;
    const track = ui.node(wrap.children[0]);
    if (!shellNode(track) || track.children.length !== 1) return null;
    const knob = ui.node(track.children[0]);
    if (!shellNode(knob) || knob.children.length || ["text","image","markup"].includes(kindOf(knob))) return null;
    const controlRole = original(row)?.role || original(inner)?.role;
    if (controlRole && controlRole !== "switch" && controlRole !== "checkbox") return null;
    if (controlRole || [row.checked,inner.checked,track.checked].some(v => typeof v === "boolean")) return { track, knob };
    const rail = original(track), cap = original(knob);
    return rail?.height >= 24 && rail.height <= 36 && cap?.height >= 14 && cap.height <= 26 ? { track, knob } : null;
  }

  function switchFace(props, kids = []) {
    return { kind: "view", props: { absolute: true, gravity: "center", pointerEvents: "none",
      accessibilityHidden: true, ...props }, children: kids };
  }

  // The Android renderer reads these tags from zero-size decorative children.
  // Discord keeps ownership of the real control's nativeID and accessibility.
  const surfaceTags = new Map();
  function markSurface(node, tag, child) {
    if (!ui.androidControlSurfaces || !ui.mount) return;
    const old = surfaceTags.get(node.id);
    if (old?.tag === tag && old.child === child &&
        (Date.now() - old.created < 200 || !old.remove.isMounted || old.remove.isMounted())) return;
    old?.remove();
    const remove = ui.mount(node.id, switchFace({ width: 0, height: 0, nativeID: "sunbird.m3e/" + tag }));
    surfaceTags.set(node.id, { tag, child, remove, created: Date.now() });
  }

  function clearSurfaceTags(all = false) {
    for (const [id, tag] of surfaceTags) {
      if (!all && ui.node(id)?.children.includes(tag.child)) continue;
      tag.remove();
      surfaceTags.delete(id);
    }
  }

  function primaryAction(button, label, radius) {
    if (label) markSurface(button, "action/" + palette.accent.toString(16) + "/" + radius,
      childOf(label, button.id)?.id);
  }

  function removeSkins(all) {
    for (const [id, skin] of switchSkins) {
      const track = !all && ui.node(id);
      if (track && track.children.includes(skin.knob)) continue;
      for (const remove of skin.remove) remove();
      switchSkins.delete(id);
    }
  }

  function handleMark(checked) {
    const stroke = (width, x, y, rotation) => switchFace({ width, height: 1.8, radius: 0.9,
      background: checked ? palette.accent : palette.track, translateX: x, translateY: y, rotation });
    return checked ? [stroke(5.7, -3.4, 1.2, 45), stroke(11.3, 1.9, -0.8, -45)] :
      [stroke(11, 0, 0, 45), stroke(11, 0, 0, -45)];
  }

  function skinSwitch(track, knob) {
    if (typeof ui.mount !== "function") return;
    const existing = switchSkins.get(track.id);
    if (existing && existing.knob === knob.id) return;
    if (existing) for (const remove of existing.remove) remove();
    // The mirror exposes the native thumb's 28dp travel, but omits its
    // checked value. Reveal the two faces with that same animation, including
    // on first mount and for switches changed outside this plugin.
    const offRail = () => switchFace({ width: 52, height: 32, radius: 16, background: palette.handle }, [
      switchFace({ width: 48, height: 28, radius: 14, background: palette.track }),
    ]);
    const checkedThumb = switchFace({ width: 24, height: 24, radius: 12,
      translateX: -2, background: palette.onAccent }, handleMark(true));
    // x = 24 splits the 52dp rail between the 16dp off and 24dp on thumbs.
    const base = ui.mount(track.id, switchFace({ width: 52, height: 32, radius: 16, clip: true }, [
      offRail(),
      switchFace({ width: 24, height: 24, radius: 12, translateX: -10, background: palette.handle }, handleMark(false)),
      switchFace({ width: 28, height: 32, translateX: 12, clip: true, background: palette.accent }, [checkedThumb]),
    ]), { before: knob.id });
    // The two masks ride the original knob. At x=0 the right mask finishes
    // the outlined off rail. At x=28 the left mask finishes the primary rail.
    const moving = ui.mount(knob.id, switchFace({ width: 2, height: 2, clip: false }, [
      switchFace({ width: 52, height: 32, translateX: -25, background: palette.accent }),
      switchFace({ width: 28, height: 32, translateX: 43, clip: true, background: palette.handle }, [
        switchFace({ width: 52, height: 32, translateX: -12 }, [offRail()]),
      ]),
    ]));
    switchSkins.set(track.id, { knob: knob.id, remove: [base, moving] });
  }

  // Phoenix translates the original knob by 28dp. All artwork below the
  // knob shares that transform, even if the user reverses the spring.
  function liveSwitch(toggle, checked) {
    const { track, knob } = toggle;
    const previous = switchSkins.get(track.id);
    if (previous && previous.knob === knob.id && previous.checked === checked) return;
    // Limit the native 28dp spring to the Material handle's 20dp travel.
    // Counter-scale the art so circles stay circular. The hit box stays 52dp.
    const scale = 20 / 28;
    const wrap = parent(track);
    ui.update(wrap.id, { width: 52, height: 32, align: "center", justify: "center", radius: 16, clip: true });
    ui.update(track.id, { width: 52 / scale, minWidth: 52 / scale, height: 32, scaleX: scale, shrink: 0,
      padding: [16 / scale - 1, 0, 0, 0], align: "center", radius: 16, borderWidth: 0, background: 0, clip: false });
    ui.update(knob.id, { width: 2, height: 2, maxWidth: 2, maxHeight: 2, margin: 0, background: 0, clip: false });
    const rail = switchFace({ width: 52, height: 32, radius: 16, scaleX: 1 / scale,
      background: checked ? palette.accent : palette.handle },
      checked ? [] : [switchFace({ width: 48, height: 28, radius: 14, background: palette.track })]);
    const thumb = switchFace({ width: 24, height: 24, radius: 12, scaleX: 1 / scale,
      background: checked ? palette.onAccent : palette.handle }, handleMark(checked));
    const base = ui.mount(track.id, rail, { before: knob.id });
    const cap = ui.mount(knob.id, thumb);
    if (previous) for (const remove of previous.remove) remove();
    switchSkins.set(track.id, { knob: knob.id, checked, remove: [base, cap] });
  }

  function tintSwitch(row, toggle, reported) {
    if (switchOwners.size >= 1024) {
      for (const [id, owner] of switchOwners) if (!ui.node(owner)) switchOwners.delete(id);
    }
    switchOwners.set(row.id, row.id);
    if (toggle.control) switchOwners.set(toggle.control.id, row.id);
    switchOwners.set(toggle.track.id, row.id);
    const last = switchSkins.get(toggle.track.id);
    const checked = [reported, toggle.control?.checked, row.checked, toggle.track.checked,
      last && last.knob === toggle.knob.id ? last.checked : null].find(v => typeof v === "boolean");
    if (typeof checked === "boolean" && ui.mount) {
      liveSwitch(toggle, checked);
      return;
    }
    if (typeof ui.mount !== "function") return;
    if (last && last.knob === toggle.knob.id) return;
    ui.update(toggle.track.id, { width: 52, height: 32, radius: 16, clip: true, align: "center",
      padding: 0, borderWidth: 0, background: palette.track });
    ui.update(toggle.knob.id, { width: 2, height: 2, margin: [-6, 0, 0, 0], clip: false, background: 0 });
    skinSwitch(toggle.track, toggle.knob);
  }

  function tintSettingsRow(row) {
    if (/logout|delete|remove|danger|ログアウト|削除|登出|退出登[錄录]|刪除|删除/i.test(row.accessibilityId || "")) return;
    const inner = row.children.length === 1 ? ui.node(row.children[0]) : row;
    if (!inner || inner.children.length < 2) return;
    const parts = children(inner);
    const toggle = switchParts(row);
    const accessory = parts.length === 3 && parts[1].children.length === 1 ? ui.node(parts[1].children[0]) : null;
    const valueRow = accessory && accessory.children.length === 1 && !toggle;
    const leading = parts[0], second = parts[1];
    const twoPartIcon = parts.length === 2 && !toggle && !(
      !second.children.length && second.kind === "image"
    ) && (!second.children.length || children(second).every(n => !n.children.length && (!n.kind || n.kind === "text")));
    const hasIcon = leading.kind === "image" || (!leading.kind && !leading.children.length && !valueRow &&
      (parts.length >= 3 || twoPartIcon));
    if (hasIcon) ui.update(parts[0].id, { tint: palette.accent });
    const label = parts[hasIcon ? 1 : 0];
    const labels = label.children.length ? children(label) : [label];
    labels.forEach((n, i) => {
      if (!n.children.length && (!n.kind || n.kind === "text")) {
        ui.update(n.id, { color: i ? palette.muted : palette.ink });
      }
    });
    if (toggle) {
      tintSwitch(row, toggle);
    } else {
      const arrow = parts[parts.length - 1];
      if (arrow !== label && arrow.children.length === 1) tintIcon(arrow, palette.muted);
    }
  }

  function styleSection(section, depth = 0) {
    if (!section || !section.children.length || depth > 3 || section.accessibilityId === searchId) return;
    const parts = children(section);
    const group = parts[parts.length - 1], heading = parts[0];
    const hasHeading = parts.length === 2 && !heading.children.length && (!heading.kind || heading.kind === "text");
    if ((hasHeading || parts.length === 1) && group && styleGroup(group, settingsRow)) {
      if (hasHeading) ui.update(heading.id, { color: palette.accent, margin: [0, 0, 0, 6] });
      return;
    }
    // Detail pages may place a row group directly in the scroll content, or
    // nest whole sections one level deeper. A row contains its own content row.
    const direct = parts.filter(n => (n.children.length === 1 || pressable(n)) && settingsRow(n));
    if (direct.length && parts.every(n => direct.includes(n) || divider(n))) {
      styleGroup(section, settingsRow);
    } else if (!section.accessibilityId && !pressable(section)) {
      for (const child of parts) if (shellNode(child) && child.children.length) styleSection(child, depth + 1);
    }
  }

  function radioParts(row) {
    let body = row;
    for (let n = 0; n < 2 && shellNode(body) && body.children.length === 1; n++) body = ui.node(body.children[0]);
    const parts = children(body);
    if (parts.length !== 2) return null;
    const [label, trailing] = parts;
    const words = children(label);
    if (words.length < 1 || words.length > 2 || words.some(n => n.children.length || (n.kind && n.kind !== "text"))) return null;
    if (!shellNode(trailing) || trailing.children.length > 1) return null;
    return { label: words, ring: trailing };
  }

  function themeRadio(row) {
    const all = descendants(row, 5, 26);
    let ring = all.find(n => n.id !== row.id && !["text","markup"].includes(kindOf(n)) &&
      original(n)?.height >= 14 && original(n).height <= 30 && (original(n).topLeft >= 6 || kindOf(n) === "image"));
    if (!ring) {
      let body = row;
      while (body && body.children.length === 1) body = ui.node(body.children[0]);
      if (body && original(body)?.horizontal) ring = children(body).at(-1);
    }
    if (!ring) return;
    const checked = row.checked ?? original(row)?.selected ?? ring.checked;
    if (typeof checked !== "boolean") return;
    if (kindOf(ring) === "image" || kindOf(ring) === "ring") {
      const color = checked ? palette.accent : palette.handle;
      ui.update(ring.id, {tint: color, color, borderColor: color});
    }
    else {
      ui.update(ring.id, {background: checked ? palette.accent : 0, borderColor: checked ? palette.accent : palette.handle});
      for (const dot of descendants(ring, 2, 5).slice(1)) {
        if (kindOf(dot) === "image") ui.update(dot.id, {tint: palette.onAccent});
        else if (!dot.children.length) ui.update(dot.id, {background: checked ? palette.onAccent : 0});
      }
    }
  }

  function radioGroup(group) {
    const items = children(group).filter(n => !divider(n));
    if (items.length < 2 || items.length > 12) return false;
    const semantic = items.map(n => descendants(n, 3, 12).find(c => original(c)?.role === "radio"));
    if (semantic.every(n => n && typeof (n.checked ?? original(n)?.selected) === "boolean")) {
      const ids = new Set(items.map(n => n.id));
      styleGroup(group, n => n && ids.has(n.id));
      for (let i = 0; i < items.length; i++) {
        clearRowFace(items[i]);
        themeRadio(semantic[i]);
      }
      return true;
    }
    const shapes = items.map(radioParts);
    if (shapes.some(p => !p)) return false;
    // Some versions add a wrapper around each ring. A radio group has both
    // empty rings and a ring with a dot. Never infer selection from row order.
    if (shapes.every(p => p.ring.children.length === 1)) {
      for (const p of shapes) p.ring = ui.node(p.ring.children[0]);
    }
    if (shapes.some(p => !shellNode(p.ring) || p.ring.children.length > 1) ||
        !shapes.some(p => !p.ring.children.length) || !shapes.some(p => p.ring.children.length)) return false;
    const dots = shapes.map(p => p.ring.children.length ? ui.node(p.ring.children[0]) : null);
    if (dots.some(n => n && (!shellNode(n) || n.children.length))) return false;
    const rowIds = new Set(items.map(n => n.id));
    styleGroup(group, n => !!n && rowIds.has(n.id));
    shapes.forEach((p, i) => {
      ui.update(p.ring.id, { width: 22, height: 22, radius: 11, borderWidth: 2, borderColor: dots[i] ? palette.accent : palette.handle,
        background: palette.row, align: "center", justify: "center" });
      if (dots[i]) ui.update(dots[i].id, { width: 10, height: 10, radius: 5, background: palette.accent });
      p.label.forEach((n, j) => ui.update(n.id, { color: j ? palette.muted : palette.ink }));
    });
    return true;
  }

  function clearRowFace(row) {
    ui.update(row.id, {bg: 0, background: palette.row, activeBackground: palette.pressed});
    let n = row;
    while (n.children.length === 1) {
      n = ui.node(n.children[0]);
      if (!n || !["view","stack"].includes(kindOf(n))) break;
      ui.update(n.id, {bg: 0, background: 0, backgroundGradient: null});
    }
  }

  function privacyRows(group) {
    // The privacy page mixes solitary navigation preferences and grouped
    // radio options. Their labels and accessory can be wrapped separately.
    const rows = children(group).filter(n => !divider(n));
    if (!rows.length || rows.length > 12) return false;
    const matches = [];
    const kind = n => n?.kind || original(n)?.kind;
    for (const row of rows) {
      let body = row, actionable = false;
      for (let d = 0; body && d < 5; d++) {
        actionable ||= !!(pressable(body) || original(body)?.pressable || body.checked != null);
        if (body.children.length !== 1) break;
        body = ui.node(body.children[0]);
      }
      if (!body || !actionable || !original(body)?.horizontal || ![2,3].includes(body.children.length)) return false;
      const pieces = children(body);
      const [label, accessory] = pieces.slice(-2);
      if (pieces.length === 3 && !descendants(pieces[0],2,5).some(n => kind(n) === "image")) return false;
      let text = label;
      while (text && text.children.length === 1) text = ui.node(text.children[0]);
      const labels = text?.children.length ? children(text) : [text];
      if (!labels.length || !labels.every(n => kind(n) === "text") || !accessory ||
          accessory.children.length > 1 || switchParts(row)) return false;
      matches.push({row,body,labels,icon: pieces.length === 3 ? pieces[0] : null});
    }
    const ids = new Set(rows.map(r => r.id));
    styleGroup(group, n => n && ids.has(n.id));
    for (const {row,body,labels,icon} of matches) {
      if (icon) for (const n of descendants(icon,2,5)) if (kind(n) === "image") ui.update(n.id,{tint:palette.accent});
      for (let n = body; n && n.id !== row.id; n = parent(n)) {
        if (original(n)?.opaque || original(n)?.backplate) ui.update(n.id, { background: 0, bg: 0 });
      }
      ui.update(row.id, { bg: 0, background: palette.row });
      labels.forEach((label,i) => ui.update(label.id, {color: i ? palette.muted : palette.ink}));
    }
    return true;
  }

  function preferenceGroup(group) {
    // Account value rows can contain a title, a value and chevron in separate
    // wrappers. Verify each row has one action and a label before styling the group.
    const rows = children(group).filter(n => !divider(n));
    if (!rows.length || rows.length > 16) return false;
    const actions = rows.map(row => {
      let n = row;
      for (let d = 0; n && d < 5; d++) {
        if (isSocialTab(n) || ["radio","radiogroup"].includes(original(n)?.role)) return null;
        if ((interactive(n) || ["button","switch"].includes(original(n)?.role)) &&
            descendants(n,4,20).some(c => kindOf(c) === "text")) return n;
        n = n.children.length === 1 ? ui.node(n.children[0]) : null;
      }
      return null;
    });
    if (!actions.every(Boolean)) return false;
    const ids = new Set(rows.map(n => n.id));
    styleGroup(group, n => !!n && ids.has(n.id));
    rows.forEach((row,i) => {
      const action = actions[i];
      clearRowFace(row);
      const toggle = switchParts(action) || switchParts(row);
      if (toggle) tintSwitch(action,toggle);
      for (const n of descendants(action, 4, 28)) {
        if (n.id === row.id || (toggle && (n.id === toggle.track.id || n.id === toggle.knob.id || childOf(n,toggle.track.id)))) continue;
        if (["view","stack"].includes(kindOf(n)) && n.children.length &&
            (n.id === action.id || original(n)?.horizontal) && (original(n)?.opaque || original(n)?.backplate)) {
          ui.update(n.id,{background:0,bg:0,backgroundGradient:null});
        }
      }
    });
    return true;
  }

  function segmentTrack() {
    return { ...roundBacking(999), background: conversation.control, clip: true };
  }

  function paintTabs(root) {
    if (!root) return;
    const all = descendants(root,5,42);
    const tabs = all.filter(n => n.id !== root.id && original(n)?.role === "tab");
    if (!tabs.length) {
      const rail = all.find(n => children(n).filter(c => interactive(c) && buttonLabel(c)).length === 2);
      if (rail) tabs.push(...children(rail).filter(c => interactive(c) && buttonLabel(c)));
    }
    if (tabs.length !== 2) return;
    let rail = parent(tabs[0]);
    while (rail && rail.id !== root.id && !childOf(tabs[1],rail.id)) rail = parent(rail);
    if (!rail) return;
    const states = tabs.map(n => original(n)?.selected ?? n.checked);
    // In 357200 the animated indicator is in a parallel lane behind the two
    // actual buttons. Keep its native position when selection is not exposed.
    const lane = parent(rail);
    const backdrop = lane && children(lane).find(c => c.id !== rail.id && original(c)?.horizontal && c.children.length === 2);
    if (!backdrop && states.every(v => typeof v !== "boolean")) return;
    const track = backdrop && lane.children.length === 2 ? lane : rail;
    clearTabFades(rail);
    if (track === lane) {
      const indicator = children(backdrop)[0];
      for (const n of descendants(backdrop,3,18)) {
        if (!["view","stack"].includes(kindOf(n))) continue;
        const movingPill = n.id === indicator.id && states.every(v => typeof v !== "boolean");
        ui.update(n.id,{...plainSurface,blur:null,background:movingPill ? palette.pressed : 0,radius:18});
      }
    }
    for (let n = backdrop ? parent(lane) : parent(rail); shellNode(n) && n.children.length === 1; n = parent(n)) {
      ui.update(n.id,{ ...plainSurface, blur: null });
      if (n.id === root.id) break;
    }
    if (track !== rail) ui.update(rail.id, { ...plainSurface, blur: null });
    ui.update(track.id, segmentTrack());
    for (const n of descendants(rail,4,32)) {
      if (n.id === rail.id || tabs.some(t => t.id === n.id) || !["view","stack"].includes(kindOf(n))) continue;
      ui.update(n.id,{ ...plainSurface, blur: null });
    }
    tabs.forEach((tab,i) => {
      const checked = states[i] ?? (typeof states[1-i] === "boolean" && !states[1-i]);
      ui.update(tab.id,{ ...roundBacking(18), background: checked ? palette.accent : 0, align: "center", justify: "center" });
      for (const n of descendants(tab,4,14)) if (kindOf(n) === "text")
        ui.update(n.id,{background:0,bg:0,color:checked ? palette.onAccent : palette.ink});
    });
  }

  // The full-screen "You" page uses its own pager and a single edit
  // action. Other people's sheets use profile-tab-pages and three actions.
  const ownRoots = ["you-root", "you-frame-root", "you-app-frame"];
  const ownAnchors = [...ownRoots, "you-scroll", "you-tabs", "you-tab-pages", "you-tab-pager",
    "you-nav", "you-bar", "you_tab_settings_button", "YouScreenClose", "you.status_large_circle"];

  function ownFrame(anchor) {
    let frame = anchor, scrollFrame;
    for (let n = anchor, i = 0; n && n.id !== ui.root() && i < 14; n = parent(n), i++) {
      if (n.sheet !== anchor.sheet || kindOf(n) === "navigator" ||
          ["main-tabs-frame-content", "profile-sheet"].includes(n.accessibilityId)) break;
      if (ownRoots.includes(n.accessibilityId)) return n;
      if (n.accessibilityId === "you-scroll" || kindOf(n) === "scroll") {
        const host = parent(n);
        scrollFrame = shellNode(host) && kindOf(host) === "stack" && host.sheet === n.sheet ? host : n;
      }
      frame = n;
    }
    return scrollFrame || frame;
  }

  function refreshOwnPages() {
    const seen = new Set();
    for (const name of ownAnchors) forLive(name, node => paintOwnPage(node, seen));
  }

  function editProfileAction(node) {
    if (!["view", "stack"].includes(kindOf(node)) || node.children.length > 4) return;
    const parts = descendants(node, 5, 28);
    const icon = parts.find(n => kindOf(n) === "image");
    if (!icon || parts.filter(n => kindOf(n) === "text").length !== 1) return;
    // The background sometimes sits behind the hit target in a stack.
    const host = parent(node);
    let backing;
    if (host && !interactive(host)) {
      if (host.children.length === 1 && original(host)?.brandFill) backing = host;
      else if (kindOf(host) === "stack" && host.children.length === 2)
        backing = children(host).find(n => n.id !== node.id && kindOf(n) === "stack" &&
          !interactive(n) && !n.children.length && original(n)?.brandFill);
    }
    // On 360208 the icon can be replaced by an icon pack and the brand
    // fill may be missing at mount. The action sits right before the tabs.
    const column = parent(host);
    const slot = column?.children.indexOf(host.id);
    const next = slot >= 0 ? column.children[slot + 1] : null;
    const beforeTabs = next != null && kindOf(host) === "stack" && host.children.length === 1 &&
      original(node)?.horizontal && descendants(ui.node(next), 5, 16).some(searchTabStrip);
    if (beforeTabs || backing || parts.some(n => original(n)?.brandFill) || icon.uri === "res://ic_mana_pencil")
      return { node, backing };
  }

  function ownNavigation(row) {
    if (!original(row)?.horizontal || row.children.length !== 4) return false;
    const items = children(row);
    if (!items.every(c => actionIn(c) && actionLabel(c) && contains(c, n => kindOf(n) === "image", 5))) return false;
    ui.update(row.id, { ...roundBacking(24), background: palette.row });
    for (const item of items) {
      const icon = descendants(item, 5, 24).find(n => kindOf(n) === "image");
      const action = actionIn(item);
      ui.update(action.id, { ...roundBacking(18), activeBackground: palette.pressed });
      ui.update(actionLabel(item).id, { color: palette.ink });
      if (icon) ui.update(icon.id, { tint: palette.ink });
    }
    return true;
  }

  function paintOwnPage(anchor, seen) {
    const frame = ownFrame(anchor);
    if (seen?.has(frame.id)) return;
    seen?.add(frame.id);
    const queue = [[frame, 0]], surfaces = [];
    let bar, edit, themed;
    for (let i = 0; i < queue.length && i < 180; i++) {
      const [node, depth] = queue[i], id = node.accessibilityId || "", kind = kindOf(node);
      if (depth > 16 || ["image", "text", "markup", "input", "navigator"].includes(kind) ||
          /^(?:you-(?:avatar|banner|display-name|profile-menu|profile-more)|you\.status|profile-(?:banner|sheet|edit)|settings\.)/.test(id)) continue;
      const info = original(node);
      if (id === "you-tabs" || searchTabStrip(node)) {
        bar ??= node;
        continue;
      }
      // The bottom shortcuts have their own fade and a pressable wrapper.
      // That local gradient says nothing about the profile theme.
      if (info?.gradient && info.horizontal && node.children.length === 1) {
        const holder = ui.node(node.children[0]);
        if (descendants(holder, 3, 18).some(ownNavigation)) {
          ui.update(node.id, clearBacking());
          ui.update(holder.id, { ...roundBacking(24), background: palette.row });
        }
        continue;
      }
      if (ownNavigation(node)) continue;
      // The banner, avatar ring and custom status share this header.
      if (kind === "stack" && node.children.length === 5 && parent(node)?.children[0] === node.id &&
          parent(node).children.length === 2 && ui.findDown?.(parent(node).id, "you-tab-pages", 4) != null) continue;
      if (kind === "hscroll" && id !== "you-tab-pages" && id !== "you-tab-pager") continue;
      if (info?.gradient) {
        if (info.gradientColors && (depth === 0 || ownRoots.includes(id) || id === "you-scroll" ||
            (depth <= 2 && !node.children.length && !info.horizontal)))
          themed = info.gradientColors;
        if (!node.children.length) continue;
      }
      if (interactive(node) && kind !== "scroll" && kind !== "list") {
        if (!edit && !panelAncestor(node, ["you-tab-pages", "you-tab-pager"]))
          edit = editProfileAction(node);
        if (info?.topLeft > 4 && info.height !== 16 && (node.children.length || id === "you-card"))
          surfaces.push([node, palette.row]);
        continue;
      }
      if (["view", "stack", "scroll", "list"].includes(kind) && !info?.gradient) {
        const card = id === "you-card" || info?.topLeft > 5 && node.children.length && depth > 1;
        if (depth === 0 || id === "you-scroll" || card || info?.opaque || info?.backplate)
          surfaces.push([node, card ? palette.row : palette.canvas]);
      }
      for (const child of children(node).slice(0, 18)) queue.push([child, depth + 1]);
    }
    const colors = themed && { track: mix(themed[0], profileInk(themed[1]), 0.16),
      accent: themed[1], onAccent: profileInk(themed[1]) };
    if (!colors) for (const [node, tone] of surfaces)
      panelFill(node, tone, node.id === frame.id || node.accessibilityId === "you-scroll");
    if (edit) {
      const skin = colors || palette;
      if (edit.backing) ui.update(edit.backing.id, clearBacking());
      paintButton(edit.node, skin.accent, skin.onAccent, null, keepPaint,
        { ...roundBacking(22), worklet: null, activeOpacity: 0.84 });
      profileButtonFace("own", edit.node, actionLabel(edit.node), skin.accent, 22);
    }
    if (bar) paintPanelTabs(bar, null, undefined, { own: true, colors });
    rememberLayout("own-profile", frame, 10);
  }

  const profilePager = "profile-tab-pages";
  let profileSelection = null;
  let profileViewport = null;

  function horizontalInsets(node, column) {
    let width = 0;
    for (let n = node; n && n.id !== column.id; n = parent(n)) {
      const m = original(n)?.margin, up = parent(n);
      width += (m?.[0] || 0) + (m?.[2] || 0);
      if (up && up.id !== column.id) {
        const pad = original(up)?.padding;
        width += (pad?.[0] || 0) + (pad?.[2] || 0);
      }
    }
    return width;
  }

  function profileRailWidth(pager, parts) {
    if (profileViewport?.id !== pager.id || profileViewport.parent !== pager.parent) return "fill";
    return Math.max(1, profileViewport.width + horizontalInsets(pager, parts.column) - horizontalInsets(parts.rail, parts.column));
  }
  const profileFaces = new Map();

  function profileTabs(pager) {
    const frame = parent(pager), column = parent(frame);
    if (!frame || !column) return null;
    const container = children(column)[column.children.indexOf(frame.id) - 1];
    let rail = container;
    // Same rail and trailing animated underline as the client's profile tab API.
    for (let depth = 0; rail && depth < 4; depth++) rail = ui.node(rail.children[0]);
    if (!rail) return null;
    const entries = children(rail), indicator = entries.pop();
    if (!indicator || interactive(indicator) || entries.length < 2 ||
        !entries.every(n => actionLabel(n) && (actionIn(n) || original(n)?.role === "tab"))) return null;
    return { column, container, rail, entries, indicator };
  }

  function neutralSurface(color) {
    const rgb = [color >>> 16 & 255, color >>> 8 & 255, color & 255];
    return Math.max(...rgb) - Math.min(...rgb) <= 18;
  }

  function profileSheet(column) {
    for (let n = column, d = 0; n && n.id !== ui.root() && d < 12; n = parent(n), d++) {
      if (n.accessibilityId === "profile-sheet" || kindOf(n) === "sheet" || n.id === column.sheet) return n;
    }
    return column;
  }

  function profileFill(shape) {
    return shape?.fill ?? shape?.background ?? shape?.bg;
  }

  function profileInk(color) {
    const linear = shift => {
      const s = ((color >>> shift) & 255) / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const luma = 0.2126 * linear(16) + 0.7152 * linear(8) + 0.0722 * linear(0);
    return luma > 0.179 ? 0xff000000 : 0xffffffff;
  }

  function profileColors(parts, actions, sheet) {
    const primary = actions && original(actionIn(ui.node(actions.children[0])));
    let base, accent, canvas, gradient = false;
    const read = shape => {
      const color = profileFill(shape);
      if (shape?.gradient) gradient = true;
      if (shape?.gradientColors) {
        [base, accent] = shape.gradientColors;
      } else if ((color >>> 24) >= 220) {
        canvas ??= color;
        if (!shape.brandFill && !neutralSurface(color)) base ??= color;
      }
    };
    for (let n = parts.column; n && n.id !== ui.root(); n = parent(n)) {
      read(original(n));
      // Some shells put the gradient in a standalone layer behind their
      // scrolling body. A banner inside the header belongs to a separate row.
      const backdrop = children(n).find(c => !interactive(c) && !c.children.length && original(c)?.gradient);
      if (backdrop) read(original(backdrop));
      if (n.id === sheet.id) break;
    }
    if (accent == null && primary && !primary.brandFill) read(primary);
    // The compact friend sheet uses two ordinary actions and can expose
    // the profile accent only on its banner.
    if (base == null && !actions) {
      const bannerId = ui.findDown(sheet.id, "profile-banner", 10);
      const banner = bannerId != null ? ui.node(bannerId) : descendants(sheet, 7, 90).find(n => {
        const shape = original(n), fill = profileFill(shape);
        return shellNode(n) && !interactive(n) && shape?.height >= 80 && shape.height <= 240 &&
          (fill >>> 24) >= 220 && !neutralSurface(fill);
      });
      if (banner) {
        read(original(banner));
        if (base == null) read(original(parent(banner)));
      }
    }
    const indicator = original(parts.indicator), mark = profileFill(indicator);
    if (base == null && gradient) base = canvas ?? mark;
    if (base == null) return null;
    accent ??= (mark >>> 24) >= 220 && !indicator.brandFill && !neutralSurface(mark) ? mark : base;
    const track = mix(canvas ?? base, base, 0.28);
    const rail = mix(track, profileInk(accent), 0.16);
    return { track: rail, accent, onAccent: profileInk(accent), ink: profileInk(rail) };
  }

  function paintProfileIdentity(sheet, canvas) {
    const nameId = ui.findDown(sheet.id, "profile-name", 12);
    // Some compact headers expose only their display-name and handle rows.
    const name = nameId != null ? ui.node(nameId) : descendants(sheet, 8, 100).find(n => {
      const [heading, handle] = children(n);
      return shellNode(n) && !original(n)?.horizontal && !interactive(n) &&
        heading && handle && (kindOf(heading) === "text" || original(heading)?.role === "header") &&
        original(handle)?.horizontal && children(handle).some(c => kindOf(c) === "text");
    });
    if (!name) return;
    // The full-width background can sit above the name node, beside the
    // pager. Visit only its ancestors, leaving the badges and banner intact.
    for (let n = name; n && n.id !== sheet.id; n = parent(n)) {
      const shape = original(n), color = profileFill(shape);
      if (["view","stack","scroll"].includes(kindOf(n)) && !shape?.gradient &&
          (color >>> 24) >= 220 && neutralSurface(color)) ui.update(n.id, canvas);
    }
  }

  function paintProfilePage(pager, column, sheet) {
    // The sheet also contains an avatar and a separately painted banner.
    // Only follow the body path up to its owning sheet and the pages below it.
    const canvas = { background: palette.canvas, bg: 0, blur: null };
    paintProfileIdentity(sheet, canvas);
    let boundary = column.sheet;
    for (let n = column, d = 0; boundary == null && n && d < 8; n = parent(n), d++) {
      if (n.accessibilityId === "profile-sheet" || kindOf(n) === "sheet") boundary = n.id;
    }
    for (let n = column, d = 0; n && d < 8 && n.id !== ui.root(); n = parent(n), d++) {
      const kind = kindOf(n);
      if (n.accessibilityId === "profile-sheet" || kind === "sheet") {
        const color = original(n)?.fill;
        if (color != null && neutralSurface(color)) ui.update(n.id, canvas);
        break;
      }
      if (d && (n.sheet !== column.sheet || !["stack","view","scroll","list"].includes(kind))) break;
      const originalColor = original(n)?.fill;
      if (!d || (originalColor != null && neutralSurface(originalColor))) ui.update(n.id, canvas);
      if (boundary == null || n.id === boundary) break;
    }
    const pages = children(ui.node(pager.children[0]));
    for (const page of pages) {
      ui.update(page.id, canvas);
      const work = [[page, 0, palette.canvas]];
      for (let i = 0; i < work.length && i < 180; i++) {
        const [n, depth, backing] = work[i], shape = original(n);
        if (!shape || depth > 10 || shape.gradient || !["stack","view","list","scroll"].includes(kindOf(n))) continue;
        const color = shape.fill ?? shape.background;
        let background = backing;
        if (n.id !== page.id && (color >>> 24) >= 220 && neutralSurface(color)) {
          if (shape.topLeft > 2 || shape.topRight > 2 || interactive(n)) background = palette.row;
          ui.update(n.id, { background, bg: 0, blur: null });
        }
        for (const c of children(n)) work.push([c, depth + 1, background]);
      }
    }
  }

  function clearProfileFace(slot = "sheet") {
    profileFaces.get(slot)?.remove();
    profileFaces.delete(slot);
  }

  // The native fill can still be painted after the button's props change.
  // Put a non-interactive face over it, below the native icon and text.
  // The personal page stays mounted while another person's sheet is open.
  function profileButtonFace(slot, button, label, color, radius) {
    if (!ui.mount || !label) return;
    const branch = childOf(label, button.id);
    if (!branch) return;
    const old = profileFaces.get(slot);
    if (old?.button === button.id && old.child === branch.id && old.color === color &&
        old.radius === radius && (!old.remove.isMounted || old.remove.isMounted())) return;
    clearProfileFace(slot);
    const remove = ui.mount(button.id, switchFace({ width: "fill", height: "fill", radius, background: color }),
      { before: "start" });
    profileFaces.set(slot, { button: button.id, child: branch.id, color, radius, remove });
  }

  function profileButton(button) {
    const label = actionLabel(button), radius = original(button)?.topLeft || 8;
    paintButton(button, palette.accent, palette.onAccent, label);
    profileButtonFace("sheet", button, label, palette.accent, radius);
  }

  function paintProfile(pager, index) {
    if (recordLayouts) {
      const frame = parent(pager), column = parent(frame);
      const before = column && children(column)[column.children.indexOf(frame.id) - 1];
      if (before) rememberLayout("profile-tabs", before, 9);
    }
    const parts = profileTabs(pager);
    const actions = parts && findProfileActions(parts.container);
    if (!parts) {
      if (profileSelection?.pager === pager?.id) { clearProfileFace(); profileSelection = null; }
      return;
    }
    const sheet = profileSheet(parts.column), custom = profileColors(parts, actions, sheet);
    const colors = custom ?? { ...palette, track: conversation.control };
    const { rail, entries, indicator } = parts;
    clearTabFades(rail);
    let active = entries.findIndex(n => original(n)?.selected === true || n.checked === true);
    if (Number.isInteger(index) && index >= 0 && index < entries.length) active = index;
    else if (active < 0) active = profileSelection?.pager === pager.id && profileSelection.first === entries[0].id ? profileSelection.index : 0;
    profileSelection = { pager: pager.id, first: entries[0].id, index: active };
    if (custom) clearProfileFace();
    else paintProfilePage(pager, parts.column, sheet);
    const strip = parent(rail), stripParent = parent(strip);
    const seam = stripParent && children(stripParent).find(n => n.id !== strip.id && divider(n));
    if (seam) ui.update(seam.id, { opacity: 0, height: 0, minHeight: 0, margin: 0 });
    // A stock profile is a scroll strip with tabs sized to their labels.
    // Two destinations fit in a single segmented control like Social settings.
    const pair = entries.length === 2;
    const railWidth = pair ? profileRailWidth(pager, parts) : null;
    const slotWidth = typeof railWidth === "number" ? Math.max(1, (railWidth - 8) / 2) : null;
    ui.update(rail.id, { ...segmentTrack(), background: colors.track, ...(pair && {
      width: railWidth, minWidth: slotWidth == null ? 0 : railWidth, minHeight: 44, padding: [4, 4, 4, 4], gap: 0, margin: 0
    }) });
    suppressDecoration(indicator);
    entries.forEach((tab, i) => {
      const selected = active === i, ink = selected ? colors.onAccent : colors.ink;
      const inset = original(tab)?.padding;
      ui.update(tab.id, { ...roundBacking(999), background: selected ? colors.accent : 0,
        minHeight: 36, padding: [inset?.[0] || 0, 0, inset?.[2] || 0, 0], align: "center", justify: "center",
        ...(pair && { width: slotWidth ?? "wrap", flex: slotWidth == null ? 1 : 0, minWidth: slotWidth ?? 0, margin: 0, padding: 0 }) });
      const label = actionLabel(tab);
      for (let n = parent(label); n && n.id !== tab.id; n = parent(n))
        ui.update(n.id, { ...plainSurface, padding: 0, align: "center", justify: "center", gravity: "center" });
      ui.update(label.id, { worklet: null, color: ink, textAlign: "center", gravity: "center" });
    });

    if (actions && !custom) {
      rememberLayout("profile-actions", actions, 7);
      const [button, ...shortcuts] = children(actions).map(actionIn);
      profileButton(button);
      for (const action of shortcuts) paintButton(action, conversation.control, palette.ink);
    }
  }

  function findProfileActions(container) {
    // The profile actions precede the pager. Match the labelled primary
    // action followed by the message/call shortcuts within that sheet only.
    for (let branch = container, d = 0; d < 7 && branch; branch = parent(branch), d++) {
      const host = parent(branch);
      if (!host || host.id === ui.root()) break;
      for (const sibling of children(host).slice(0, host.children.indexOf(branch.id))) {
        const row = descendants(sibling, 5, 70).find(n => {
          if (!original(n)?.horizontal || n.children.length !== 3) return false;
          const actions = children(n).map(actionIn);
          return actions.every(Boolean) && actionLabel(actions[0]) &&
            actions.slice(1).every(a => !actionLabel(a) && descendants(a, 3, 8).some(c => kindOf(c) === "image"));
        });
        if (!row) continue;
        return row;
      }
      if (host.accessibilityId === "profile-sheet") break;
    }
  }

  function refreshTabs(tab, pressed = false) {
    for (const id of ui.find(profilePager)) {
      const pager = ui.node(id), parts = profileTabs(pager);
      if (!parts) continue;
      const index = parts.entries.findIndex(n => n.id === tab?.id || childOf(tab, n.id));
      if (index >= 0) { paintProfile(pager, pressed ? index : undefined); return; }
    }
    forLive("social-tabs", paintTabs);
  }

  function detailWidgets(list, route) {
    if (!route.startsWith("settings-phoenix")) rememberLayout(/connect|linked/.test(route) ? "connections" :
      /content|social/.test(route) ? "content" : /privacy|data/.test(route) ? "privacy" : "settings", list);
    const work = [[list, 0]], connection = /connect|linked|authorized/.test(route);
    if (/content|social/.test(route)) {
      forLive("social-tabs", paintTabs);
      const first = ui.node(list.children[0]);
      if (first && (list.accessibilityId === "social-pages" || children(list).some(n => n.accessibilityId === "social-pager" || kindOf(n) === "other"))) paintTabs(first);
    }
    const painted = new Set();
    for (let budget = 700; work.length && budget > 0; budget--) {
      const [node, depth] = work.pop();
      if (depth > 17 || !node.children.length || node.accessibilityId === searchId) continue;
      if (isSocialTab(node)) continue;
      if (radioGroup(node) || preferenceGroup(node) || privacyRows(node)) continue;
      const toggle = switchParts(node);
      if (toggle && !painted.has(toggle.track.id)) {
        painted.add(toggle.track.id);
        ui.update(node.id, { background: palette.row });
        tintSettingsRow(node);
        tintSwitch(node,toggle);
        if (connection) {
          let block = parent(node);
          for (let n = 0; n < 3 && shellNode(block) && block.id !== list.id; n++, block = parent(block)) {
            const siblings = children(block);
            if (siblings.length > 8 || !siblings.some(s => s.id !== node.id && switchParts(s))) continue;
            ui.update(block.id, { background: palette.row, radius: corners.outer });
            const card = parent(block);
            if (shellNode(card) && card.id !== list.id && card.children.length >= 2 && card.children.length <= 4 &&
                card.children[0] !== block.id) {
              ui.update(card.id, { background: palette.row, radius: corners.outer });
              const head = ui.node(card.children[0]);
              if (shellNode(head)) ui.update(head.id, { background: palette.sheet });
            }
            break;
          }
        }
        continue;
      }
      for (const n of children(node)) if (n.children.length &&
          !["image","text","markup","input","sheet","modal","navigator"].includes(kindOf(n))) work.push([n, depth + 1]);
    }
  }

  function paintSettingsChrome(scroll) {
    const body = parent(scroll);
    if (!shellNode(body) || body.children.length !== 4 || body.children[2] !== scroll.id) return;
    const [inset, line, ,header] = children(body);
    if (!shellNode(header) || !header.children.length || !inset || inset.children.length || !line || line.children.length) return;
    for (const n of [body, inset, line, header]) ui.update(n.id, { background: palette.canvas });
  }

  // Channel settings uses a centred toolbar without a settings-*-title
  // anchor. Limit the fallback to the navigation row beside the edit form.
  const channelSettings = ["channel.settings.name", "channel-topic", "channel-settings"];
  function channelSettingsChrome(anchor) {
    let scroll = anchor;
    if (anchor.accessibilityId === "channel-settings") {
      const field = ui.findDown?.(anchor.id, "channel.settings.name", 10) ??
        ui.findDown?.(anchor.id, "channel-topic", 10);
      if (field == null) return;
      scroll = ui.node(field);
    }
    for (let i = 0; scroll && i < 10 && !["scroll", "list"].includes(kindOf(scroll)); i++) scroll = parent(scroll);
    if (!scroll || !["scroll", "list"].includes(kindOf(scroll))) return;
    paintSettingsChrome(scroll);
    for (let branch = scroll, i = 0; i < 5; i++) {
      const body = parent(branch);
      if (!shellNode(body) || body.children.length > 6) return;
      for (const header of children(body)) {
        if (header.id === branch.id || !shellNode(header) || !header.children.length) continue;
        const parts = descendants(header, 6, 38);
        if (parts.some(n => ["scroll", "list", "navigator", "input"].includes(kindOf(n))) ||
            !parts.some(n => kindOf(n) === "text") ||
            !(parts.some(n => n.accessibilityId === "nav.back") ||
              (parts.some(n => kindOf(n) === "image") && parts.some(interactive) &&
                parts.some(n => original(n)?.horizontal && n.children.length >= 3)))) continue;
        rememberLayout("channel-settings", body, 6);
        ui.update(body.id, { background: palette.canvas });
        // Preserve the back button, save state, and title typography.
        const layers = [header];
        for (const n of layers) {
          if (!shellNode(n) || interactive(n) || n.accessibilityId === "nav.back") continue;
          if (n.id === header.id || original(n)?.opaque || original(n)?.backplate)
            ui.update(n.id, { ...clearBacking(), background: n.id === header.id ? palette.canvas : 0 });
          layers.push(...children(n));
        }
        return;
      }
      branch = body;
    }
  }

  function settingsFromTitle(title) {
    if (!/^settings[-.].+[-.]title$/.test(title.accessibilityId || "")) return;
    applyNativePalette();
    ui.update(title.id, { color: palette.ink });
    let header = parent(title);
    for (let depth = 0; depth < 5 && shellNode(header); depth++, header = parent(header)) {
      const body = parent(header);
      if (!shellNode(body) || body.children.length < 2 || body.children.length > 6) continue;
      const siblings = children(body).filter(n => n.id !== header.id);
      const scroll = siblings.find(n => ["scroll","list"].includes(kindOf(n))) ||
        siblings.flatMap(n => descendants(n,3,18)).find(n => ["scroll","list"].includes(kindOf(n))) ||
        (body.children.length === 4 && body.children[3] === header.id ? ui.node(body.children[2]) : null);
      if (!scroll || !scroll.children.length || (scroll.kind && !["scroll","list"].includes(scroll.kind))) continue;
      const list = scroll.children.length === 1 ? ui.node(scroll.children[0]) : scroll;
      if (list) {
        if (detailLists.size > 48) detailLists.clear();
        detailLists.set(list.id, title.accessibilityId);
        paintSettingsList(list);
      }
      return;
    }
  }

  function paintSettingsList(list) {
    lastSettings = list.id;
    lastSweep = Date.now();
    ui.update(list.id, { background: palette.canvas, gap: 18 });
    const scroll = parent(list);
    if (scroll && scroll.id !== ui.root() && scroll.children.length === 1 &&
        (scroll.kind == null || scroll.kind === "scroll")) {
      ui.update(scroll.id, { background: palette.canvas });
      paintSettingsChrome(scroll);
    }
    for (const id of list.children) styleSection(ui.node(id));
    if (detailLists.has(list.id)) {
      removeSkins(false);
      detailWidgets(list, detailLists.get(list.id));
    }
  }

  // A localized settings page can mount its search box before its named rows.
  // Only accept a sibling section with a heading and multiple settings rows.
  function settingsFromSearch(input) {
    styleSearch(input);
    let branch = input;
    for (let depth = 0; depth < 8; depth++) {
      const host = parent(branch);
      if (!host || host.id === ui.root() || host.kind === "navigator") return;
      const confirmed = host.children.some(id => {
        const section = id !== branch.id && ui.node(id);
        if (!section || section.children.length !== 2) return false;
        const header = ui.node(section.children[0]), group = ui.node(section.children[1]);
        return header && !header.children.length && (!header.kind || header.kind === "text")
          && group && group.children.filter(kid => settingsRow(ui.node(kid))).length >= 2;
      });
      if (confirmed) { paintSettingsList(host); return; }
      branch = host;
    }
  }

  function styleSettings(anchor, force = false) {
    // Same anchor chain used by Sunbird to place its own entry on the Discord
    // settings home screen: settings row > group > section > list.
    const group = parent(anchor), section = parent(group), list = parent(section);
    if (!group) return;
    if (!list || list.id === ui.root() || !section.children.includes(group.id)) {
      styleGroup(group, settingsRow);
      return;
    }
    const now = Date.now();
    if (force || lastSettings !== list.id || now - lastSweep >= 400) {
      paintSettingsList(list);
    } else {
      styleSection(section);
    }
  }

  function preferenceSection(anchor) {
    let list=anchor;
    for(let i=0; list && i<10; list=parent(list),i++) {
      if (!["scroll","list"].includes(kindOf(list))) continue;
      const content=list.children.length===1 ? ui.node(list.children[0]) : list;
      if (content) detailWidgets(content, anchor.accessibilityId.startsWith("privacy-") ? "privacy" : "content-social");
      return;
    }
  }

  function detailRow(node) {
    if (node.children.length === 1 && settingsRow(node)) styleSettings(node);
    if ((node.accessibilityId || "").startsWith("account-")) {
      for (let n=node,d=0; n && d<7; n=parent(n),d++) if (preferenceGroup(n)) break;
    }
  }

  function styleMenu(node) {
    if (["message.actions.edit", "message.actions.delete", "message.actions.reply"].includes(node.accessibilityId)) {
      if (menuTargets.size > 120) menuTargets.clear();
      const pending = [node];
      for (let i = 0; pending.length && i < 16; i++) {
        const item = pending.pop();
        menuTargets.set(item.id, node.accessibilityId);
        pending.push(...children(item));
      }
    }
    if (reaction(node.accessibilityId)) {
      // This is a horizontal strip of standalone buttons, outside the grouped actions.
      ui.update(node.id, { background: conversation.control, activeBackground: palette.pressed, radius: 999,
        radiusTopLeft: 999, radiusTopRight: 999, radiusBottomLeft: 999, radiusBottomRight: 999 });
    } else if (node.accessibilityId === menuRoot) {
      const id = node.kind === "sheet" ? node.id : node.sheet;
      if (id != null) ui.update(id, {
        background: conversation.menu, radiusTopLeft: 24, radiusTopRight: 24,
        handleColor: palette.handle, scrimColor: 0x99000000,
      });
      // The sheet and the scrollable action content are separate surfaces on 357200.
      ui.update(node.id, { background: conversation.menu, borderWidth: 0 });
      const actions = ui.node(node.children[node.children.length - 1]);
      if (actions && children(actions).some(group => children(group).some(action))) {
        ui.update(actions.id, { background: conversation.menu });
      }
      // On 357200 the hint follows the quick reactions inside the first section.
      let top = ui.node(node.children[0]);
      while (top && top.children.length === 1) top = ui.node(top.children[0]);
      if (top?.children.length === 2) {
        const [strip, hint] = children(top);
        const parts = children(hint), edit = parts.at(-1);
        if (parts.length === 3 && contains(strip, n => reaction(n.accessibilityId || ""), 3) &&
            edit && !edit.children.length && (edit.kind || original(edit)?.kind) === "text") {
          ui.update(edit.id, { color: palette.accent });
        }
      }
      paintMenuGroups(node);
      rememberLayout("message-menu", node);
      // A menu can open without a list event carrying a message ID.
      const source = contextSource();
      if (source) {
        pickedMessage = source.message;
        rememberLayout("selected-message", source.row, 10);
      }
    } else {
      const root = menuAncestor(node);
      if (!root) return;
      let row = node;
      for (let depth = 0; depth < 3; depth++) {
        const wrap = parent(row);
        if (!shellNode(wrap) || wrap.id === root.id || wrap.children.length !== 1 || wrap.accessibilityId) break;
        const group = parent(wrap);
        if (!group || !children(group).some(n => n.id !== wrap.id && (action(n) || divider(n)))) break;
        row = wrap;
      }
      const group = parent(row);
      if (group && group.id !== root.id) styleGroup(group, menuRow);
    }
  }

  function sidebarRow(node) {
    return /^(?:navigation\.(?:channel:|category:|server:|messages$|add_server$)|dm\.row:)/.test(node.accessibilityId || "");
  }

  const dmHeaders = new Map();
  function styleSidebar(node) {
    if (node.accessibilityId?.startsWith("dm.row:") && node.list != null &&
        Date.now() - (dmHeaders.get(node.list) || 0) > 500) {
      if (dmHeaders.size > 30) dmHeaders.clear();
      dmHeaders.set(node.list,Date.now()); dmActions(node);
    }
    const content = /^(?:navigation\.(?:channel|category):|dm\.row:)/.test(node.accessibilityId || "");
    const viewport = viewportFor(node);
    if (viewport && viewport.id !== ui.root()) {
      if (!content || !seenPanels.has(viewport.id)) {
        ui.update(viewport.id, content ? channelSurface(viewport) : { background: conversation.header });
      }
      if (content) paintChannelPane(viewport);
      return;
    }
    let group = parent(node);
    for (let depth = 0; depth < 4 && shellNode(group); depth++, group = parent(group)) {
      if (group.accessibilityId && !/^navigation\./.test(group.accessibilityId)) break;
      const lanes = children(group);
      if (lanes.filter(n => sidebarRow(n) || (n.children.length === 1 && children(n).some(sidebarRow))).length >= 2) {
        ui.update(group.id, content ? channelSurface(group) : { background: conversation.header });
        if (content) paintChannelPane(group);
        return;
      }
    }
  }

  const dockSlots = ["panels-dock-slot", "main-tabs-screen-dock-slot", "main-tabs-over-stack-dock-slot", "over-stack-dock-slot"];
  const gradients = { gradient: null, backgroundGradient: null, activeBackgroundGradient: null, gradientMask: null, maskGradient: null };
  const plainSurface = { ...flat, ...gradients, backdropBlur: 0 };

  // Preserve overlay transparency. Full-frame hosts may cover both navigation stacks.
  function tintBacking(node, color) {
    const surface = original(node);
    if (node && node.id !== ui.root() && (surface?.opaque || surface?.backplate) && ["view", "stack"].includes(surface.kind)) {
      ui.update(node.id, { ...(surface.opaque ? { background: color } : {}), ...(surface.backplate ? { bg: color } : {}),
        borderWidth: 0, borderColor: 0, bgBorderWidth: 0 });
    }
  }

  const headerEdge = {
    borderWidth: 0, borderColor: 0, bgBorder: 0, bgBorderWidth: 0, hairline: false,
    shadow: null, bgShadow: null, activeShadow: null, shadowOutset: null, elevation: 0, elevationColor: 0,
  };

  const drawerEdge = { ...headerEdge, borderLeft: null, borderSides: null, activeBorderLeft: null,
    activeBorderSides: null, activeBorderWidth: 0, activeBorderColor: 0, focusBorderColor: 0 };
  const squareDrawerTop = { ...drawerEdge, radiusTopLeft: 0, radiusTopRight: 0, bgRadius: 0 };
  const railMarkers = ["navigation.messages", "navigation.add_server", { prefix: "navigation.server:" }];

  function railBranch(n) {
    return serverRail(n) || railMarkers.some(match => ui.findDown?.(n.id, match, 7) != null);
  }

  // A separator may be an extra painted view between the two columns or a
  // clipped outline above them in a stack. Leave named content, controls,
  // thumbnails and the sidebar's own list separators alone.
  function clearDrawerRule(node, between, overPanel) {
    const layers = [];
    for (let n = node; n && layers.length < 5;) {
      const info = original(n);
      if (!info || !["view", "stack"].includes(info.kind) || info.pressable || pressable(n) ||
          (n.accessibilityId && !dividerName.test(n.accessibilityId)) || n.children.length > 1) return;
      layers.push(n);
      if (!n.children.length) {
        const named = layers.some(c => dividerName.test(c.accessibilityId || ""));
        const hairline = layers.some(c => { const h = original(c).height; return h > 0 && h <= 1; });
        const outline = overPanel && layers.some(c => {
          const f = original(c); return !f.opaque && !f.backplate && (f.topLeft > 0 || f.topRight > 0);
        });
        if (between || named || hairline || outline) {
          for (const c of layers) ui.update(c.id, { ...plainSurface, ...drawerEdge });
        } else if (overPanel) {
          for (const c of layers) ui.update(c.id, drawerEdge);
        }
        return;
      }
      n = ui.node(n.children[0]);
    }
  }

  function clearRailEdge(rail) {
    let n = rail;
    // Follow the outer rail shell to the server viewport. The small rule
    // under the DM shortcut lives inside that viewport and stays untouched.
    for (let depth = 0; n && depth < 5; depth++) {
      const f = original(n);
      if (serverRail(n) || !f || f.pressable || !["view", "stack", "list", "scroll"].includes(f.kind)) return;
      ui.update(n.id, drawerEdge);
      if (f.kind === "list" || f.kind === "scroll") return;
      const parts = children(n), inner = parts.find(railBranch);
      if (!inner) return;
      for (const c of parts) if (c.id !== inner.id && (f.horizontal || f.kind === "stack")) {
        clearDrawerRule(c, f.horizontal, f.kind === "stack");
      }
      n = inner;
    }
  }

  function clearDrawerEdges(start) {
    let branch = start, split = false;
    for (let depth = 0; branch && depth < 12; depth++) {
      const frame = parent(branch), f = original(frame);
      if (!frame || frame.id === ui.root() || frame.sheet != null || f?.pressable ||
          !["view", "stack"].includes(f?.kind) || frame.children.length > 10) break;
      const parts = children(frame), at = frame.children.indexOf(branch.id);
      const rail = !split && (f.horizontal || f.kind === "stack")
        ? parts.findIndex((n, i) => i !== at && railBranch(n)) : -1;
      if (rail >= 0) {
        split = true;
        clearRailEdge(parts[rail]);
        ui.update(branch.id, squareDrawerTop);
        tintBacking(frame, conversation.header);
      }
      if (!split) {
        const margin = original(branch)?.margin;
        // A one-pixel gutter can expose the frame's original gray fill even
        // after its border is cleared. Keep the native layout and color the gutter.
        if ([f.padding, margin].some(edges => edges && [edges[0], edges[1]].some(v => v > 0 && v <= 1))) {
          tintBacking(frame, conversation.header);
        }
        ui.update(frame.id, squareDrawerTop);
      } else ui.update(frame.id, drawerEdge);
      for (let i = 0; i < parts.length; i++) {
        if (i === at || i === rail) continue;
        clearDrawerRule(parts[i], rail >= 0 && i > Math.min(rail, at) && i < Math.max(rail, at), f.kind === "stack" && i > at);
      }
      if (frame.accessibilityId === "home-shell" || frame.accessibilityId === "main-tabs") break;
      branch = frame;
    }
  }

  function stripHeaderEdge(node) {
    const info = original(node);
    if (node && node.id !== ui.root() && ["view", "stack"].includes(info?.kind)) ui.update(node.id, headerEdge);
  }

  function clearGradient(node) {
    if (!node || node.id === ui.root()) return;
    if (original(node)?.gradient || node.accessibilityId === "main-frame-gradient") ui.update(node.id, gradients);
  }

  // Both the pinned header and the first scrolling row end in a one-dp
  // rule. The list itself starts above the scrolling copy of the toolbar.
  function guildSeam(node) {
    if (!node || node.children.length || node.accessibilityId) return false;
    const shape = original(node);
    if (shape?.kind !== "view" || shape.pressable || !(shape.height > 0 && shape.height <= 1)) return false;
    const header = parent(node);
    if (!header || header.children.length !== 3 || header.children[2] !== node.id) return false;
    const [title, actions] = children(header);
    return title?.accessibilityId === "guild.menu" && original(actions)?.horizontal && actions.children.length >= 2;
  }

  function guildHeaderEdge(title) {
    const id = title?.accessibilityId === "guild.menu" ? parent(title)?.children[2] : null;
    const edge = id == null ? null : ui.node(id);
    return guildSeam(edge) ? edge : null;
  }

  const categoryInsets = new Map();
  function restoreCategory(listId) {
    const previous = categoryInsets.get(listId);
    if (!previous) return;
    for (const [id, keys] of previous) {
      const node = ui.node(id);
      if (!node) continue;
      const source = original(node);
      ui.update(id, Object.fromEntries(keys.map(key => [key, source?.[key] || 0])));
    }
    categoryInsets.delete(listId);
  }

  function compactFirstCategory(list) {
    const [header, row] = list.children.slice(0, 2).map(id => ui.node(id));
    // The first visible row of a recycled list need not be the first category.
    const afterToolbar = header && ui.findDown?.(header.id, "guild.menu", 4) != null;
    const path = [];
    if (afterToolbar) {
      let n = row;
      while (n && path.length < 5 && shellNode(n)) {
        path.push(n);
        const name = n.accessibilityId || "";
        if (name.startsWith("navigation.category:") ||
            (name.startsWith("navigation.channel:") && original(n)?.pressable && original(n)?.horizontal &&
             children(n).some(c => children(c)[0] && kindOf(children(c)[0]) === "text"))) break;
        if (name || n.children.length !== 1) { path.length = 0; break; }
        n = ui.node(n.children[0]);
      }
    }
    const target = path[path.length - 1];
    if (!/^navigation\.(?:category|channel):/.test(target?.accessibilityId || "")) path.length = 0;
    const edits = new Map();
    let budget = 12;
    for (const n of path) {
      const info = original(n), props = {};
      for (const key of ["margin", "padding"]) {
        const edges = info?.[key];
        if (!edges || edges[1] <= 2 || budget <= 0) continue;
        const trim = Math.min(edges[1] - 2, budget);
        props[key] = [edges[0], edges[1] - trim, edges[2], edges[3]];
        budget -= trim;
      }
      if (Object.keys(props).length) edits.set(n.id, props);
    }
    if (path.length) {
      const first = path[0], props = edits.get(first.id) || {};
      const [left, top, right, bottom] = props.margin || original(first)?.margin || [0, 0, 0, 0];
      props.margin = [left, top + 2, right, bottom];
      // RecyclerView owns the outer row's placement. Reserve the additional
      // space inside its content so the first category moves below the arc.
      const pad = props.padding || original(first)?.padding || [0, 0, 0, 0];
      props.padding = [pad[0], pad[1] + 6, pad[2], pad[3]];
      edits.set(first.id, props);
    }
    const previous = categoryInsets.get(list.id);
    if (previous) {
      for (const [id, keys] of previous) {
        const missing = keys.filter(key => !edits.get(id)?.[key]);
        const node = missing.length && ui.node(id);
        if (node) ui.update(id, Object.fromEntries(missing.map(key => [key, original(node)?.[key] || 0])));
      }
    }
    if (!edits.size) { categoryInsets.delete(list.id); return; }
    categoryInsets.set(list.id, [...edits].map(([id, props]) => [id, Object.keys(props)]));
    for (const [id, props] of edits) ui.update(id, props);
  }

  function paintGuildSeam(title) {
    const edge = guildHeaderEdge(title);
    if (!edge) return;
    const header = parent(title);
    const insets = original(header)?.padding || [0, 0, 0, 0];
    const actions = ui.node(header.children[1]);
    ui.update(header.id, { ...plainSurface, ...squareDrawerTop, blur: null,
      padding: [0, insets[1], 0, 0], background: conversation.header });
    for (const control of [title, actions]) {
      const m = original(control)?.margin || [0, 0, 0, 0];
      const bottom = control.id === title.id ? m[3] : Math.min(4, m[3] + insets[3]);
      ui.update(control.id, { margin: [m[0] + insets[0], m[1], m[2] + insets[2], bottom] });
    }
    markSurface(header, "seam", title.id);
    markSurface(actions, "seam-actions", actions.children[0]);
    if (ui.androidControlSurfaces) {
      ui.update(edge.id, { ...plainSurface, ...drawerEdge, blur: null, gone: true,
        minHeight: 0, height: 0, margin: 0, padding: 0, opacity: 0, pointerEvents: "none" });
    } else {
      ui.update(edge.id, { ...plainSurface, ...barRadii(26, 0), width: "fill", height: 26,
        margin: 0, background: conversation.body, pointerEvents: "none" });
    }
  }

  function clearEdge(node, atSeam = false, depth = 0) {
    if (!node || node.id === ui.root() || depth > 3 || guildSeam(node)) return;
    const info = original(node);
    if (info?.pressable || pressable(node) || (info && !["view", "stack"].includes(info.kind))) return;
    // A device-pixel hairline need not have a numeric height in the mirror.
    // At the header/list seam a passive, empty view can drop its paint while
    // keeping the space the host reserved for it.
    const isLine = dividerName.test(node.accessibilityId || "") || (!node.accessibilityId &&
      (info?.height > 0 && info.height <= 2 || atSeam && info?.kind === "view" && info.height == null && !node.children.length));
    if (node.children.length > 1) return;
    if (isLine) ui.update(node.id, { ...plainSurface, ...headerEdge });
    if (node.children.length === 1 && (isLine || !node.accessibilityId)) {
      clearEdge(ui.node(node.children[0]), atSeam, depth + 1);
    }
  }

  // Device insets can be padding on the right drawer, or a separate, wrapped
  // spacer above it. Only bounded, passive spacer branches get a new fill.
  function tintTopSpacer(node, depth = 0) {
    if (!node || depth > 3 || node.accessibilityId || node.children.length > 1) return;
    const info = original(node);
    if (!info || !["view", "stack"].includes(info.kind) || info.pressable) return;
    if (node.children.length) {
      const child = ui.node(node.children[0]);
      if (!child || child.accessibilityId || !["view", "stack"].includes(original(child)?.kind)) return;
      tintTopSpacer(child, depth + 1);
    }
    if (info.height > 2 && info.height <= 80) {
      ui.update(node.id, { ...headerEdge, background: conversation.header, ...(info.backplate ? { bg: conversation.header } : {}) });
    } else if (info.height == null) tintBacking(node, conversation.header);
  }

  function serverRail(node) {
    return /^(?:navigation\.(?:server:|messages$|add_server$))/.test(node.accessibilityId || "");
  }

  function drawerBacking(pane) {
    let branch = pane;
    for (let i = 0; branch && branch.id !== ui.root() && i < 10; i++) {
      const info = original(branch);
      if (!info || !["view", "stack"].includes(info.kind) || info.pressable || branch.sheet != null) break;
      tintBacking(branch, conversation.header);
      stripHeaderEdge(branch);
      const namedColumn = branch.accessibilityId === channelPanel;
      if (namedColumn) ui.update(branch.id, { ...headerEdge, background: conversation.header, ...(info.backplate ? { bg: conversation.header } : {}) });
      const frame = parent(branch);
      if (!frame || frame.id === ui.root() || frame.children.length > 8) break;
      const at = frame.children.indexOf(branch.id);
      const leading = children(frame).slice(0, at);
      if (original(frame)?.horizontal && leading.some(railBranch)) {
        // This is the right-hand column whose top padding shows through the OS bar.
        ui.update(branch.id, { ...headerEdge, background: conversation.header, ...(info.backplate ? { bg: conversation.header } : {}) });
        break;
      }
      if (original(frame)?.horizontal || /^(?:main-tabs|home-shell)$/.test(frame.accessibilityId || "")) break;
      for (const n of leading) tintTopSpacer(n);
      branch = frame;
    }
  }

  function toolbarRow(node, info = original(node)) {
    if (!info?.horizontal || info.pressable || node.children.length < 2 || node.children.length > 7) return false;
    return children(node).filter(n => contains(n, x => original(x)?.pressable ||
      ["search.entry", "guild.menu", "guild-search"].includes(x.accessibilityId), 3)).length >= 2;
  }

  // Some headers expose only localized control labels. Look among siblings
  // of the viewport for a compact strip of controls, never in the list rows.
  function adjacentToolbar(list, guild = false) {
    let lane = list;
    for (let depth = 0; depth < 5; depth++) {
      const frame = parent(lane);
      if (!frame || frame.id === ui.root() || !["view", "stack"].includes(original(frame)?.kind) ||
          frame.children.length > 8) break;
      for (const sibling of children(frame)) {
        if (sibling.id === lane.id || sibling.sheet != null || /dock|composer|bottom|over-stack/i.test(sibling.accessibilityId || "")) continue;
        const queue = [[sibling, 0]];
        for (let i = 0; queue.length && i < 18; i++) {
          const [n, d] = queue.shift(), info = original(n);
          if (!info || !["view", "stack"].includes(info.kind) || n.children.length > 7 || n.list != null ||
              /dock|composer|message\.|navigation\.|settings/i.test(n.accessibilityId || "")) continue;
          if (toolbarRow(n, info) && joinHeaderAndList(n, list, guild)) {
            ui.update(n.id, { ...plainSurface, background: conversation.header });
            return;
          }
          if (d < 2 && !info.pressable) for (const child of children(n)) queue.push([child, d + 1]);
        }
      }
      lane = frame;
    }
  }

  function paintToolbar(anchor) {
    if (!anchor || anchor.sheet != null) return;
    let branch = anchor;
    for (let i = 0; branch && branch.id !== ui.root() && i < 7; i++, branch = parent(branch)) {
      const info = original(branch);
      if (!info || !["view", "stack"].includes(info.kind)) break;
      // A horizontal container with independent control branches owns the full app bar.
      if (!info.pressable) {
        stripHeaderEdge(branch);
        for (const child of children(branch)) clearEdge(child, branch.children[branch.children.length - 1] === child.id);
      }
      if (toolbarRow(branch, info)) {
        ui.update(branch.id, { ...plainSurface, ...headerEdge, background: conversation.header });
        rememberLayout("toolbar", parent(branch) || branch);
        break;
      }
      tintBacking(branch, conversation.header);
    }
  }
  const noLine = { ...plainSurface, height: 0, minHeight: 0, opacity: 0 };

  // The shade is in a shorter, passive sibling behind the entire account
  // row. It is separate from the avatar mat and from the bell press target.
  function clearAccountShade(row) {
    const frame = parent(row);
    if (kindOf(frame) !== "stack" || frame.children.length !== 2 || frame.children[1] !== row.id) return;
    const plate = ui.node(frame.children[0]);
    if (kindOf(plate) !== "stack" || interactive(plate) || plate.children.length !== 1) return;
    const fill = ui.node(plate.children[0]), height = original(plate)?.height;
    if (kindOf(fill) !== "stack" || interactive(fill) || fill.children.length ||
        !(height >= 48 && height <= 64 && height <= original(frame)?.height)) return;
    const surface = original(fill);
    if (!surface?.opaque && !surface?.backplate && !surface?.gradient) return;
    for (const layer of [plate, fill]) ui.update(layer.id, {
      ...clearBacking(), worklet: null, opacity: 0, activeOpacity: 0, pointerEvents: "none",
    });
  }

  function paintUserDock(dock) {
    const queue = [[dock, 0]];
    for (let budget = 75; queue.length && budget > 0; budget--) {
      const [n, depth] = queue.shift();
      if (!shellNode(n) || n.sheet != null || n.list != null || !n.children.length ||
          /^(?:composer|message\.|navigation\.|guild\.|chat-header|search.entry|settings)/.test(n.accessibilityId || "")) continue;
      const parts = children(n);
      if (parts.length > 6 || contains(n, c => ["list", "scroll"].includes(kindOf(c)) || sidebarRow(c), 2)) continue;
      const hasIdentity = c => contains(c, leaf =>
        /avatar|current.user|user.profile|user.status/i.test(leaf.accessibilityId || "") ||
        kindOf(leaf) === "image", 3);
      const end = parts[parts.length - 1];
      if (parts.length >= 2 && original(n)?.horizontal && shellNode(end) &&
          parts.slice(0, -1).some(hasIdentity) && parts.slice(0, -1).some(actionLabel) &&
          contains(end, c => interactive(c) || /notif|inbox|bell/i.test(c.accessibilityId || ""), 3)) {
        clearAccountShade(n);
        const clear = clearBacking();
        // The drawer floats over both columns. Only the row and the actual
        // bell target get a fill, never the square slot around the target.
        ui.update(n.id, { ...roundBacking(30), background: conversation.userBar });
        const bell = descendants(end, 3, 15).find(c => shellNode(c) && interactive(c)) || end;
        for (let c = parent(bell); c && c.id !== n.id; c = parent(c)) ui.update(c.id, clear);
        ui.update(bell.id, { ...roundBacking(22), background: conversation.control });
        let face = bell;
        for (let i = 0; i < 3 && face.children.length === 1; i++) {
          face = ui.node(face.children[0]);
          if (!shellNode(face) || interactive(face) || !contains(face, c => kindOf(c) === "image", 2)) break;
          ui.update(face.id, clear);
        }
        for (const part of parts.slice(0, -1)) {
          if (kindOf(part) === "view" && interactive(part) && actionLabel(part)) ui.update(part.id, clear);
        }
        // Clear only the backing layers on the way to this slot. Keep the
        // avatar, presence, unread badge and their hit areas intact.
        for (let branch = n, i = 0; branch && i < 8; branch = parent(branch), i++) {
          if (branch.id !== n.id) {
            // Blur and a separate bg paint can both be translucent. Testing
            // only opaque fills leaves square grey corners on the outside.
            if (shellNode(branch) && (!interactive(branch) || branch.children.length === 1))
              ui.update(branch.id, clear);
            for (const sibling of children(branch)) {
              if (sibling.children.length || interactive(sibling) || !["stack","view"].includes(kindOf(sibling))) continue;
              const h = original(sibling)?.height;
              ui.update(sibling.id, h > 0 && h <= 64 ? { ...clear, background: conversation.header } : clear);
            }
          }
          if (branch.id === dock.id) break;
        }
        // Some builds put the backdrop around the slot instead of inside it.
        // Never continue up into the frame containing the server and channel lists.
        for (let up = parent(dock), i = 0; shellNode(up) && i < 3; up = parent(up), i++) {
          if (!["stack", "view"].includes(kindOf(up)) || up.children.length !== 1 ||
              up.accessibilityId && !/dock/.test(up.accessibilityId)) break;
          ui.update(up.id, clear);
        }
        rememberLayout("user-dock", parent(n) || dock, 7);
        return true;
      }
      if (depth < 6) for (const child of parts) queue.push([child, depth + 1]);
    }
    return false;
  }

  function clearLabelRules(node) {
    // Date and unread rows may carry their label in a text or accessibility
    // node. Only their two flanking strokes are decorative.
    const parts = children(node);
    if (parts.length !== 3 || !parts[1].children.length && parts[1].kind !== "text" &&
        !parts[1].accessibilityId && parts[1].kind != null) return;
    for (const n of [parts[0], parts[2]]) {
      if (!n.accessibilityId && !n.children.length && !pressable(n) && (!n.kind || n.kind === "view"))
        ui.update(n.id, { ...plainSurface, opacity: 0 });
    }
  }

  function paneSurface(top = 26) {
    return { ...headerEdge, bg: 0, background: conversation.body, ...barRadii(top, 0), clip: true };
  }

  function channelSurface(list, head) {
    // In 357200 row zero is another copy of the guild toolbar. The list's
    // top is above the title. The cap below search owns the visible corners.
    let title = head;
    if (list && title?.accessibilityId !== "guild.menu" && ui.findDown) {
      const id = ui.findDown(list.id, "guild.menu", 4);
      if (id != null) title = ui.node(id);
    }
    if (guildHeaderEdge(title)) return { ...paneSurface(0), ...drawerEdge };
    return paneSurface();
  }

  function childOf(node, ancestorId) {
    for (let depth = 0; node && depth < 12; depth++, node = parent(node)) {
      if (!parent(node)?.children.includes(node.id)) return null;
      if (node.parent === ancestorId) return node;
    }
    return null;
  }

  function joinHeaderAndList(head, list, guild = false) {
    const pane = commonFrame(head, list);
    if (!shellNode(pane) || pane.id === head.id || pane.id === list.id) return false;
    const upper = childOf(head, pane.id), lower = childOf(list, pane.id);
    if (!upper || !lower || upper.id === lower.id) return false;
    const hi = pane.children.indexOf(upper.id), lo = pane.children.indexOf(lower.id);
    if (hi < 0 || lo < 0 || pane.children.length > 10 ||
        (ui.surface && !["view", "stack"].includes(original(pane)?.kind))) return false;
    // Sticky toolbars can follow the list in paint order. Ignore a toolbar on
    // another navigation page that merely shares the outer transition stack.
    if (upper.id !== head.id && contains(upper, n => ["scroll", "list"].includes(original(n)?.kind), 3)) return false;

    if (guild) drawerBacking(pane);
    const frame = original(pane);
    const otherParts = children(pane).filter(n => n.id !== upper.id && n.id !== lower.id);
    const edgeOnly = n => {
      const info = original(n);
      return !n.children.length && !n.accessibilityId && info?.kind === "view" && !info.pressable &&
        info.height > 0 && info.height <= 64;
    };
    // This column owns just the toolbar and its scrolling content. Providing its
    // backing makes the top list corners visible even when the column was transparent.
    const dockOrInset = n => edgeOnly(n) || dockSlots.includes(n.accessibilityId) ||
      contains(n, c => /^(?:current-user-profile|notifications)$/.test(c.accessibilityId || ""), 3);
    const guildColumn = guild && guildHeads.includes(head.accessibilityId) &&
      (!pane.accessibilityId || pane.accessibilityId === channelPanel) && otherParts.every(dockOrInset);
    const toolbarColumn = !pane.accessibilityId && hi < lo && otherParts.every(edgeOnly) &&
      (toolbarRow(upper) || toolbarRow(head));
    if (frame?.kind === "view" && !frame.horizontal && !frame.pressable &&
        (guildColumn || toolbarColumn) && ["list", "scroll"].includes(original(list)?.kind)) {
      ui.update(pane.id, { ...headerEdge, bg: 0, background: conversation.header });
    } else tintBacking(pane, conversation.header);
    for (let n = upper, depth = 0; n && n.id !== head.id && depth < 12; depth++) {
      tintBacking(n, conversation.header);
      stripHeaderEdge(n);
      const next = childOf(head, n.id);
      for (const child of children(n)) if (child.id !== next?.id) {
        clearEdge(child, n.children[n.children.length - 1] === child.id);
        if (!child.children.length && original(child)?.height > 2 && original(child)?.height <= 64) tintBacking(child, conversation.header);
      }
      n = next;
    }
    for (const between of children(pane)) {
      if (between.id === upper.id || between.id === lower.id) continue;
      const index = pane.children.indexOf(between.id);
      clearEdge(between, index > Math.min(hi, lo) && index < Math.max(hi, lo));
      const info = original(between);
      if (!between.children.length && !info?.pressable && ((info?.height > 2 && info.height <= 64) ||
          (info?.height == null && pane.children.indexOf(between.id) < Math.min(hi, lo)))) tintBacking(between, conversation.header);
    }
    // Place the rounded list against the toned panel. Only a single-child
    // wrapper leading to this viewport can receive its clip and corner radii.
    let viewport = list;
    for (let i = 0; i < 4 && viewport.id !== lower.id; i++) {
      const shell = parent(viewport);
      if (!shell || shell.children.length !== 1 || !["view", "stack"].includes(original(shell)?.kind)) break;
      viewport = shell;
    }
    for (let n = viewport, i = 0; n && n.id !== pane.id && i < 12; i++, n = parent(n)) tintBacking(n, conversation.header);
    if (guild && guildHeaderEdge(head)) {
      markSurface(pane, "pane/" + conversation.header.toString(16), lower.id);
    }
    const surface = guild ? channelSurface(list, head) : paneSurface();
    ui.update(viewport.id, surface);
    // A native scroll view can draw its own rectangular background over a
    // rounded wrapper. Keep both surfaces on the same outline.
    for (let n = list, d = 0; n && n.id !== viewport.id && d < 8; n = parent(n), d++) {
      ui.update(n.id, surface);
    }
    rememberLayout("header-and-list", pane);
    return true;
  }

  function viewportFor(anchor) {
    // The owner of row gestures can sit outside both the guild header and
    // the actual scroll view. Only the nearest viewport should clip the list.
    if (typeof ui.surface === "function") {
      for (let n = parent(anchor), i = 0; n && n.id !== ui.root() && i < 12; n = parent(n), i++) {
        if (["list", "scroll"].includes(original(n)?.kind)) return n;
      }
    }
    return anchor.list == null ? null : ui.node(anchor.list);
  }

  function panelViewport(header, panel) {
    // Prefer the viewport in the same column as the guild header. The rail
    // to the left and an open chat to the right have independent scroll views.
    const queue = [[panel, 0]], candidates = [];
    for (let i = 0; queue.length && i < 60; i++) {
      const [n, depth] = queue.shift(), info = original(n);
      if (!info || n.sheet != null || n.id === header.id || /dock|composer/.test(n.accessibilityId || "")) continue;
      if (["list", "scroll"].includes(info.kind)) {
        if (childOf(header, n.id)) continue;
        if (children(n).slice(0, 8).some(row => contains(row, c => serverRail(c) ||
            (c.accessibilityId || "").startsWith(messageMatch.prefix), 3))) continue;
        candidates.push(n);
        continue;
      }
      if (depth < 5 && ["view", "stack"].includes(info.kind) && !info.pressable)
        for (const child of children(n).slice(0, 12)) queue.push([child, depth + 1]);
    }
    return candidates.length === 1 ? candidates[0] : null;
  }

  function styleChannelPanel(panel) {
    if (panel.id === ui.root() || panel.sheet != null) return;
    let header;
    if (typeof ui.findDown === "function") for (const name of guildHeads) {
      const id = ui.findDown(panel.id, name, 8);
      if (id != null) { header = ui.node(id); break; }
    }
    if (!header) return;
    drawerBacking(panel);
    const view = panelViewport(header, panel);
    if (view && joinHeaderAndList(header, view, true)) {
      paintChannelPane(view);
    }
    rememberLayout("drawer", panel);
  }

  function paintChannelPane(list) {
    if (!list || Date.now() - (seenPanels.get(list.id) || 0) < 180) return;
    let head;
    for (const name of guildHeads) {
      head = ui.find(name).map(id => ui.node(id)).find(n => n && joinHeaderAndList(n, list, true));
      if (head) break;
    }
    rememberLayout("channel-viewport", parent(list) || list);
    if (seenPanels.size >= 64) seenPanels.clear();
    seenPanels.set(list.id, Date.now());
    compactFirstCategory(list);
    if (!head) adjacentToolbar(list, true);
    if (head) {
      rememberLayout("channel-pane", commonFrame(head, list));
      paintToolbar(head);
    }
    forLive("guild.menu", paintGuildSeam);
    if (head) clearDrawerEdges(commonFrame(head, list));
    for (const key of dockSlots) forLive(key, paintUserDock);
    let lane = list;
    for (let i = 0; i < 7; i++) {
      const frame = parent(lane);
      if (!frame || frame.id === ui.root() || frame.sheet != null || frame.kind === "navigator") break;
      const parts = children(frame), at = frame.children.indexOf(lane.id);
      if (parts.length <= 7) for (const sibling of parts.slice(at + 1)) {
        clearGradient(sibling);
        if (paintUserDock(sibling)) return;
      }
      lane = frame;
    }
  }

  function paintTopInset(header) {
    if (!header || header.sheet != null || header.list != null) return;
    applyNativePalette();
    paintToolbar(header);
    if (lastList != null) joinHeaderAndList(header, ui.node(lastList));
  }

  function styleHeader(search) {
    applyNativePalette();
    paintTopInset(search);
    tintIcon(search, palette.accent);
  }

  function cardSurface(n) {
    ui.update(n.id, { background: palette.row, shrink: 1, minWidth: 0 });
  }

  function styleNamedEmbed(node) {
    if (!shellNode(node) || !node.children.length || /thumbnail|(?:^|[:.-])image(?:$|:)|media|footer|author|description|title/i.test(node.accessibilityId)) return;
    cardSurface(node);
    return true;
  }

  function stripedBody(card) {
    if (kindOf(card) === "stack" || card.children.length !== 2) return null;
    const [stripe, body] = children(card);
    if (!shellNode(stripe) || stripe.accessibilityId || stripe.children.length || interactive(stripe) ||
        !shellNode(body) || body.children.length < 2) return null;
    const copy = contains(body, n => ["text", "markup"].includes(kindOf(n)), 4) ||
      (!kindOf(body) && children(body).some(n => !n.children.length));
    return copy ? body : null;
  }

  function paintEmbeds(content) {
    // A rich embed has a decorative side stripe beside a column of content.
    // Photo-only attachments and inline text runs have neither this stripe nor
    // this layout. Never recolor the stripe or descend into a recognized card.
    const cards = [];
    const work = children(content).map(node => [node, 0]);
    // In compact messages the text anchor and the embed can be siblings. Limit
    // this second starting point to the rest of the same message's local row.
    const row = parent(content);
    if (shellNode(row) && row.id !== content.list && row.id !== content.sheet && row.children.length <= 8 &&
        (!row.accessibilityId || /^message[.:]/.test(row.accessibilityId))) {
      const siblings = children(row), index = siblings.findIndex(n => n.id === content.id);
      if (index >= 0 && !siblings.some(n => n.id !== content.id && (n.accessibilityId || "").startsWith(messageMatch.prefix))) {
        for (const n of siblings.slice(index + 1)) if (shellNode(n)) work.push([n, 0]);
      }
    }
    let visited = 0;
    while (work.length && visited++ < 44) {
      const [node, depth] = work.pop();
      if (!shellNode(node)) continue;
      const name = node.accessibilityId || "";
      if (name.startsWith("embed:")) {
        if (styleNamedEmbed(node)) cards.push(node);
        continue;
      }
      if (name || !node.children.length) continue;
      if (stripedBody(node)) {
        cardSurface(node);
        cards.push(node);
        continue;
      }
      if (depth < 3 && !pressable(node)) for (const child of children(node)) work.push([child, depth + 1]);
    }
    return cards;
  }

  function paintCallRows(list) {
    for (let row of children(list)) {
      for (let i = 0; i < 4 && shellNode(row) && row.children.length === 1; i++) row = ui.node(row.children[0]);
      if (!shellNode(row) || (row.children.length !== 3 && row.children.length !== 2) ||
          contains(row, n => /^message\.(?:content|author|avatar):/.test(n.accessibilityId || ""), 3)) continue;
      const parts = children(row);
      const [phone, text, avatars] = parts.length === 2 && parts[0].children.length === 2 ?
        [...children(parts[0]), parts[1]] : parts;
      if (!phone || !text || !avatars || text.children.length !== 2 ||
          !children(text).every(n => !n.children.length && (!n.kind || n.kind === "text"))) continue;
      const image = n => n.kind === "image" || (!n.kind && !n.children.length) || iconBranch(n);
      if (!image(phone) || !(image(avatars) || (avatars.children.length > 0 && children(avatars).every(image)))) continue;
      ui.update(row.id, { background: palette.row });
      ui.update(text.children[0], { color: palette.ink });
      ui.update(text.children[1], { color: palette.muted });
    }
  }

  // 360208 draws a swipe as a coloured field plus a parallel stack of
  // images. ic_circle_fill is a white vector tinted by the client, separate
  // from both swipeFill and the arrow. Keep their native motion and opacity.
  function paintSwipe(host, content) {
    if (!host || host.children.length < 2) return false;
    const layers = children(host);
    const field = layers.find(n => kindOf(n) === "swipeFill");
    if (!field) return false;
    // Older loaders don't map neutral SwipeFill updates at all.
    if (!ui.androidReplySurfaces) keepPaint(field.id, { color: palette.accent });
    // The native palette drops only the animated tint channel. A prop
    // hold cannot win against the Android motion driver on the next frame.
    if (ui.androidReplyPaint) return true;
    let painted = false;
    for (const layer of layers) {
      if (layer.id === content?.id || kindOf(layer) !== "stack" || interactive(layer)) continue;
      const parts = descendants(layer, 6, 24);
      if (parts.some(n => /^(?:message[.:]|embed:|attachment:)/.test(n.accessibilityId || "") ||
          ["text","markup","input"].includes(kindOf(n)))) continue;
      for (const part of parts) {
        if (kindOf(part) === "image") {
          const icon = (part.uri || "").split(/[?#]/)[0].split("/").pop();
          if (icon === "ic_circle_fill") {
            keepPaint(part.id, { tint: palette.onAccent });
            painted = true;
          } else if (["ic_swipe_reply", "ic_swipe_edit", "ic_mana_pencil", "ic_mana_undo"].includes(icon)) {
            keepPaint(part.id, { tint: palette.accent });
          }
        } else if (shellNode(part)) {
          const shape = original(part);
          if ((shape?.brandFill || replyWash(shape?.fill)) &&
              ((shape.height >= 24 && shape.height <= 60) || (shape.topLeft >= 12 && shape.topLeft <= 30))) {
            ui.update(part.id, { background: palette.onAccent, bg: 0 });
            painted = true;
          }
        }
      }
    }
    return painted;
  }

  function liveBubble(id, entry) {
    const box = ui.node(id), marker = ui.node(entry.marker);
    return box && marker?.accessibilityId === entry.name && marker.list === entry.list &&
      childOf(box, entry.row) && (box.id === marker.id || childOf(marker, box.id));
  }

  // A swipe can start with only rowPressDown. Phoenix inserts the
  // anonymous swipe layers after the finger has moved past the threshold.
  function startSwipe(event) {
    if (activeCancel != null && !ui.node(activeCancel)) clearEditing();
    const generation = ++swipeGeneration;
    pressedRow = null;
    if (!event.messageId) return;
    const message = String(event.messageId);
    for (const [id, entry] of bubbles) {
      if (entry.list !== event.node || !entry.name.endsWith(":" + message) || !liveBubble(id, entry)) continue;
      pressedRow = { message, time: Date.now() };
      const paint = () => {
        if (generation !== swipeGeneration || bubbles.get(id)?.name !== entry.name || !liveBubble(id, entry)) return true;
        const row = ui.node(entry.row);
        const ready = paintSwipe(row, childOf(ui.node(id), row.id));
        rememberLayout(ready ? "reply-swipe" : "reply-press", row, 8);
        return ready;
      };
      if (!paint() && typeof phoenix.sleep === "function") {
        const delays = [24, 48, 80, 160, 300];
        const retry = i => phoenix.sleep(delays[i]).then(() => {
          if (!paint() && i + 1 < delays.length) retry(i + 1);
        });
        retry(0);
      }
      break;
    }
  }

  function clearReplyPaint(boxId) {
    for (const [id, face] of replyFaces) {
      if (boxId != null && id !== boxId) continue;
      face.remove();
      replyFaces.delete(id);
    }
    for (const [id, entry] of replyPaints) {
      if (boxId != null && entry.box !== boxId) continue;
      entry.remove?.();
      replyPaints.delete(id);
      const n = ui.node(id);
      if (!n || n.parent !== entry.parent || n.accessibilityId !== entry.aid) continue;
      const surface = original(n);
      if (surface) {
        // Cancellation can arrive just before Phoenix clears the selection.
        const restore = color => replyWash(color) || mentionColor(color) ? 0 : color ?? 0;
        ui.update(id, { background: restore(surface.background), bg: restore(surface.bg) });
      }
    }
  }

  function replyWash(color) {
    if (!(color >>> 24)) return false;
    const r = color >>> 16 & 255, g = color >>> 8 & 255, b = color & 255;
    return b - g >= 12 && b > r + 5 && g <= r + 18 && (r < 110 || (color >>> 24) < 150 || r > 200);
  }

  function selectionLayers(row) {
    const layers = children(row), at = layers.findIndex(n => kindOf(n) === "swipeFill");
    const wash = [row], first = layers[0];
    if (kindOf(first) === "stack" && !first.children.length && !interactive(first)) wash.push(first);
    const cover = layers[at - 1];
    if (at >= 2 && kindOf(cover) === "stack" && cover.children.length === 1 && !interactive(cover)) {
      const leaf = ui.node(cover.children[0]);
      if (kindOf(leaf) === "stack" && !leaf.children.length && !interactive(leaf)) wash.push(cover, leaf);
    }
    return { wash, swipe: at >= 0 };
  }

  // Virtual lists do not always send a usable row index. Only infer a
  // target from a unique highlighted row or a unique live swipe affordance.
  function contextSource() {
    const painted = [], swipes = [];
    for (const [box, entry] of bubbles) {
      if (lastList != null && entry.list !== lastList) continue;
      const row = ui.node(entry.row);
      if (!row) continue;
      const { wash, swipe } = selectionLayers(row);
      // A media-only row can carry the selection directly on its column.
      const column = ui.node(box);
      if (column) wash.push(column);
      const highlighted = wash.some(n => {
        const shape = original(n);
        return replyWash(shape?.background) || replyWash(shape?.bg);
      });
      if ((!highlighted && !swipe) || !liveBubble(box, entry)) continue;
      const item = { row, message: entry.name.split(":")[1] };
      if (highlighted) painted.push(item);
      if (swipe) swipes.push(item);
    }
    const matches = painted.length ? painted : swipes;
    return matches.length === 1 ? matches[0] : null;
  }

  function tagMessage(box, row, selected) {
    if (!ui.androidReplySurfaces || !shellNode(box) || !box.children.length) return;
    let levels = 0, branch = box;
    while (branch && branch.id !== row.id && levels < 10) {
      branch = parent(branch);
      levels++;
    }
    if (branch?.id === row.id && levels) {
      const base = (conversation.bubble >>> 0).toString(16);
      markSurface(box, "message/" + (selected ? "selected/" : "normal/") + levels + "/" + base, box.children[0]);
    }
  }

  function paintReplyRow(row, box, message) {
    if (!row || !box) return;
    const target = editingMessage || replyTarget;
    const active = activeCancel != null && ui.node(activeCancel)?.accessibilityId === contextCancel;
    const selected = active && target === message;
    tagMessage(box, row, selected);
    const fills = new Map();
    function inspect(node) {
      const shape = original(node);
      if (replyWash(shape?.background) || replyWash(shape?.bg)) fills.set(node.id, node);
    }
    for (let branch = box; branch && branch.id !== row.id; branch = parent(branch)) {
      const host = parent(branch);
      if (!host) break;
      if (host.id === row.id || !original(host)?.horizontal) paintSwipe(host, branch);
      if (!selected) continue;
      inspect(host);
      if (original(host)?.horizontal && host.id !== row.id) continue;
      // Only passive layers behind the message can be its highlight.
      for (const layer of children(host)) {
        if (layer.id === branch.id) break;
        if (shellNode(layer) && !layer.children.length && !interactive(layer)) inspect(layer);
      }
    }
    if (!selected) return;
    const owner = bubbles.get(box.id), content = childOf(box, row.id);
    if (!owner || !content) return;
    rememberLayout("reply-highlight", row, 6);
    if (row.accessibilityId === "message-row") {
      for (const layer of selectionLayers(row).wash) {
        if (layer.id !== content.id) fills.set(layer.id, layer);
      }
      // Insert above the gutter, immediately below the content (including
      // the avatar). No layout, pointer or accessibility ownership.
      const face = replyFaces.get(box.id);
      if (!ui.androidReplySurfaces && ui.mount && (!face || face.parent !== row.id || face.before !== content.id ||
          (face.remove.isMounted && !face.remove.isMounted()))) {
        face?.remove();
        const remove = ui.mount(row.id, switchFace({ width:"fill", height:"fill",
          background:conversation.body }), { before:content.id });
        replyFaces.set(box.id, { parent:row.id, before:content.id, remove });
      }
    }
    // Phoenix can post a second paint directly on the content after the
    // reply bar is already visible. Keep the pressed colour on that layer.
    fills.set(box.id, box);
    for (const n of fills.values()) {
      const props = { background: n.id === box.id ? palette.pressed : 0, bg: 0 };
      if (replyPaints.has(n.id)) {
        ui.update(n.id, props);
        continue;
      }
      const remove = ui.holdProps?.(n.id, props);
      if (!remove) ui.update(n.id, props);
      replyPaints.set(n.id, { box: box.id, parent: n.parent, aid: n.accessibilityId, remove });
    }
    owner.replyHighlighted = true;
  }

  function refreshReplyRows() {
    if (!editingMessage && !replyTarget && activeCancel != null) replyTarget = contextSource()?.message || null;
    const target = editingMessage || replyTarget;
    if (!target) return;
    for (const [id, entry] of bubbles) {
      const message = entry.name.split(":")[1];
      if (target === message && liveBubble(id, entry))
        paintReplyRow(ui.node(entry.row), ui.node(id), message);
    }
  }

  function enterContext(cancel) {
    if (recordLayouts) layouts.set("reply-driver", ui.androidReplySurfaces ? "android" : ui.androidReplyPaint ? "native" : "props");
    const token = ++contextGeneration;
    if (!editingMessage && pressedRow && Date.now() - pressedRow.time <= 4000) {
      if (replyTarget && replyTarget !== pressedRow.message) clearHighlight();
      replyTarget = pressedRow.message;
    }
    pressedRow = null;
    activeCancel = cancel.id;
    const select = attempt => {
      if (token !== contextGeneration || ui.node(cancel.id)?.accessibilityId !== contextCancel) return;
      if (!editingMessage && !replyTarget) {
        const source = contextSource();
        if (source) {
          replyTarget = source.message;
          rememberLayout("reply-swipe", source.row, 8);
        } else if (attempt < 3 && typeof phoenix.sleep === "function") {
          phoenix.sleep([32, 96, 220][attempt]).then(() => select(attempt + 1));
          return;
        }
      }
      refreshReplyRows();
    };
    select(0);
  }

  function clearHighlight() {
    clearReplyPaint();
    for (const [id, entry] of bubbles) {
      if (entry.replyHighlighted && liveBubble(id, entry)) {
        tagMessage(ui.node(id), ui.node(entry.row), false);
        ui.update(id, { background: entry.replyBase, bg: 0 });
      }
      entry.replyHighlighted = false;
    }
  }

  function clearEditing() {
    contextGeneration++;
    swipeGeneration++;
    pressedRow = null;
    replyTarget = null;
    activeCancel = null;
    clearHighlight();
    editingMessage = null;
    if (joinedBar) {
      const bar = ui.node(joinedBar.bar);
      if (bar) ui.update(bar.id, { ...roundBacking(20), background: conversation.control });
      joinedBar = null;
    }
  }

  function paintContextBar(cancel) {
    // Reply mode nests the mention toggle and cancel button in the trailing
    // cluster. The leading branch of the full bar contains the reply label.
    let lane, branch = cancel;
    for (let i = 0; branch && i < 5; i++, branch = parent(branch)) {
      const up = parent(branch);
      if (!shellNode(up) || up.children.length > 4 || up.id === ui.root()) return null;
      const siblings = children(up);
      if (siblings.length !== 2 || siblings[1].id !== branch.id) continue;
      const leading = descendants(siblings[0], 3, 12);
      if (leading.some(n => ["image","input","list"].includes(kindOf(n))) ||
          !leading.some(n => ["text","markup"].includes(kindOf(n)) || (!kindOf(n) && !n.children.length))) continue;
      lane = up;
      break;
    }
    if (!lane) return null;
    rememberLayout("edit-bar", lane);
    const paint = { ...plainSurface, blur: null, background: conversation.control, ...barRadii(20, 0), clip: true };
    ui.update(lane.id, paint);
    const leading = ui.node(lane.children[0]);
    for (const n of descendants(lane, 5, 28)) {
      if (n.id === lane.id) continue;
      const kind = kindOf(n);
      if (kind === "view" || kind === "stack") ui.update(n.id, { ...plainSurface, blur: null });
      if (kind === "text" || kind === "markup") ui.update(n.id, { color: childOf(n, leading.id) || n.id === leading.id ? palette.ink : palette.accent });
      if (kind === "image") ui.update(n.id, { tint: palette.accent });
    }
    const frame = parent(lane);
    if (shellNode(frame) && frame.children.length === 2 && frame.children[0] === lane.id) {
      const divider = ui.node(frame.children[1]);
      if (divider && !divider.accessibilityId && !divider.children.length && shellNode(divider) &&
          original(divider)?.height > 0 && original(divider).height <= 2) {
        ui.update(frame.id, paint);
        ui.update(divider.id, { ...flat, height: 0, minHeight: 0, opacity: 0 });
      }
    }
    return lane;
  }

  function styleContext(cancel) {
    enterContext(cancel);
    const lane = paintContextBar(cancel);
    if (!lane) return;
    forLive("composer", input => {
      if (!commonFrame(lane, input)) return;
      if (editingMessage) { draftInput = input.id; hasDraft = true; }
      styleComposer(input, cancel);
    });
  }

  const messageAnchors = ["content", "author", "avatar", "timestamp"];

  function buttonLabel(button) {
    if (!shellNode(button) || !button.children.length) return null;
    let n = button;
    for (let d = 0; d < 4 && n && n.children.length === 1; d++) n = ui.node(n.children[0]);
    return n && !n.children.length && (!n.kind || n.kind === "text") ? n : null;
  }

  function paintDialog(card) {
    const parts = children(card);
    if (parts.length < 2 || parts.length > 9) return false;
    const last = parts[parts.length - 1], foot = children(last);
    const actions = foot.length === 2 && foot.every(buttonLabel) ? foot : parts.slice(-2);
    if (actions.length !== 2 || !actions.every(buttonLabel) || actions.includes(parts[0])) return false;
    const heading = parts[0];
    if (!contains(heading, n => !n.children.length && (!n.kind || n.kind === "text"), 3)) return false;
    rememberLayout("confirmation", card);
    ui.update(card.id, { ...flat, background: palette.sheet, ...barRadii(24, 24) });
    if (actions === foot) ui.update(last.id, { background: 0 });
    actions.forEach((n, i) => {
      paintButton(n, i ? palette.row : palette.accent, i ? palette.ink : palette.onAccent, buttonLabel(n));
      ui.update(n.id, barRadii(18, 18));
      if (!i) primaryAction(n, buttonLabel(n), 18);
    });
    return true;
  }

  function maybeDialog(anchor) {
    let spot = anchor;
    for (let i = 0; i < 8 && spot && spot.id !== ui.root() && spot.list == null; i++, spot = parent(spot)) {
      if (spot.accessibilityId === menuRoot) break;
      if (shellNode(spot) && paintDialog(spot)) { finishDialogWatch(); return; }
    }
  }

  function finishDialogWatch() {
    pendingDialog = 0;
    if (dialogWatch) { dialogWatch(); dialogWatch = null; }
  }

  function awaitDialog() {
    finishDialogWatch();
    pendingDialog = Date.now() + 2200;
    // Localized dialogs can name only their buttons. Look at newly mounted
    // nodes after the user opens the confirmation, then drop the watcher.
    dialogWatch = ui.onNode({ prefix: "" }, event => {
      if (Date.now() > pendingDialog) { finishDialogWatch(); return; }
      const n = ui.node(event.id);
      if (n && n.list == null && !menuAncestor(n)) maybeDialog(n);
    });
    forLive("delete-message", maybeDialog);
    if (pendingDialog && pickedMessage) for (const type of messageAnchors) {
      forLive("message." + type + ":" + pickedMessage, n => { if (n.list == null) maybeDialog(n); });
    }
  }

  function gamePreview(node) {
    if (kindOf(node) !== "view" || original(node)?.horizontal || node.children.length !== 2) return false;
    const [preview, action] = children(node);
    return interactive(action) && !!actionLabel(action) &&
      contains(preview, n => kindOf(n) === "image" && original(n)?.height > 40, 4);
  }

  // Used only to locate message columns and choose their bottom spacing.
  // The client owns the complete upload subtree, including anonymous tiles.
  function messageMedia(node) {
    const name = node.accessibilityId || "";
    if (/^(?:embed:|attachment[.:]|message\.attachments?:|mosaic$|embed-gallery$)/.test(name)) return true;
    if (name || original(node)?.horizontal) return false;
    return descendants(node, 8, 64).some(n => kindOf(n) === "image" &&
      (!n.accessibilityId || /^(?:attachment|image|media)/i.test(n.accessibilityId)) &&
      (original(n)?.height == null || original(n).height > 40));
  }

  // Link previews and game cards have their own column of text or actions.
  // Enter this code only through a confirmed card.
  function fitCardBranch(node, depth = 0, context = {}) {
    if (!node || depth > 7) return null;
    const name = node.accessibilityId || "", shape = original(node), kind = kindOf(node);
    if (/avatar|emoji|badge|icon|reaction|reply|author|timestamp|footer/i.test(name) ||
        (!context.inEmbed && /thumb/i.test(name))) return null;
    if (name && !/^(?:message\.(?:content|body|attachments?)[:.]|embed:|attachment|media|image|activity|game)/i.test(name)) return null;
    if (shape?.height != null && shape.height <= 40) return null;
    const height = shape?.height ?? context.height;
    const attachment = context.attachment || /^(?:message\.attachments?[:.]|attachment|media|image)|^embed:.*:image$/i.test(name);
    if (kind === "image") {
      if (height == null) return attachment ? "native" : null;
      if (shape?.height == null) return "native";
      // Wrapped parents already supply a width limit. A percentage cap here
      // would feed the stack's previous width back into its next measure.
      const size = { width: "wrap", height: context.article ? "wrap" : height, maxWidth: null, maxHeight: height, scale: "fit" };
      // Without a drawable, ImageView uses its suggested minimum width.
      // Once decoded, the fixed preview height supplies the scale for portraits.
      if (!context.article) size.minWidth = height;
      if (context.inStack) size.gravity = "center";
      ui.update(node.id, size);
      return "tile";
    }
    if (!shellNode(node)) return null;
    if (!context.article && kind === "stack" && shape?.height > 40 &&
        (attachment || contains(node, n => kindOf(n) === "image", 3))) return "native";
    if (shape?.horizontal && node.children.length > 1) {
      const body = context.inEmbed && stripedBody(node);
      if (!body || !fitCardBranch(body, depth + 1, { inEmbed: true, article: true })) return null;
      ui.update(body.id, { width: 0, flex: 1, minWidth: 0 });
      return "content";
    }
    const parts = children(node);
    const childContext = { ...context, height, attachment, inStack: kind === "stack" };
    let fitted = false, tile = false, nativeFrame = false;
    for (const part of parts) {
      const result = fitCardBranch(part, depth + 1, childContext);
      if (result) fitted = true;
      if (result === "tile") tile = true;
      if (result === "native") nativeFrame = true;
    }
    if (!fitted) return null;
    // Fill and overlaid children can depend entirely on the frame's original
    // dimensions. Preserve those dimensions all the way to the content column.
    if (nativeFrame && (parts.length === 1 || kind === "stack")) {
      if (kind === "view") ui.update(node.id, { maxWidth: "100%" });
      return "native";
    }
    // A stack can also hold a spoiler or a play control over the picture.
    // A column with captions or game actions keeps its own content width.
    if (tile && (parts.length === 1 || kind === "stack")) {
      ui.update(node.id, { width: "wrap", height: "wrap", maxWidth: null, minWidth: 0 });
      return "tile";
    }
    ui.update(node.id, { maxWidth: "100%", minWidth: 0 });
    return "content";
  }

  const bubbles = new Map();
  const rowBoxes = new Map();

  function messageGroup(rowId) {
    if (rowId == null) return 0;
    const find = prefix => ui.findDown(rowId, { prefix }, 10);
    if (find("message.author:") != null || find("message.avatar:") != null ||
        find("message.reply:") != null || find("reply-preview") != null) return 2;
    return find("message.content:") == null ? 0 : 1;
  }

  function refreshJoins(list, rowId) {
    const rows = list.children, index = rows.indexOf(rowId);
    if (index < 0) return;
    const groups = new Map();
    const group = id => {
      if (!groups.has(id)) groups.set(id, messageGroup(id));
      return groups.get(id);
    };
    for (let pos = Math.max(0, index - 1); pos <= Math.min(rows.length - 1, index + 1); pos++) {
      const box = rowBoxes.get(rows[pos]), owner = bubbles.get(box);
      if (!owner || owner.list !== list.id) continue;
      const top = group(rows[pos]) === 1 && group(rows[pos - 1]) ? 4 : 16;
      const bottom = group(rows[pos + 1]) === 1 ? 4 : 16;
      if (rows[pos] !== rowId && owner.top === top && owner.bottom === bottom) continue;
      ui.update(box, { radiusTopLeft: top, radiusTopRight: top, radiusBottomLeft: bottom, radiusBottomRight: bottom });
      owner.top = top;
      owner.bottom = bottom;
    }
  }

  // The native mention stripe is opaque. The row wash is translucent amber
  // and can be on a backing stack or the row itself. Read only original paint
  // on the path outside the content. Reply art and media have their own colors.
  function mentionColor(color) {
    if (color == null || !(color >>> 24) || color >>> 24 === 255) return false;
    const r = color >>> 16 & 255, g = color >>> 8 & 255, b = color & 255;
    return r >= 140 && g >= 85 && r >= g && r - g < 125 && g - b >= 35;
  }

  function restoreRowWash(paints, keep) {
    for (const [id, props] of paints || []) {
      const node = ui.node(id);
      if (!node) continue;
      const shape = original(node), restore = {};
      for (const key of Object.keys(props)) {
        if (!keep?.get(id)?.[key]) restore[key] = shape?.[key] ?? 0;
      }
      if (Object.keys(restore).length) ui.update(id, restore);
    }
  }

  function rowWash(box, row, previous) {
    const paints = new Map();
    const boxPaint = original(box);
    let tint = [boxPaint?.background, boxPaint?.bg].find(mentionColor) ?? null;
    function read(node) {
      const shape = original(node);
      if (!shape) return;
      const mask = {};
      for (const key of ["background", "bg"]) {
        if (!mentionColor(shape[key])) continue;
        tint = shape[key];
        mask[key] = true;
      }
      if (Object.keys(mask).length) paints.set(node.id, mask);
    }
    for (let n = box; n; n = parent(n)) {
      if (n.id !== box.id) read(n);
      if (n.id === row.id) break;
      const host = parent(n);
      if (!host) break;
      for (const sibling of children(host)) {
        if (sibling.id === n.id) break;
        if (shellNode(sibling) && !sibling.children.length && !interactive(sibling) &&
            (!sibling.accessibilityId || (host.id === row.id && sibling.accessibilityId === "gutter") ||
              /^(?:mention|highlight|backdrop)/i.test(sibling.accessibilityId))) read(sibling);
      }
    }
    restoreRowWash(previous, paints);
    for (const [id, mask] of paints) {
      const clear = {};
      for (const key of Object.keys(mask)) clear[key] = 0;
      ui.update(id, clear);
    }
    return { paints, tint };
  }

  // On 357200 each message line pairs a 40dp avatar or empty spacer
  // with its content column, including below a reply preview.
  function messageColumn(marker) {
    let branch = marker;
    for (let i = 0; branch && i < 10; i++, branch = parent(branch)) {
      const up = parent(branch);
      if (!up || up.id === marker.list) break;
      if (up.children.length !== 2 || !original(up)?.horizontal) continue;
      const [gutter, content] = children(up);
      if (!gutter || !content) continue;
      const shape = original(gutter);
      if (!/^message\.avatar:/.test(gutter.accessibilityId || "") &&
          (gutter.accessibilityId || (gutter.children.length && shape?.height !== 40 && !shape?.pressable))) continue;
      if (content.id === branch.id) return content;
      if (gutter.id === branch.id) return null;
    }
    return undefined;
  }

  function restoreContentInsets(previous, keep) {
    for (const [id, key] of previous || []) {
      if (keep?.get(id) === key) continue;
      if (key === "upload") {
        const mark = surfaceTags.get(id);
        if (mark?.tag === "upload") { mark.remove(); surfaceTags.delete(id); }
      } else {
        const node = ui.node(id);
        if (node) ui.update(id, { [key]: original(node)?.[key] || 0 });
      }
    }
  }

  // Reactions and component buttons may live in anonymous rows below a
  // preview. Count text also identifies reaction chips with a custom emoji.
  function messageActions(node) {
    return descendants(node, 5, 64).some(n =>
      (interactive(n) || original(n)?.role === "button") && actionLabel(n));
  }

  function insetMessageContents(box, marker, messageId, cards, uploads, following, previous) {
    const next = new Map();
    for (const id of cards) next.set(id, "margin");
    for (const id of uploads) next.set(id, "upload");
    const isText = n => ["text", "markup"].includes(kindOf(n));
    if (marker.accessibilityId.startsWith(messageMatch.prefix)) {
      if (marker.id !== box.id && (isText(marker) ||
          (marker.children.length && children(marker).every(isText)))) next.set(marker.id, "padding");
      else for (const n of children(marker)) if (isText(n)) next.set(n.id, "padding");
    }
    for (const n of children(box)) {
      if ((original(n)?.horizontal || isText(n)) &&
          contains(n, part => part.accessibilityId === "message.author:" + messageId, 4)) next.set(n.id, "padding");
    }
    // Move a whole action row, including its hit targets and add-reaction
    // button. Where a wrapper also holds an inset card, visit its siblings
    // separately so the card and its own controls receive the inset only once.
    const containers = new Set();
    for (const id of next.keys()) {
      for (let n = parent(ui.node(id)); n && n.id !== box.id && !containers.has(n.id); n = parent(n)) {
        containers.add(n.id);
      }
    }
    function insetActions(n) {
      if (next.has(n.id)) return;
      if (containers.has(n.id)) children(n).forEach(insetActions);
      else if (messageActions(n)) next.set(n.id, "margin");
    }
    for (const n of following) insetActions(n);
    const content = childOf(marker, box.id);
    if (content && containers.has(content.id)) insetActions(content);
    restoreContentInsets(previous, next);
    for (const [id, key] of next) {
      const node = ui.node(id);
      if (!node) continue;
      if (key === "upload") {
        markSurface(node, "upload", node.children[0]);
        continue;
      }
      const edges = original(node)?.[key] || [0, 0, 0, 0];
      ui.update(id, { [key]: [edges[0] + 10, edges[1], edges[2] + 10, edges[3]] });
    }
    return next;
  }

  function releaseBubble(boxId) {
    const owner = bubbles.get(boxId);
    const tag = surfaceTags.get(boxId);
    if (tag?.tag.startsWith("message/")) {
      tag.remove();
      surfaceTags.delete(boxId);
    }
    if (owner?.replyHighlighted) clearReplyPaint(boxId);
    restoreContentInsets(owner?.insets);
    const active = rowBoxes.get(owner?.row);
    if (active === boxId) rowBoxes.delete(owner.row);
    restoreRowWash(owner?.paints, active === boxId ? null : bubbles.get(active)?.paints);
    bubbles.delete(boxId);
    const node = ui.node(boxId);
    if (!node) return;
    const shape = original(node);
    ui.update(boxId, { background: shape?.background ?? shape?.fill ?? 0, padding: shape?.padding || 0, clip: false,
      radius: 0, radiusTopLeft: shape?.topLeft || 0, radiusTopRight: shape?.topRight || 0,
      radiusBottomLeft: 0, radiusBottomRight: 0 });
  }

  function sweepBubbles(all = false) {
    for (const [id, marker] of reactionRows) if (all || !ui.node(id) || !ui.node(marker)) reactionRows.delete(id);
    for (const [box, owner] of bubbles) {
      const marker = ui.node(owner.marker);
      const lane = marker && messageColumn(marker);
      if (all || lane === null || (lane && lane.id !== box && !childOf(ui.node(box), lane.id)) || !marker || marker.accessibilityId !== owner.name || marker.list !== owner.list ||
          !ui.node(box) || (marker.id !== box && !childOf(marker, box))) releaseBubble(box);
    }
  }

  function paintBubble(anchor, embeds, marker = anchor) {
    if (anchor.list == null || anchor.sheet != null) return;
    const id = anchor.accessibilityId.split(":")[1];
    if (!/^\d+$/.test(id)) return;
    const lane = messageColumn(marker);
    if (lane === null) return;
    const cardIds = new Set(embeds.map(card => card.id));
    let photo = false;
    let box = anchor;
    // Walk only up this message's column. An avatar, reply preview, another
    // message, a date separator or the list itself marks the outer boundary.
    for (let depth = 0; depth < 5; depth++) {
      if (box.id === lane?.id) break;
      const up = parent(box);
      if (!shellNode(up) || up.id === anchor.list || up.sheet != null || up.children.length > 8 ||
          (up.accessibilityId && up.accessibilityId !== "message.body:" + id)) break;
      // A horizontal parent contains the avatar (or its anonymous continuation
      // spacer) beside the content. Its siblings never belong inside a bubble.
      if (original(up)?.horizontal && up.children.length > 1) break;
      const others = children(up).filter(n => n.id !== box.id);
      if (!others.length) { if (up.parent === anchor.list) break; box = up; continue; }
      const following = children(up).slice(up.children.indexOf(box.id) + 1);
      const hasMedia = !original(up)?.horizontal && following.some(messageMedia);
      let companion = hasMedia || (up.id === lane?.id && following.some(messageActions)), unsafe = false, budget = 48;
      const scan = [...others];
      while (scan.length && budget-- > 0) {
        const n = scan.pop(), aid = n.accessibilityId || "";
        if (/^message\.(?:avatar|content|reply)/.test(aid) || /divider|separator|^navigation\./.test(aid) ||
            (/^message\.(?:author|timestamp):/.test(aid) && !aid.endsWith(":" + id))) { unsafe = true; break; }
        if (cardIds.has(n.id) || aid === "message.author:" + id || aid === "message.timestamp:" + id ||
            /^(?:embed:|attachment[.:]|message\.attachments?:)/.test(aid)) companion = true;
        scan.push(...children(n));
      }
      if (unsafe || scan.length || !companion) break;
      photo ||= hasMedia;
      box = up;
    }
    // Some builds use a labelled row containing the avatar as the content
    // anchor. Only its text/media column should receive the background.
    if (contains(box, n => n.accessibilityId === "message.avatar:" + id, 4)) {
      const lane = children(box).find(n => !contains(n, c => c.accessibilityId === "message.avatar:" + id, 4) &&
        contains(n, c => c.accessibilityId === "message.author:" + id || c.accessibilityId === "message.timestamp:" + id, 4));
      if (!lane) return;
      box = lane;
    }
    // Reject an avatar lane even if it carries a named descendant on a recycled row.
    for (let n = box, i = 0; n && n.id !== anchor.list && i < 8; n = parent(n), i++) {
      const host = parent(n);
      if (!host || host.id === anchor.list) break;
      if (original(host)?.horizontal && host.children.length >= 2 && host.children[0] === n.id &&
          (original(n)?.height === 40 || !n.children.length || /avatar|reply-preview/.test(n.accessibilityId || ""))) return;
    }
    const list = ui.node(anchor.list);
    const row = childOf(box, anchor.list);
    if (!row || !list) return;
    paintReactions(lane || box, marker);
    const cardInsets = new Set();
    for (const card of embeds) {
      if (card.id === box.id || !childOf(card, box.id)) continue;
      let outer = card;
      const fittedCard = fitCardBranch(card, 0, { inEmbed: true });
      if (fittedCard === "native") {
        cardInsets.add(card.id);
        continue;
      }
      const sizing = { width: fittedCard === "tile" ? "wrap" : "fill", minWidth: 0, shrink: 1 };
      ui.update(card.id, sizing);
      for (let n = parent(card), i = 0; n && n.id !== box.id && i < 8; n = parent(n), i++) {
        const info = original(n);
        if (info?.horizontal || !shellNode(n) || n.children.length !== 1) break;
        ui.update(n.id, sizing);
        outer = n;
      }
      cardInsets.add(outer.id);
    }
    const body = box.id === anchor.id ? null : childOf(anchor, box.id);
    const parts = children(box);
    if (recordLayouts && parts.length > 1) {
      const candidates = parts.slice(body ? box.children.indexOf(body.id) + 1 : 0);
      for (const item of candidates) {
        const leaves = descendants(item, 8, 60);
        if (leaves.filter(n => kindOf(n) === "image" && !(original(n)?.height <= 40 && original(n)?.height != null)).length >= 2)
          rememberLayout("message-gallery", item, 9);
      }
    }
    const following = parts.slice(body ? box.children.indexOf(body.id) + 1 : 0);
    const cardBranch = n => cardIds.has(n.id) || embeds.some(card => childOf(card, n.id));
    const uploads = new Set();
    for (const part of following) {
      if (cardBranch(part)) continue;
      if (gamePreview(part)) {
        fitCardBranch(part);
        cardInsets.add(part.id);
      } else if (ui.androidUploadInsets && shellNode(part) && part.children.length && messageMedia(part) &&
          !descendants(part, 8, 72).some(n => ["text", "markup"].includes(kindOf(n)))) {
        uploads.add(part.id);
      }
    }
    const media = cardInsets.size > 0 || photo || following.some(messageMedia);
    const textLeaf = ["text", "markup"].includes(kindOf(box)) || (!kindOf(box) && !box.children.length);
    for (const [oldBox, owner] of bubbles) {
      if (oldBox !== box.id && owner.marker === marker.id) releaseBubble(oldBox);
    }
    const previous = bubbles.get(box.id);
    if (previous?.replyHighlighted && (previous.name !== marker.accessibilityId || previous.row !== row.id))
      clearReplyPaint(box.id);
    if (previous && previous.row !== row.id && rowBoxes.get(previous.row) === box.id) rowBoxes.delete(previous.row);
    const { paints, tint } = rowWash(box, row, previous?.paints);
    const replyBase = tint == null ? conversation.bubble : mix(conversation.bubble, tint, (tint >>> 24) / 255);
    const insets = insetMessageContents(box, marker, id, cardInsets, uploads, following, previous?.insets);
    bubbles.set(box.id, { replyBase, insets, marker: marker.id, name: marker.accessibilityId, list: anchor.list, row: row.id, paints });
    rowBoxes.set(row.id, box.id);
    const nativePad = original(box)?.padding || [0, 0, 0, 0];
    ui.update(box.id, { background: replyBase, radius: 16, clip: tint != null,
      padding: [textLeaf ? 10 : nativePad[0], 5, textLeaf ? 10 : nativePad[2], media ? 10 : 5] });
    paintReplyRow(row, box, id);
    refreshJoins(list, row.id);
  }

  const reactionRows = new Map();
  function paintReactions(column, marker) {
    if (!column || marker.list == null) return;
    // Recognize the emoji/count chips as a group in this message's content
    // column. Emoji glyphs and images keep their original colors.
    const work = children(column).map(n => [n, 0]);
    for (let budget = 36; work.length && budget > 0; budget--) {
      const [row, depth] = work.shift();
      if (messageMedia(row) || /^(embed|attachment|message\.(?:author|avatar|timestamp|content))[:.]/.test(row.accessibilityId || "")) continue;
      const shape = original(row), items = children(row);
      if (shape?.horizontal && items.length && items.length <= 24) {
        const chips = items.map(button => {
          if (!original(button)?.pressable && !pressable(button)) return null;
          let body = button;
          for (let d = 0; body.children.length === 1 && d < 3; d++) body = ui.node(body.children[0]);
          const pieces = children(body);
          if ((body.kind || original(body)?.kind) === "image") return {button, plus: body};
          if (pieces.length !== 2 || !original(body)?.horizontal) return null;
          const [glyph, count] = pieces;
          const glyphKind = glyph.kind || original(glyph)?.kind;
          if (!["text", "image"].includes(glyphKind) || (count.kind || original(count)?.kind) !== "text") return null;
          return {button, count};
        });
        if (chips.every(Boolean) && chips.some(chip => chip.count) &&
            chips.every((chip,i) => chip.count || i === chips.length - 1)) {
          for (const {button, count, plus} of chips) {
            reactionRows.set(button.id, marker.id);
            const selected = button.checked === true || original(button)?.brandFill;
            ui.update(button.id, { background: selected ? palette.pressed : conversation.control,
              activeBackground: palette.pressed, borderColor: selected ? palette.accent : 0 });
            if (count) ui.update(count.id, { color: selected ? palette.accent : palette.ink });
            if (plus) ui.update(plus.id, { tint: palette.muted });
          }
          return;
        }
      }
      if (depth < 2 && items.length <= 5) for (const n of items) work.push([n, depth + 1]);
    }
  }

  function photoOnly(author) {
    if (author.list == null || author.sheet != null) return;
    let branch = author;
    for (let depth = 0; depth < 5; depth++) {
      const up = parent(branch);
      if (!shellNode(up) || up.id === author.list || up.children.length > 7) return;
      const parts = children(up);
      // Only the author header itself may be horizontal on this path.
      if (original(up)?.horizontal && parts.length > 1 && branch.id !== author.id) return;
      if (parts.some(n => contains(n, c => (c.accessibilityId || "").startsWith(messageMatch.prefix), 3))) return;
      if (!original(up)?.horizontal && parts.slice(parts.findIndex(n => n.id === branch.id) + 1).some(messageMedia)) {
        // Start at the whole author line so its inline badges are outside the media scan.
        paintBubble({ ...branch, accessibilityId: author.accessibilityId, list: author.list }, [], author);
        return;
      }
      branch = up;
    }
  }

  // Phoenix 357200 checks blur.fallback before the ordinary background. Set
  // both on the hit target so a later ordinary fill cannot uncover brand blue.
  function buttonPaint(fill) {
    return { background: fill, bg: 0, blur: { fallback: fill }, backgroundGradient: null,
      activeBackgroundGradient: null, activeBackground: mix(fill, palette.ink, 0.08) };
  }

  function paintButton(button, fill, ink, label = null, paint = ui.update, shape = {}) {
    paint(button.id, { ...shape, ...buttonPaint(fill) });
    for (const n of descendants(button, 5, 24)) {
      if (n.id === button.id) continue;
      const kind = kindOf(n);
      if (kind === "text" || kind === "markup" || n.id === label?.id) paint(n.id, { background: 0, color: ink });
      else if (kind === "image") paint(n.id, { tint: ink });
      else if (shellNode(n)) paint(n.id, { background: 0, bg: 0, blur: null, backgroundGradient: null });
    }
  }

  function actionIn(n) {
    if (!n) return null;
    return descendants(n, 5, 22).find(c => interactive(c) || original(c)?.role === "button") || null;
  }

  function threadNotice(card, namedButton = null) {
    if (!card || card.sheet != null || (card.list != null && !namedButton) ||
        !["view","stack"].includes(kindOf(card)) || !shellNode(card)) return false;
    const parts = children(card).filter(n => ["text","markup"].includes(kindOf(n)) ||
      (n.children.length && descendants(n,5,24).some(c => ["text","markup"].includes(kindOf(c)))));
    if (parts.length !== 2) return false;
    const [noteBranch, buttonBranch] = parts;
    const notes = descendants(noteBranch,5,20);
    const note = notes.find(n => ["text","markup"].includes(kindOf(n)));
    const button = actionIn(buttonBranch) || (namedButton && (buttonBranch.id === namedButton.id || childOf(namedButton,buttonBranch.id)) ? buttonBranch : null);
    if (!note || !button || notes.some(interactive) || !descendants(button,5,20).some(n => ["text","markup"].includes(kindOf(n)))) return false;
    if (!namedButton && (original(card)?.horizontal || notes.some(n => kindOf(n) === "image") ||
        descendants(card,5,45).some(n => kindOf(n) === "input" || ["search.entry","guild.menu",...headerNames].includes(n.accessibilityId)))) return false;
    if (namedButton && namedButton !== card && namedButton.id !== buttonBranch.id && namedButton.id !== button.id &&
        !childOf(namedButton,buttonBranch.id) && !childOf(button,namedButton.id)) return false;
    rememberLayout("thread-footer",card);
    paintDock(card, true);
    ui.update(card.id, { ...plainSurface, blur: null, background: conversation.control, ...barRadii(18,18), clip: true });
    for (const branch of parts) if (branch.id !== button.id && shellNode(branch)) ui.update(branch.id, { ...plainSurface, blur: null });
    ui.update(note.id, {color: palette.ink});
    paintButton(button, palette.accent, palette.onAccent);
    primaryAction(button, actionLabel(button), original(button)?.topLeft || 8);
    return true;
  }

  function actionLabel(button) {
    return button && descendants(button,6,48).find(n => kindOf(n) === "text");
  }

  function namedThreadButton(anchor) {
    if (anchor.accessibilityId === "empty-chat") {
      for (const n of descendants(anchor,7,52)) if (threadNotice(n)) return;
    } else {
      for (let n = anchor, d = 0; n && d < 8; n = parent(n), d++) {
        if (n.id === ui.root() || n.sheet != null) break;
        if (threadNotice(n,anchor)) return;
      }
      const action=actionIn(anchor) || (interactive(parent(anchor)) ? parent(anchor) : null);
      if (action && anchor.sheet == null) {
        paintButton(action, palette.accent, palette.onAccent);
        primaryAction(action, actionLabel(action), original(action)?.topLeft || 8);
      }
    }
  }
  function chatFooter(list) {
    if (!list) return;
    for (let branch = list, depth = 0; branch && depth < 8; branch = parent(branch), depth++) {
      const host = parent(branch);
      if (!shellNode(host) || original(host)?.horizontal || host.children.length > 16) break;
      const work = children(host).filter(n => n.id !== branch.id);
      for (let i = 0; i < work.length && i < 80; i++) {
        const n = work[i];
        if (n.sheet != null || n.list != null || n.accessibilityId === "composer" ||
            [...headerNames,"search.entry"].includes(n.accessibilityId) || !shellNode(n) ||
            ["list","scroll"].includes(kindOf(n))) continue;
        if (threadNotice(n)) return;
        if (!interactive(n) && n.children.length <= 8) work.push(...children(n));
      }
    }
  }

  function readableRow(n) {
    if (!n || isSocialTab(n)) return false;
    const button = actionIn(n);
    if (!button || (n.id !== button.id && n.children.length !== 1)) return false;
    return descendants(button,4,18).some(c => kindOf(c) === "text");
  }

  const guildSheets = new Map();
  function guildOptions(anchor) {
    let sheet = anchor.sheet != null ? ui.node(anchor.sheet) : anchor;
    if (!sheet || (anchor.sheet == null && anchor.accessibilityId !== "guild-sheet")) return;
    const previous=guildSheets.get(sheet.id), now=Date.now();
    if (previous && previous.anchor===sheet.children[0] && previous.time+80>now) return;
    const nodes = descendants(sheet, 13, 450);
    if (!nodes.some(n => n.accessibilityId === "guild-sheet" || n.accessibilityId === "guild-sheet-name" || n.accessibilityId === "tab-invite") &&
        !nodes.some(n => children(n).length >= 3 && children(n).length <= 5 &&
          children(n).every(tile => readableRow(tile) && descendants(tile,4,12).some(c => kindOf(c) === "image")))) return;
    if (guildSheets.size>32) guildSheets.clear();
    guildSheets.set(sheet.id,{anchor:sheet.children[0],time:now});
    ui.update(sheet.id, {background: conversation.menu, handleColor: palette.handle});
    for (const n of nodes) {
      if (n.accessibilityId === "guild-sheet" || ["scroll","list"].includes(kindOf(n)) ||
          (n.id !== sheet.id && !interactive(n) && original(n)?.opaque && !original(n)?.horizontal &&
           n.children.length && ["view","stack"].includes(kindOf(n)) && descendants(n,3,18).some(interactive))) {
        ui.update(n.id,{background:conversation.menu,bg:0});
      }
      const pieces = children(n);
      if (!pieces.length) continue;
      const quick = original(n)?.horizontal && pieces.length >= 3 && pieces.length <= 5 && pieces.every(tile => actionIn(tile));
      if (quick) {
        for (const tile of pieces) {
          const button = actionIn(tile);
          const image = descendants(button,4,12).find(c => kindOf(c) === "image");
          if (!image) continue;
          let face = image;
          for (let p=parent(face); p && p.id !== tile.id && p.id !== n.id; p=parent(p)) {
            if (descendants(p,3,12).some(c => kindOf(c) === "text")) break;
            face=p;
          }
          if (face.id !== image.id) {
            ui.update(face.id,{...clearFill,bg:0,background:conversation.control,radius:14});
            for (let child=parent(image); child && child.id!==face.id; child=parent(child))
              ui.update(child.id,{...clearFill,bg:0});
          }
          ui.update(image.id,{...clearFill,bg:0,tint:palette.accent});
          for (const label of descendants(tile,4,16)) if (kindOf(label) === "text") ui.update(label.id,{color:palette.ink});
        }
      } else if (pieces.every(c => divider(c) || readableRow(c)) && pieces.some(readableRow)) {
        styleGroup(n, readableRow);
        for (const row of pieces.filter(readableRow)) {
          clearRowFace(row);
          ui.update(row.id,{background:conversation.control});
          const control = actionIn(row);
          const toggle = switchParts(control) || switchParts(row);
          if (toggle) tintSwitch(original(control)?.role === "switch" ? control : row,toggle);
        }
      }
    }
    rememberLayout("guild-options",sheet);
    return true;
  }

  let guildWatch;
  function stopGuildWatch() {
    if (guildWatch) {guildWatch(); guildWatch=null;}
  }
  function openingGuild() {
    stopGuildWatch();
    const until=Date.now()+1800;
    guildWatch=ui.onNode({prefix:""}, stamp => {
      if (Date.now()>until) {stopGuildWatch(); return;}
      const n=ui.node(stamp.id);
      if (n?.sheet!=null && guildOptions(n)) stopGuildWatch();
    });
  }

  const dmControls = ["dm-new-message","dm-add-friends","dm-search"];
  function dmActions(anchor) {
    if (anchor.accessibilityId === "dm-new-message") {
      paintButton(actionIn(anchor) || anchor,palette.accent,palette.onAccent);
      return;
    }
    const roots = [];
    if (dmControls.includes(anchor.accessibilityId)) {
      let branch = anchor;
      for (let i=0; branch && i<4; i++,branch=parent(branch)) roots.push(branch);
    } else {
      let branch = ui.node(anchor.list);
      if (!branch) return;
      roots.push(...children(branch).slice(0,1));
      for(let i=0; branch && i<3; i++,branch=parent(branch)) {
        const host=parent(branch);
        if (!shellNode(host)) break;
        roots.push(...children(host).slice(0,host.children.indexOf(branch.id)));
      }
    }
    for (const root of roots) for (const n of descendants(root,5,42)) {
      if (!original(n)?.horizontal || n.children.length !== 3) continue;
      const buttons = children(n).map(actionIn);
      if (buttons.some(b => !b)) continue;
      const parts = buttons.map(b => descendants(b,4,12));
      if (!parts.every(kids=>kids.some(c=>kindOf(c)==="image")) ||
          parts[0].some(c=>kindOf(c)==="text") || !parts[1].some(c=>kindOf(c)==="text") || parts[2].some(c=>kindOf(c)==="text")) continue;
      paintButton(buttons[2],palette.accent,palette.onAccent);
      return;
    }
  }

  const inboxPages = ["inbox-screen","inbox-feed","inbox-page"];
  const inboxRows = ["inbox-row","inbox-section","inbox-title","inbox.title","recent-activity-text"];

  const requestActions = {prefix:"request-actions-"};
  function paintRequestButton(slot, button, fill, ink, primaryLabel) {
    paintButton(button, fill, ink);
    // Some notification rows round and paint an enclosing slot.
    let face = button;
    for (let n = button; n && n.id !== slot.id;) {
      n = parent(n);
      if (!n) break;
      const surface = original(n);
      if (surface?.brandFill || (surface?.topLeft && (surface.opaque || surface.backplate))) {
        face = n;
        ui.update(n.id, buttonPaint(fill));
      }
    }
    if (primaryLabel) primaryAction(face, primaryLabel, original(face)?.topLeft || 8);
  }

  function requestPair(n, group, feed) {
    const slots = children(n);
    if (slots.length !== 2) return false;
    const buttons = slots.map(actionIn);
    if (!buttons.every(Boolean)) return false;
    const named = group || slots[1].accessibilityId === "ignore" || buttons[1].accessibilityId === "ignore";
    if (!named && !(feed && buttons.every(b => shellNode(b) && buttonLabel(b)))) return false;
    const labels = buttons.map(actionLabel);
    if (!labels.every(Boolean)) return false;
    paintRequestButton(slots[0],buttons[0],palette.accent,palette.onAccent,labels[0]);
    paintRequestButton(slots[1],buttons[1],palette.pressed,palette.ink);
    return true;
  }

  function inbox(anchor) {
    let root = anchor;
    for (let n = anchor, depth = 0; n && n.id !== ui.root() && depth < 18; n = parent(n), depth++) {
      if (inboxPages.includes(n.accessibilityId)) root = n;
    }
    const isRoot = inboxPages.includes(root.accessibilityId);
    if (isRoot) ui.update(root.id,{...flat,background:conversation.body});
    const queue = [[anchor, null, 0, false]];
    for (let i = 0; i < queue.length && i < 640; i++) {
      const [n, inActions, depth, inFeed] = queue[i];
      const id = n.accessibilityId || "", kind = kindOf(n);
      const named = id.startsWith(requestActions.prefix);
      const group = named ? n : inActions;
      const feed = inFeed || (isRoot && ["list","scroll"].includes(kind));
      if ((named || original(n)?.horizontal) && requestPair(n,group,feed)) continue;
      if (inboxPages.includes(id) || (isRoot && ["list","scroll"].includes(kind))) {
        ui.update(n.id,{...flat,background:conversation.body});
      } else if (isRoot && !named && !inActions && !interactive(n) && ["view","stack"].includes(kind) &&
          (original(n)?.opaque || original(n)?.backplate) && !original(n)?.topLeft) {
        ui.update(n.id,{background:0,backgroundGradient:null});
      }
      if (id === "inbox-title" || id === "inbox.title") {
        for (const title of descendants(n,3,12)) if (kindOf(title) === "text") ui.update(title.id,{color:palette.ink});
      }
      if (depth < 14) for (const child of children(n)) queue.push([child,group,depth+1,feed]);
    }
    if (isRoot) rememberLayout("inbox",root);
  }

  const expressionRoots = ["xp-sheet", "xp-sheet-content", "xp-content"];
  const expressionGrids = ["xp.grid", "xp-grid", "xp-gif", "expression-rail"];
  const channelRoots = ["channel.details", "channel-details", "channel-details-pages"];
  const memberMatch = { prefix: "channel.details.member:" };
  const segmentMatch = { prefix: "xp-tabs-control:segment:" };
  const expressionBars = ["xp-tabs-control", "xp-tabs"];
  const searchBars = ["search-tabs", "search-tabs-row"];
  const searchRoots = ["search-root", "search-screen", "search-frame", "search-stack"];
  const searchAnchors = [...searchRoots, "search-pages", "search-page", "search-results", "search.filters"];
  const tabBars = [...expressionBars, ...searchBars, "channel-details-tab-bar", "members-tabs",
    "profile-edit-tab-bar", "profile-refresh-tab-bar", "nitro-home-tabs-bar"];
  const panelPagers = ["channel-details-pages", "search-pages", "you-tab-pages", "you-tab-pager",
    "profile-edit-pages", "profile-refresh-pages"];
  const panelSearch = ["search.input", "search-field", "expression.search", "expression-search", "xp-search", "channel-details-search-bar"];
  const detailHeader = ["channel-details-header", "channel-details-nav-bar", "channel-details-information"];
  const panelShells = [...expressionRoots, ...expressionGrids, "xp-handle", ...channelRoots, ...detailHeader];
  const panelAnchors = [...panelShells, ...panelSearch, ...tabBars, ...searchAnchors];
  const panelMatches = [...panelAnchors, segmentMatch, memberMatch];

  function panelAncestor(node, names) {
    for (let n = node, i = 0; n && i < 12; n = parent(n), i++)
      if (names.includes(n.accessibilityId)) return n;
    return null;
  }

  // Test the client's fill, not the colour M3E last wrote. Preserve transparent
  // layers, member profile artwork and the guild's custom colours.
  function panelFill(node, color, force = false) {
    const s = original(node), fill = s?.fill;
    if (!s || s.gradient || !["view", "stack", "scroll", "list", "hscroll"].includes(kindOf(node))) return;
    if (fill != null ? !neutralSurface(fill) : !force) return;
    ui.update(node.id, { background: color, bg: 0, blur: null });
  }

  function paintMember(row) {
    // A recycled member can be named on its press target inside a shared card.
    // Only walk outwards. Avatar, role name, status, and decoration are children.
    for (let n = row, i = 0; n && i < 7 && n.id !== ui.root(); n = parent(n), i++) {
      if (channelRoots.includes(n.accessibilityId)) break;
      const list = ["list", "scroll"].includes(kindOf(n));
      panelFill(n, list ? palette.canvas : palette.row, n === row && !original(n)?.gradient);
      if (list || n.children.length > 3 || (n !== row && n.accessibilityId)) break;
    }
  }

  // The server header has a back control, the field and the filters control.
  // The field contains an independent border, a magnifier and a scrolling
  // query with optional chips. The input alone can be arbitrarily narrow.
  function toolbarField(anchor) {
    for (let n = anchor, i = 0; n && n.id !== ui.root() && i < 14; n = parent(n), i++) {
      if (n.children.length !== 3 || !original(n)?.horizontal) continue;
      const [back, field, filters] = children(n);
      if (!field || !filters || !shellNode(field)) continue;
      const named = contains(filters, c => c.accessibilityId === "search.filters", 4);
      if (!named && !(anchor.accessibilityId === "search.input" && interactive(back) && field.children.length === 1 &&
          contains(filters, interactive, 3) && contains(filters, c => kindOf(c) === "image", 4))) continue;
      if (!interactive(back) && !contains(back, c => kindOf(c) === "image", 3)) continue;
      if (anchor.accessibilityId === "search.filters" || anchor.id === field.id || childOf(anchor, field.id)) return field;
    }
  }

  // The field ID can be on the input itself. Its magnifier is in a sibling
  // branch and the focus stroke may live another level above that row.
  function searchBox(anchor) {
    const toolbar = toolbarField(anchor);
    if (toolbar) return toolbar;
    const icon = n => kindOf(n) === "image" || iconBranch(n);
    let box = anchor, foundIcon = false;
    for (let n = anchor, i = 0; n && i < 7; n = parent(n), i++) {
      const up = parent(n);
      if (!shellNode(up) || panelShells.includes(up.accessibilityId) ||
          searchRoots.includes(up.accessibilityId) || up.children.length > 4) break;
      const siblings = children(up).filter(c => c.id !== n.id);
      if (siblings.length) {
        if (foundIcon || !siblings.every(c => c.accessibilityId !== "search.filters" &&
            (icon(c) || !c.children.length && shellNode(c))) ||
            !siblings.some(c => icon(c) && !interactive(c))) break;
        foundIcon = true;
      }
      box = up;
    }
    return box;
  }

  function paintPanelSearch(anchor, box = searchBox(anchor), rail = null) {
    const clear = clearBacking();
    const nodes = descendants(box, 13, 72);
    const input = nodes.find(n => kindOf(n) === "input" || n.accessibilityId === searchId || n.accessibilityId === "search.input");
    const outlined = input && input.id !== box.id ? outlinedSearch(input, box.id) : null;
    const fill = outlined && (input.accessibilityId === searchId || panelAncestor(input, expressionRoots) ||
      input.accessibilityId === "expression.search") ? conversation.control : palette.row;
    const surface = { ...roundBacking(22), background: fill, clip: true };
    if (rail) {
      // Use the host margins so focusing or reopening the picker cannot add the gap twice.
      const [left, top, right, bottom] = original(box)?.margin ?? [0, 0, 0, 0];
      const belowTabs = original(rail)?.margin?.[3] ?? 0;
      surface.margin = [left, Math.max(top, 8 - belowTabs), right, bottom];
    }
    for (const node of nodes) {
      const kind = kindOf(node);
      const shape = node.id === box.id ? surface : clear;
      if (node.id === outlined?.overlay.id) suppressDecoration(node);
      else if (kind === "input" || node.id === input?.id || node.accessibilityId === "expression.search") {
        keepPaint(node.id, { ...shape, color: palette.ink, placeholderColor: palette.muted,
          selectionColor: palette.accent });
      } else if (kind === "text") ui.update(node.id, { color: palette.muted });
      else if (kind === "image") ui.update(node.id, { tint: palette.muted });
      else if (["view", "stack", "hscroll", "scroll"].includes(kind)) {
        const chip = node.accessibilityId === "search-chip" ||
          (node.id !== box.id && input && interactive(node) && !childOf(input, node.id) && actionLabel(node));
        if (chip) ui.update(node.id, { ...roundBacking(12), background: palette.track, activeBackground: palette.pressed });
        else if (node.id === box.id || node.id === outlined?.frame.id) keepPaint(node.id, shape);
        else ui.update(node.id, shape);
      }
    }
    rememberLayout("panel-search", box, 12);
  }

  // Segment names survive builds that omit the surrounding control's ID.
  // The moving thumb can sit in a parallel layer behind the hit targets.
  function segmentBar(segment) {
    const named = expressionParts(segment)?.rail || panelAncestor(segment, expressionBars);
    if (named) return named;
    for (let n = parent(segment), d = 0; n && d < 5 && shellNode(n); n = parent(n), d++) {
      if (expressionRoots.includes(n.accessibilityId)) break;
      if (n.children.length < 2) continue;
      const items = descendants(n, 4, 32).filter(c => c.accessibilityId?.startsWith(segmentMatch.prefix));
      if (items.length < 2) continue;
      const stack = parent(n);
      return kindOf(stack) === "stack" && stack.children.length === 2 &&
        !expressionRoots.includes(stack.accessibilityId) ? stack : n;
    }
  }

  // A horizontal tab scroller may have one or two passive fade siblings.
  // They inherit the app's stock surface even after the bar is recoloured.
  function clearTabFades(bar) {
    let scroll = bar;
    for (let i = 0; scroll && i < 3 && kindOf(scroll) !== "hscroll"; i++) {
      if (scroll.id === ui.root()) return;
      scroll = parent(scroll);
    }
    if (kindOf(scroll) !== "hscroll") return;
    ui.update(scroll.id, { scrollFade: [] });
    for (let branch = scroll, i = 0; branch && i < 3; branch = parent(branch), i++) {
      const host = parent(branch);
      if (!shellNode(host) || host.children.length > 3 || interactive(host)) break;
      const edges = children(host).filter(n => n.id !== branch.id);
      if (!edges.length) continue;
      if (!edges.every(n => ["stack", "view"].includes(kindOf(n)) && !interactive(n) &&
          !n.children.length && original(n)?.gradient)) break;
      for (const edge of edges) suppressDecoration(edge);
      break;
    }
  }

  const tabOwners = new Map();
  function panelBar(node) {
    for (let n = node, i = 0; n && i < 8; n = parent(n), i++) {
      const owner = tabOwners.get(n.id);
      if (owner) {
        if (childOf(n, owner.id)) return ui.node(owner.id);
        tabOwners.delete(n.id);
      }
      if (expressionBars.includes(n.accessibilityId)) return expressionParts(n)?.rail || n;
      if (n.accessibilityId === "search-tabs-row" && parent(n)?.accessibilityId === "search-tabs") return parent(n);
      if (tabBars.includes(n.accessibilityId)) return n;
      if (n.accessibilityId?.startsWith(segmentMatch.prefix)) return segmentBar(n);
    }
  }

  function paintPanelTabs(bar, pressed, page, mode) {
    const nodes = descendants(bar, 11, 100);
    let tabs = nodes.filter(n => n.accessibilityId?.startsWith(segmentMatch.prefix));
    const hasSegments = tabs.length > 0;
    if (tabs.length < 2) tabs = nodes.filter(n => original(n)?.role === "tab");
    if (tabs.length < 2) tabs = nodes.filter(n => n.id !== bar.id && interactive(n) && actionLabel(n));
    if (tabs.length < 2) return;
    const prior = tabOwners.get(tabs[0].id);
    const same = prior?.id === bar.id;
    const own = mode?.own ? mode : same && prior.own;
    const skin = own?.colors || palette;
    const picker = mode === "picker" || hasSegments || expressionBars.includes(bar.accessibilityId) ||
      (same && prior.picker) || !!panelAncestor(bar, expressionRoots);
    const labels = tabs.map(actionLabel);
    const pressedIndex = pressed ? tabs.findIndex(t => t.id === pressed.id || childOf(pressed, t.id)) : -1;
    const selected = tabs.findIndex(n => original(n)?.selected ?? n.checked);
    // Some search strips only send press/page events. Keep that choice when
    // focusing the field again, until the host supplies a selected state.
    const previous = same ? tabs.findIndex(n => n.id === prior.selected) : -1;
    let active = selected >= 0 ? selected : previous;
    if (pressedIndex >= 0) active = pressedIndex;
    else if (Number.isInteger(page) && page >= 0 && page < tabs.length) active = page;
    else if (active < 0) active = 0;
    const scroll = nodes.find(n => kindOf(n) === "hscroll");
    clearTabFades(scroll || bar);
    if (tabOwners.size > 96) tabOwners.clear();
    const owner = { id: bar.id, selected: tabs[active].id, picker, own };
    const row = parent(tabs[0]);
    const center = { align: "center", justify: "center", gravity: "center" };
    ui.update(bar.id, { ...segmentTrack(), background: own?.colors?.track ?? conversation.control,
      ...(!picker && { minHeight: 44, padding: [4, 4, 4, 4] }) });
    // In the picker the native thumb is an entire stack with three cells
    // behind the buttons. Page strips instead have a trailing 2dp underline.
    for (const n of nodes) {
      if (n.id === bar.id || tabs.some(t => t.id === n.id) || !["view", "stack", "hscroll"].includes(kindOf(n))) continue;
      const height = original(n)?.height;
      const thumb = picker && !interactive(n) && (
        (n.parent === row.id && kindOf(n) === "stack") ||
        (n.parent === row.parent && n.id !== row.id && kindOf(parent(row)) === "stack")
      );
      const underline = !n.children.length && height > 0 && height <= 3 && !interactive(n);
      if (thumb || underline) suppressDecoration(n);
      else ui.update(n.id, { ...clearBacking(), ...(n.id === row.id && !picker &&
        { align: "center", gap: 0, padding: 0, margin: 0 }) });
    }
    tabs.forEach((tab, i) => {
      tabOwners.set(tab.id, owner);
      const on = i === active, inset = own ? 8 : 12;
      keepPaint(tab.id, { ...roundBacking(22), ...center, background: on ? skin.accent : 0,
        activeBackground: palette.pressed, ...(!picker && {
          minHeight: 36, height: 36, margin: 0, padding: [inset, 0, inset, 0],
        }) });
      if (labels[i]) keepPaint(labels[i].id, {
        worklet: null, textAlign: "center", gravity: "center", padding: 0, margin: 0,
        color: on ? skin.onAccent : own?.colors ? profileInk(skin.track) : palette.muted,
      });
    });
    rememberLayout(own ? "own-tabs" : picker ? "expression-tabs" : "page-tabs", bar, 10);
    return true;
  }

  function pickerHandle(row) {
    const info = original(row);
    if (!info?.horizontal || !(info.height > 0 && info.height <= 28) || row.children.length !== 1) return;
    const grip = ui.node(row.children[0]), height = original(grip)?.height;
    if (shellNode(grip) && !grip.children.length && height > 0 && height <= 6) return grip;
  }

  // 360208 can expose only the sheet and a completely empty named stack
  // between the drag handle and the body. Resolve its siblings, not its fill.
  function expressionParts(anchor) {
    for (let n = anchor, i = 0; n && n.id !== ui.root() && i < 12; n = parent(n), i++) {
      const frame = n.children.length === 1 ? ui.node(n.children[0]) : n;
      if (frame?.children.length !== 3) continue;
      const [row, spacer, body] = children(frame);
      const grip = pickerHandle(row);
      if (!grip || kindOf(spacer) !== "stack" || spacer.children.length || body?.children.length !== 4) continue;
      const [rail, field, grid, footer] = children(body);
      if (rail?.children.length !== 1 || !original(field)?.horizontal ||
          kindOf(grid) !== "stack" || !shellNode(footer)) continue;
      return { sheet: parent(frame), grip, rail, field, grid, footer };
    }
  }

  function paintExpression(node) {
    const parts = expressionParts(node);
    if (parts) {
      const { sheet, grip, rail, field, grid, footer } = parts;
      panelFill(sheet, palette.sheet, true);
      ui.update(grip.id, { background: palette.handle, bg: 0 });
      paintPanelTabs(rail, null, undefined, "picker");
      paintPanelSearch(field, field, rail);
      panelFill(grid, palette.sheet);
      const [viewport, fade] = children(grid);
      if (viewport) panelFill(viewport, palette.sheet);
      if (fade && !fade.children.length && original(fade)?.gradient && original(fade).height <= 12)
        ui.update(fade.id, { ...gradients, background: 0 });
      panelFill(footer, palette.sheet, true);
      rememberLayout("expression-picker", sheet, 8);
      return true;
    }
    if (expressionGrids.includes(node.accessibilityId)) panelFill(node, palette.sheet, true);
    if (!expressionRoots.includes(node.accessibilityId) || !node.children.length) return false;
    panelFill(node, palette.sheet, true);
    for (const n of descendants(node, 3, 32)) {
      const grip = pickerHandle(n);
      if (grip) ui.update(grip.id, { background: palette.handle, bg: 0 });
    }
    rememberLayout("expression-picker", node, 8);
    return false;
  }

  function searchPage(anchor) {
    const named = panelAncestor(anchor, ["search-root", "search-screen"]);
    if (named) return named;
    // Older builds expose only search.input and search.filters. Stop at the
    // nearest column that also contains the tabs or the results viewport.
    for (let n = parent(anchor), i = 0; shellNode(n) && i < 9; n = parent(n), i++) {
      if (n.accessibilityId && !panelSearch.includes(n.accessibilityId) && !searchRoots.includes(n.accessibilityId)) break;
      if (n.children.length < 2 || original(n)?.horizontal) continue;
      if (children(n).some(c => !childOf(anchor, c.id) && c.id !== anchor.id &&
          descendants(c, 3, 24).some(x => ["hscroll", "list", "scroll"].includes(kindOf(x)) ||
            original(x)?.role === "tablist" || original(x)?.role === "tab"))) return n;
    }
    return panelAncestor(anchor, searchRoots);
  }

  function searchTabStrip(n) {
    if (searchBars.includes(n.accessibilityId) || original(n)?.role === "tablist") return true;
    const row = original(n)?.horizontal && n.children.length >= 2 &&
      !interactive(n) && children(n).filter(c => original(c)?.role === "tab").length >= 2;
    if (!row && kindOf(n) !== "hscroll") return false;
    if (n.accessibilityId === profilePager || panelPagers.includes(n.accessibilityId)) return false;
    const items = descendants(n, 5, 44);
    if (items.filter(c => original(c)?.role === "tab").length >= 2) return true;
    // Unlabelled rails can also contain a single animated underline. Exclude
    // the horizontal media previews that appear below the search suggestions.
    if (items.some(c => kindOf(c) === "image")) return false;
    const buttons = items.filter(c => interactive(c) && actionLabel(c));
    return buttons.length >= 2 && (buttons.some(c => original(c)?.selected || c.checked) ||
      items.some(c => shellNode(c) && !c.children.length && original(c)?.height > 0 && original(c).height <= 3));
  }

  function paintSearchPage(anchor) {
    const page = searchPage(anchor);
    if (!page) {
      const box = toolbarField(anchor);
      if (box) paintPanelSearch(anchor, box);
      return !!box;
    }
    const field = ui.findDown(page.id, "search.input", 16);
    const input = field != null ? ui.node(field) : null;
    const filterId = ui.findDown(page.id, "search.filters", 9);
    const box = (filterId != null && toolbarField(ui.node(filterId))) || (input && searchBox(input));
    const queue = [[page, 0]];
    for (let i = 0; i < queue.length && i < 88; i++) {
      const [n, depth] = queue[i], id = n.accessibilityId, kind = kindOf(n);
      if (n.id === box?.id || panelSearch.includes(id)) continue;
      if (searchTabStrip(n)) {
        paintPanelTabs(n);
        continue;
      }
      if (interactive(n) || ["image", "text", "input", "markup"].includes(kind)) continue;
      if (id === "search-gradient") ui.update(n.id, { ...plainSurface, blur: null });
      else panelFill(n, palette.canvas, n.id === page.id);
      if (depth < 6 && !["list", "scroll", "hscroll"].includes(kind))
        for (const kid of children(n).slice(0, 10)) queue.push([kid, depth + 1]);
    }
    if (box) paintPanelSearch(input || anchor, box);
    rememberLayout("server-search", page, 7);
    return !!box;
  }

  function paintPanel(node) {
    const name = node.accessibilityId || "";
    if (name.startsWith(memberMatch.prefix)) return paintMember(node);
    if (searchAnchors.includes(name)) return paintSearchPage(node);
    if (panelSearch.includes(name)) {
      if ((name === "search.input" || name === "search-field") && paintSearchPage(node)) return;
      if (["expression.search", "expression-search", "xp-search"].includes(name) && paintExpression(node)) return;
      return paintPanelSearch(node, outlinedSearch(node)?.frame);
    }
    if (name.startsWith(segmentMatch.prefix) || tabBars.includes(name)) {
      const bar = panelBar(node);
      if (bar) paintPanelTabs(bar);
      return;
    }
    if (expressionRoots.includes(name) || expressionGrids.includes(name) || name === "xp-handle") return paintExpression(node);
    const color = palette.canvas;
    panelFill(node, color, true);
    const queue = [[node, 0]];
    for (let i = 0; i < queue.length && i < 90; i++) {
      const [n, depth] = queue[i];
      if (n !== node) {
        const id = n.accessibilityId || "";
        if (panelSearch.includes(id) || panelShells.includes(id) ||
            id.startsWith(memberMatch.prefix) || id.startsWith("message.")) continue;
        if (id === "channel-details-tab-bar" || searchTabStrip(n)) {
          paintPanelTabs(n);
          continue;
        }
        if (interactive(n)) {
          if (depth <= 5 && actionLabel(n)) panelFill(n, palette.row);
          continue;
        }
        if (depth <= 5) panelFill(n, color);
      }
      // The channel navigator can push the strip below six wrappers. Look
      // through those wrappers without recolouring their unrelated contents.
      if (depth < 15 && ["navigator", "stack", "view", "scroll"].includes(kindOf(n)))
        for (const kid of children(n).slice(0, 12)) queue.push([kid, depth + 1]);
    }
    if (channelRoots.includes(name)) rememberLayout("channel-details", node, 6);
  }

  function refreshPanelPage(event) {
    const pages = ui.node(event.node);
    if (!pages) return;
    const id = pages.accessibilityId;
    const index = event.payload?.index ?? event.payload;
    if (id === "channel-details-pages") {
      const root = panelAncestor(parent(pages), channelRoots);
      forLive("channel-details-tab-bar", bar => {
        if (!root || childOf(bar, root.id)) paintPanelTabs(bar, null, index);
      });
    }
    // The bar and its pager are separate siblings. Match the innermost
    // column, even when neither the pager nor the tab controls have names.
    if (!panelPagers.includes(id) &&
        (id || kindOf(pages) !== "hscroll" || searchTabStrip(pages))) return;
    const bars = [...new Set(tabOwners.values())].map(o => ui.node(o.id)).filter(Boolean);
    for (let n = pages, i = 0; n && i < 5; n = parent(n), i++) {
      const host = parent(n);
      if (!host || host.id === ui.root() || ["navigator", "hscroll", "list"].includes(kindOf(host))) break;
      const match = bars.find(bar => {
        const lane = childOf(bar, host.id);
        return lane && lane.id !== n.id && host.children.indexOf(lane.id) < host.children.indexOf(n.id);
      });
      if (match) {
        if (match.accessibilityId !== "channel-details-tab-bar") paintPanelTabs(match, null, index);
        return;
      }
    }
  }

  const mediaActions = ["mk-photos", "mk-poll", "mk-thread", "mk-apps", "mk-files"];
  const mediaBars = ["mk-bar", "mk-bar-wrap", "mk-accessories", "mk-footer"];
  const pickerAnchors = ["media-grid", "media-camera", "mk-handle", "mk-sheet", "mk-content",
    "mk-background", "media-empty-action", ...mediaActions, ...mediaBars];
  let mediaSheet = null;

  function paintMediaBar(row) {
    const buttons = children(row);
    if (buttons.length < 3 || buttons.length > 6 || !original(row)?.horizontal ||
        !buttons.every(n => contains(n, interactive, 2) && actionLabel(n) &&
          contains(n, c => kindOf(c) === "image", 4))) return false;
    ui.update(row.id, { ...roundBacking(24), background: palette.row });
    for (let up = parent(row), i = 0; shellNode(up) && i < 3 && up.children.length === 1 &&
        !interactive(up) && !["mk-content", "mk-sheet"].includes(up.accessibilityId); up = parent(up), i++) {
      ui.update(up.id, clearBacking());
    }
    for (const button of buttons) {
      const nodes = descendants(button, 5, 20);
      const selected = nodes.some(n => original(n)?.selected || n.checked);
      for (const n of nodes) {
        const kind = kindOf(n);
        if (kind === "image") ui.update(n.id, { tint: selected ? palette.accent : palette.ink });
        else if (kind === "text") ui.update(n.id, { color: selected ? palette.accent : palette.ink });
        else if (kind === "view" || kind === "stack") ui.update(n.id, {
          ...roundBacking(18), background: selected && n.id === button.id ? palette.track : 0,
          activeBackground: palette.pressed,
        });
      }
    }
    rememberLayout("attachment-actions", row, 6);
    return true;
  }

  // The toolbar floats over the grid and can be a sibling of the sheet.
  // Don't walk into list cells, which contain thumbnails and checkboxes.
  function findMediaBar(root) {
    const queue = [[root, 0]];
    for (let i = 0; i < queue.length && i < 42; i++) {
      const [n, depth] = queue[i];
      if (!["view", "stack", "hscroll"].includes(kindOf(n)) || n.children.length > 7) continue;
      if (paintMediaBar(n)) return true;
      if (depth < 5 && !interactive(n)) for (const c of children(n)) queue.push([c, depth + 1]);
    }
  }

  function mediaFrame(n) {
    // Unlike the expression sheet, the spacer precedes a handle with no
    // explicit hit-target height. The gallery lives down a single-child path.
    if (kindOf(n) !== "view" || n.children.length !== 3) return;
    const [space, grip, contents] = children(n);
    if (kindOf(space) !== "stack" || space.children.length || !original(grip)?.horizontal ||
        !interactive(grip) || grip.children.length !== 1 || !contents) return;
    const handle = ui.node(grip.children[0]);
    if (kindOf(handle) !== "view" || handle.children.length || !(original(handle)?.height > 0 && original(handle).height <= 6)) return;
    let grid = contents;
    const path = [];
    while (shellNode(grid) && !["list","scroll"].includes(kindOf(grid)) && grid.children.length === 1 && path.length < 6) {
      path.push(grid);
      grid = ui.node(grid.children[0]);
    }
    if (!["list", "scroll"].includes(kindOf(grid)) && grid?.accessibilityId !== "media-grid") return;
    return { space, grip, handle, path, grid };
  }

  function paintPicker(anchor, discovered = false) {
    const name = anchor.accessibilityId;
    if (menuAncestor(anchor) || panelAncestor(anchor, expressionRoots)) return;
    if (mediaBars.includes(name)) {
      if (findMediaBar(anchor)) return true;
      if (name === "mk-bar") ui.update(anchor.id, { ...roundBacking(24), background: palette.row });
      return;
    }
    if (mediaActions.includes(name)) {
      for (let n = parent(anchor), i = 0; shellNode(n) && i < 5; n = parent(n), i++)
        if (paintMediaBar(n)) return true;
      return;
    }
    if (name === "media-camera") {
      if (shellNode(anchor) && kindOf(anchor) !== "image") ui.update(anchor.id, { ...clearBacking(), background: palette.row });
      for (const n of descendants(anchor, 4, 12))
        if (kindOf(n) === "image") ui.update(n.id, { tint: palette.accent });
    }
    if (name === "mk-background" && !anchor.children.length && shellNode(anchor))
      ui.update(anchor.id, { ...clearBacking(), background: palette.sheet });
    for (let n = anchor, depth = 0; n && n.id !== ui.root() && depth < 11; n = parent(n), depth++) {
      if (n.accessibilityId === "composer" || kindOf(n) === "navigator") break;
      const face = n.children.length === 1 && kindOf(n) === "stack" ? ui.node(n.children[0]) : n;
      const parts = mediaFrame(face);
      if (!parts) continue;
      const { space, grip, handle, path, grid } = parts;
      const host = parent(face);
      if (discovered && grid.accessibilityId !== "media-grid" &&
          !(original(face)?.topLeft >= 8 && kindOf(host) === "stack" && host.children.length === 1)) continue;
      if (kindOf(host) === "stack" && host.children.length === 1 && host.id !== ui.root())
        ui.update(host.id, { ...clearBacking(), background: conversation.body });
      const radius = original(face)?.topLeft || 24;
      ui.update(face.id, { ...clearBacking(), ...barRadii(radius, 0), background: palette.sheet, clip: true });
      for (const layer of [space, grip, ...path, grid]) ui.update(layer.id, clearBacking());
      ui.update(handle.id, { background: palette.handle, bg: 0 });
      mediaSheet = { id: face.id, grid: grid.id };
      let branch = host;
      for (let i = 0; branch && i < 3; i++) {
        const up = parent(branch);
        if (!shellNode(up) || up.children.length > 6) break;
        if (children(up).some(c => c.id !== branch.id && findMediaBar(c))) break;
        branch = up;
      }
      rememberLayout("picker", host || face, 6);
      return true;
    }
  }

  function refreshPicker() {
    for (const name of pickerAnchors) forLive(name, paintPicker);
    if (!mediaSheet) return;
    const face = ui.node(mediaSheet.id);
    if (!face || mediaFrame(face)?.grid.id !== mediaSheet.grid) mediaSheet = null;
    else paintPicker(face);
  }

  let pendingPicker;
  function stopPickerWatch() {
    if (pendingPicker) { pendingPicker(); pendingPicker = null; }
  }

  function openingPicker() {
    stopPickerWatch();
    const until = Date.now() + 1500;
    // Labels on the photo grid may be localized. Only inspect newly mounted
    // rows during the user's explicit open action, then release the watcher.
    pendingPicker = ui.onNode({ prefix: "" }, stamp => {
      if (Date.now() > until) { stopPickerWatch(); return; }
      const n = ui.node(stamp.id);
      if (n && paintPicker(n, true) && mediaSheet && ui.node(mediaSheet.id)) stopPickerWatch();
    });
  }

  let bubbleSweepAt = 0;
  function styleChat(node) {
    if (node.list != null && (lastList !== node.list || Date.now() - bubbleSweepAt >= 120)) {
      sweepBubbles();
      bubbleSweepAt = Date.now();
    }
    if (node.list != null && node.list !== lastList) {
      const list = ui.node(node.list);
      if (list) {
        rememberLayout("chat-viewport", parent(list) || list);
        chatFooter(list);
        ui.update(list.id, { ...paneSurface(), scrollFade: [] });
        let joined = false;
        for (const name of [...headerNames, "search.entry"]) forLive(name, h => { if (joinHeaderAndList(h, list)) joined = true; });
        if (!joined) adjacentToolbar(list);
      }
      lastList = node.list;
      paintCallRows(ui.node(node.list));
    }
    paintBubble(node, paintEmbeds(node));
  }

  function apply(choice) {
    selectedScheme = choice;
    const dark = choice === "light" ? false : choice === "dark" ? true : !(system && system.dark === false);
    const next = colorsFor(dark);
    if (palette && activeDark === dark && Object.keys(next).every(k => next[k] === palette[k])) return;
    activeDark = dark;
    releasePaint();
    removeSkins(true);
    clearReplyPaint();
    palette = next;
    ui.setAccentPalette?.(palette.accent, palette.onAccent, palette.pressed);
    conversation = {
      header: palette.canvas,
      menu: dark ? palette.canvas : mix(palette.row, palette.canvas, 0.38),
      control: dark ? mix(palette.row, palette.accent, 0.055) : mix(palette.canvas, palette.accent, 0.065),
      userBar: palette.row,
      body: dark ? mix(palette.canvas, palette.row, 0.48) : palette.row,
      bubble: dark ? mix(palette.row, palette.accent, 0.055) : mix(palette.canvas, palette.accent, 0.045),
    };
    appearance?.setStatusBarColor?.(conversation.header, !dark);
    applyNativePalette(true);
    for (const remove of rules) remove();
    rules = [];
    lastList = lastSettings = null;
    recentGroups.clear();
    switchOwners.clear();
    seenPanels.clear();
    dmHeaders.clear(); guildSheets.clear();
    const textField = { ...flat, radius: 0, color: palette.ink, selectionColor: palette.accent, placeholderColor: palette.muted };
    for (const page of inboxPages) patch(page,{...flat,background:conversation.body});
    rules.push(ui.patchProps(requestActions,{addOn:["appeared"]}));
    rules.push(ui.patchProps(profilePager,{addOn:["appeared", "layout"]}));
    for (const name of [...panelAnchors, ...dockSlots, ...pickerAnchors, ...ownAnchors])
      rules.push(ui.patchProps(name, { addOn: ["appeared"] }));
    patch("composer", textField);
    patch(searchId, textField);
    patch("search.entry", { background: 0, activeBackground: palette.ripple, radius: 20, activeRadius: 20.5 });
    patch({ prefix: "message.timestamp:" }, { color: palette.muted });
    // A named chat-header may be only the middle title button. Its own fill
    // stays transparent while the toolbar and page backing supply the color.
    for (const name of headerNames) patch(name, { background: 0, borderWidth: 0 });
    patch("main-frame-gradient", gradients);
    forLive("main-frame-gradient", clearNamedFade);
    patch("main-tabs-frame-border", drawerEdge);
    patch("main-tabs-frame-border-clip", squareDrawerTop);
    forLive("main-tabs-frame-border", clearFrameBorder);
    patch("composer-floating", { ...plainSurface, blur: null, background: conversation.body });
    for (const name of headerNames) forLive(name, paintTopInset);
    forLive(channelPanel, styleChannelPanel);
    for (const name of guildHeads) forLive(name, styleGuildHeader);
    for (const name of chromeFrames) forLive(name, paintFrame);
    patch("guard-gradient", { ...plainSurface, blur: null, opacity: 0 });
    forLive("search.entry", styleHeader);
    forLive("composer", styleComposer);
    forLive(contextCancel, styleContext);
    forLive(searchId, settingsFromSearch);
    for (const [match,visit] of extraSurfaces) if (visit !== paintOwnPage) forLive(match,visit);
    refreshOwnPages();
    forLive(messageMatch, styleChat);
    forLive({ prefix: "message.author:" }, photoOnly);
    for (const match of panelMatches) forLive(match, paintPanel);
    refreshPicker();
    for (const name of ["date-divider", "unread-divider"]) forLive(name, clearLabelRules);
    forLive(menuMatch, styleMenu);
    forLive({ prefix: "phoenix." }, n => { if (menuAncestor(n)) styleMenu(n); });
    for (const match of sidebarMatches) forLive(match, styleSidebar);
    for (const key of dockSlots) forLive(key, paintUserDock);
    forLive("delete-message", maybeDialog);
    forLive({ prefix: "alert-title:" }, maybeDialog);
    forLive({ prefix: "embed:" }, styleNamedEmbed);
    forLive({ prefix: "settings-" }, settingsFromTitle);
    for (const name of channelSettings) forLive(name, channelSettingsChrome);
    forLive({ prefix: "phoenix-" }, detailRow);
    for (const name of detailMatches) forLive(name, detailRow);
    const groups = new Set();
    forLive(settingsMatch, node => {
      if (!groups.has(node.parent)) {
        groups.add(node.parent);
        styleSettings(node);
      }
    });
  }

  const settings = phoenix.settings.define({
    scheme: {
      type: "select", title: "外觀", description: "支援系統外觀的 Sunbird 可跟隨系統深淺，Android 12 以上使用系統莫奈色板。無色板時使用玫瑰配色。",
      default: "system", options: [{ value: "system", label: "跟隨系統" }, { value: "dark", label: "深色" }, { value: "light", label: "淺色" }],
      onChange: apply,
    },
    inspect: {
      type: "switch", title: "記錄介面結構", default: false,
      description: "在本機記錄元件的排列，供檢查漏色的位置。",
      onChange: value => {
        recordLayouts = value;
        if (!value) { layouts.clear(); return; }
        for (const name of [...headerNames, ...guildHeads]) forLive(name, h => rememberLayout(name, parent(parent(h)) || h));
        forLive(menuRoot, h => rememberLayout("message-menu", h));
        for (const name of [...expressionRoots, ...tabBars, "search.input", "expression.search"]) forLive(name, paintPanel);
        for (const name of dockSlots) forLive(name, paintUserDock);
        refreshOwnPages();
        for (const name of channelSettings) forLive(name, channelSettingsChrome);
        refreshPicker();
        if (lastList != null) rememberLayout("chat-viewport", parent(ui.node(lastList)));
        for (const id of seenPanels.keys()) rememberLayout("channel-pane", parent(ui.node(id)));
      },
    },
    copyLayout: {
      type: "button", title: "複製介面結構",
      onPress: () => phoenix.ui.copy(JSON.stringify({ version: "0.11.29", layouts: Object.fromEntries(layouts) })),
    },
  });
  recordLayouts = settings.inspect === true;
  const chromeFrames = ["main-tabs-frame-content", "main-tabs-frame-panels", "main-tabs-frame-border-clip",
    "main-tabs-dock-frame", "main-tabs-dock-frame-content", ...dockSlots];

  function clearFrameBorder(node) {
    if (node.id === ui.root()) return;
    // Some builds place the stroke and real content under the same named
    // clip. Strip the clip's own stroke even when it has interactive children.
    ui.update(node.id, { ...plainSurface, ...drawerEdge, ...(original(node)?.kind === "image" ? { tint: 0 } : {}) });
    const parts = children(node);
    for (const part of parts) {
      if (original(part)?.kind === "image" && !part.accessibilityId && !part.children.length &&
          !original(part)?.pressable && !pressable(part)) ui.update(part.id, { tint: 0 });
      else clearDrawerRule(part, true, true);
    }
  }

  function clearNamedFade(node) {
    const info = original(node);
    if (info && !info.pressable && !node.children.length && ["view", "image"].includes(info.kind)) {
      ui.update(node.id, { ...gradients, opacity: 0 });
    }
  }

  function paintFrame(frame) {
    const dock = /dock/.test(frame.accessibilityId || "");
    const tone = dock ? conversation.body : conversation.header;
    tintBacking(frame, tone);
    clearGradient(frame);
    // Under edge-to-edge Android the exposed inset is often an opaque child
    // of the frame. Restrict this pass to plain backings, never text or controls.
    for (const n of children(frame)) {
      const info = original(n);
      if (!info || info.pressable || !["view", "stack"].includes(info.kind)) continue;
      if (dock || n.accessibilityId === "main-frame-gradient") clearGradient(n);
      if (!n.children.length && info.height > 2 && info.height <= 64) tintBacking(n, tone);
    }
    if (dock) paintUserDock(frame);
  }

  function styleGuildHeader(node) {
    applyNativePalette();
    paintToolbar(node);
    for (let n = parent(node), i = 0; n && i < 12 && n.id !== ui.root(); i++, n = parent(n)) {
      if (n.accessibilityId === channelPanel) { styleChannelPanel(n); break; }
    }
    // A guild header can mount before any named channel row. Find the
    // adjacent viewport within this column while the two are on screen.
    let branch = node;
    for (let i = 0; i < 6; i++) {
      const frame = parent(branch);
      if (!frame || frame.id === ui.root() || !["view", "stack"].includes(original(frame)?.kind) ||
          frame.children.length > 8) break;
      for (const sibling of children(frame)) {
        if (sibling.id === branch.id) continue;
        let view = sibling;
        for (let d = 0; d < 4 && view?.children.length === 1 && ["view","stack"].includes(original(view)?.kind); d++) {
          view = ui.node(view.children[0]);
        }
        if (!view || !["list","scroll"].includes(original(view)?.kind)) continue;
        if (!children(view).slice(0, 8).some(n => contains(n, c => /^(?:navigation\.(?:channel|category):|dm\.row:)/.test(c.accessibilityId || ""), 3))) continue;
        paintChannelPane(view);
      }
      branch = frame;
    }
    for (const id of seenPanels.keys()) {
      const list = ui.node(id);
      if (list) joinHeaderAndList(node, list, true);
    }
    paintGuildSeam(node);
    if (node.accessibilityId === "guild.menu") clearDrawerEdges(parent(node));
    if (recordLayouts) rememberLayout("guild-header", parent(parent(node)) || parent(node) || node);
  }
  watch("main-tabs-frame-border", clearFrameBorder);
  watch("main-frame-gradient", clearNamedFade);
  for (const name of chromeFrames) watch(name, paintFrame);
  watch(channelPanel, styleChannelPanel);
  for (const name of guildHeads) watch(name, styleGuildHeader);
  for (const name of headerNames) watch(name, paintTopInset);
  watch(contextCancel, styleContext);
  watch("delete-message", maybeDialog);
  watch({ prefix: "alert-title:" }, maybeDialog);
  watch({ prefix: "phoenix." }, n => { if (menuAncestor(n)) styleMenu(n); });
  watch("search.entry", styleHeader);
  watch("composer", styleComposer);
  const extraSurfaces = [
    ...["create-thread","empty-chat"].map(n => [n,namedThreadButton]),
    ...dmControls.map(n => [n,dmActions]),
    ...["guild-sheet","guild-sheet-name","tab-invite","tab-settings"].map(n => [n,guildOptions]),
    ...[...inboxPages,...inboxRows,requestActions].map(n => [n,inbox]),
    ["social-tabs",paintTabs], [profilePager,paintProfile],
    ...ownAnchors.map(name => [name,paintOwnPage]),
    ...["social-sensitive","social-spam","social-sharing","social-servers","social-pages","social-pager","privacy-request","privacy-profile"].map(n => [n,preferenceSection]),
  ];
  for (const [match,visit] of extraSurfaces) watch(match, visit);
  for (const hint of ["profile-sheet", "profile-name", "profile-banner", "profile-tabs", "profile-tab-pager"]) watch(hint, () => forLive(profilePager, paintProfile));
  watch("ignore", n => {
    for (let p = parent(n), d = 0; p && d < 8; p = parent(p), d++) {
      if (p.accessibilityId?.startsWith(requestActions.prefix)) { inbox(p); break; }
    }
  });
  for (const match of panelMatches) watch(match, paintPanel);
  for (const name of pickerAnchors) watch(name, paintPicker);
  watch({ prefix: "message.author:" }, photoOnly);
  watch(searchId, settingsFromSearch);
  for (const name of toolNames) watch(name, () => forLive("composer", styleComposer));
  watch(menuMatch, styleMenu);
  watch(settingsMatch, styleSettings);
  watch({ prefix: "settings-" }, settingsFromTitle);
  for (const name of channelSettings) watch(name, channelSettingsChrome);
  watch({ prefix: "phoenix-" }, detailRow);
  for (const name of detailMatches) watch(name, detailRow);
  for (const match of sidebarMatches) watch(match, styleSidebar);
  function refreshMessageMedia(node) {
    const row = node.list != null && childOf(node, node.list);
    if (!row || node.sheet != null) return;
    const id = ui.findDown(row.id, messageMatch, 10);
    const content = id == null ? null : ui.node(id);
    if (content) paintBubble(content, paintEmbeds(content));
    else {
      const author = ui.findDown(row.id, { prefix: "message.author:" }, 9);
      if (author != null) photoOnly(ui.node(author));
    }
  }
  watch({ prefix: "embed:" }, node => { styleNamedEmbed(node); refreshMessageMedia(node); });
  for (const match of [{ prefix: "attachment:" }, { prefix: "message.attachments:" }, "mosaic", "embed-gallery"])
    watch(match, refreshMessageMedia);
  for (const name of ["date-divider", "unread-divider"]) watch(name, clearLabelRules);
  watch(messageMatch, n => { styleChat(n); if (pendingDialog > Date.now() && n.list == null && n.sheet == null) maybeDialog(n); });
  watchers.push(ui.onEvent("layout", e => {
    if (e.accessibilityId !== profilePager) return;
    const pager = ui.node(e.node), width = e.payload?.width;
    if (pager?.accessibilityId === profilePager && width > 0 && Number.isFinite(width) &&
        (profileViewport?.id !== pager.id || profileViewport.parent !== pager.parent || profileViewport.width !== width)) {
      profileViewport = { id: pager.id, parent: pager.parent, width };
      paintProfile(pager);
    }
  }));
  watchers.push(ui.onEvent("rowPressDown", startSwipe));
  watchers.push(ui.onEvent("rowSwipe", e => {
    const message = e.messageId || contextSource()?.message;
    if (!message) return;
    clearEditing();
    replyTarget = String(message);
    if (recordLayouts) for (const info of bubbles.values()) {
      if (info.name.endsWith(":" + replyTarget)) { rememberLayout("reply-swipe", ui.node(info.row), 8); break; }
    }
    forLive(contextCancel, styleContext);
  }));
  watchers.push(ui.onEvent("rowLongPress", e => {
    pickedMessage = e.messageId || pressedRow?.message || contextSource()?.message || null;
    if (recordLayouts && pickedMessage) {
      for (const info of bubbles.values()) {
        if (info.name.endsWith(":" + pickedMessage)) {
          rememberLayout("selected-message", ui.node(info.row), 10);
          break;
        }
      }
    }
  }));
  watchers.push(ui.onEvent("longPress", e => {
    const match = /^message\.(?:content|author|avatar|timestamp):(\d+)$/.exec(e.accessibilityId || "");
    if (e.messageId || match) pickedMessage = e.messageId || match[1];
  }));
  watchers.push(ui.onEvent("press", e => {
    const target = e.accessibilityId || menuTargets.get(e.node);
    const tapped = ui.node(e.node);
    const bar = panelBar(tapped);
    if (bar) paintPanelTabs(bar, tapped);
    if (tapped && profileSelection) {
      const pager = ui.node(profileSelection.pager);
      const parts = pager?.accessibilityId === profilePager && profileTabs(pager);
      if (!parts) { clearProfileFace(); profileSelection = null; }
      else if (childOf(tapped, parts.rail.id)) refreshTabs(tapped, true);
    }
    if (target==="guild.menu" || target==="guild-title") openingGuild(); else stopGuildWatch();
    if (target === "composer.attachments") openingPicker();
    else stopPickerWatch();
    if (target === "message.actions.reply" || target === "message.actions.edit") {
      const message = e.messageId || pickedMessage || contextSource()?.message;
      clearEditing();
      pickedMessage = null;
      if (target === "message.actions.edit") editingMessage = message;
      else replyTarget = message;
      forLive(contextCancel, styleContext);
    } else if (target === "message.actions.delete") {
      awaitDialog();
    } else if (e.accessibilityId === contextCancel || sendNames.includes(e.accessibilityId) || e.node === inferredSend) {
      clearEditing();
    } else if (activeCancel != null && !ui.node(activeCancel)) clearEditing();
  }));
  function profilePage(event) {
    refreshPanelPage(event);
    forLive(profilePager, pager => {
      const target = ui.node(event.node);
      const isPager = target && (target.id === pager.id || (target.accessibilityId === "profile-tab-pager" &&
        (childOf(target, pager.id) || childOf(pager, target.id))));
      paintProfile(pager, isPager ? event.payload?.index ?? event.payload : undefined);
    });
  }

  watchers.push(ui.onEvent("pageSelect", profilePage));
  watchers.push(ui.onEvent("pageSettle", (event = {}) => {
    for (const [slot, face] of profileFaces) {
      if (!ui.node(face.button)?.children.includes(face.child)) clearProfileFace(slot);
    }
    profilePage(event);
    clearSurfaceTags();
    for (const id of categoryInsets.keys()) {
      const list = ui.node(id);
      if (list) compactFirstCategory(list); else categoryInsets.delete(id);
    }
    forLive("composer",styleComposer);
    forLive(requestActions,inbox);
    forLive("social-tabs",paintTabs);
    const chat = lastList == null ? null : ui.node(lastList);
    if (chat) {
      ui.update(chat.id, { scrollFade: [] });
      chatFooter(chat);
    }
    const list = lastSettings == null ? null : ui.node(lastSettings);
    if (list && detailLists.has(list.id)) detailWidgets(list,detailLists.get(list.id));
  }));
  watchers.push(ui.onEvent("submit", e => { if (e.accessibilityId === "composer") clearEditing(); }));
  watchers.push(ui.onEvent("scrollSettle", event => {
    if (event.node === lastList) chatFooter(ui.node(lastList));
    if (activeCancel != null) {
      if (ui.node(activeCancel)) refreshReplyRows();
      else clearEditing();
    }
    const scrolled = ui.node(event.node);
    if (kindOf(scrolled) === "hscroll" && searchTabStrip(scrolled)) clearTabFades(scrolled);
    if (scrolled && ["scroll","list"].includes(kindOf(scrolled))) {
      for (let n=scrolled,d=0; n && d<10; n=parent(n),d++) {
        if (inboxPages.includes(n.accessibilityId)) { inbox(scrolled); break; }
        const route=detailLists.get(n.id);
        if (route) {detailWidgets(scrolled,route);break;}
      }
    }
    if (scrolled && seenPanels.has(scrolled.id)) paintChannelPane(scrolled);
    const list = lastSettings == null ? null : ui.node(lastSettings);
    if (list && (event.node === list.id || event.node === list.parent)) {
      paintSettingsList(list);
    } else if (lastList == null || event.node === lastList) {
      sweepBubbles();
      forLive(messageMatch, styleChat);
      forLive({ prefix: "message.author:" }, photoOnly);
      if (lastList != null) paintCallRows(ui.node(lastList));
    }
  }));
  watchers.push(ui.onEvent("appeared", event => {
    const name = event.accessibilityId;
    if (pendingDialog > Date.now()) {
      const candidate = ui.node(event.node);
      if (candidate && candidate.list == null && !menuAncestor(candidate) &&
          (candidate.kind === "modal" || /^delete-message$|^alert-|^message\.(content|author|avatar|timestamp):/.test(name || ""))) maybeDialog(candidate);
    }
    if (activeCancel != null && !ui.node(activeCancel)) clearEditing();
    if (name && (ownAnchors.includes(name) || name === profilePager || name === "social-tabs" || name === "create-thread" || name === "empty-chat" || name === "guild-sheet" ||
        dmControls.includes(name) || inboxPages.includes(name) || inboxRows.includes(name) || name.startsWith("request-actions-"))) {
      const item=ui.node(event.node);
      if (item?.accessibilityId===name) for (const [match,visit] of extraSurfaces) {
        if (match===name || (match.prefix && name.startsWith(match.prefix))) visit(item);
      }
    }
    if (pickerAnchors.includes(name)) {
      const part = ui.node(event.node);
      if (part?.accessibilityId === name) paintPicker(part);
    }
    if (dockSlots.includes(name)) {
      const slot = ui.node(event.node);
      if (slot?.accessibilityId === name) paintUserDock(slot);
    }
    if (panelAnchors.includes(name)) {
      const panel = ui.node(event.node);
      if (panel?.accessibilityId === name) paintPanel(panel);
    }
    if (channelSettings.includes(name)) {
      const anchor = ui.node(event.node);
      if (anchor?.accessibilityId === name) channelSettingsChrome(anchor);
      return;
    }
    if (name !== searchId && name !== "composer" && name !== menuRoot && !toolNames.includes(name)
        && !/^settings-.+-title$/.test(name || "")) return;
    const node = ui.node(event.node);
    if (!node || node.accessibilityId !== name) return;
    if (name === searchId) settingsFromSearch(node);
    else if (name === "composer") styleComposer(node);
    else if (toolNames.includes(name)) forLive("composer", styleComposer);
    else if (name.startsWith("settings-")) settingsFromTitle(node);
    else styleMenu(node);
  }));
  watchers.push(ui.onEvent("changeText", event => {
    if (event.accessibilityId === "search.input") {
      const field = ui.node(event.node);
      if (field?.accessibilityId === "search.input") paintPanelSearch(field);
      return;
    }
    if (event.accessibilityId !== "composer") return;
    const value = typeof event.payload === "string" ? event.payload : event.payload && event.payload.text;
    if (typeof value !== "string") return;
    const filled = value.length > 0;
    if (draftInput === event.node && hasDraft === filled) return;
    draftInput = event.node;
    hasDraft = filled;
    const input = ui.node(event.node);
    if (input && input.accessibilityId === "composer") styleComposer(input);
  }));
  if (ui.onSelected) watchers.push(ui.onSelected(snapshot => {
    const n = ui.node(snapshot.id);
    const bar = panelBar(n);
    if (bar) return paintPanelTabs(bar);
    if (mediaActions.includes(n?.accessibilityId)) return paintPicker(n);
    if (original(n)?.role === "radio") themeRadio(n);
    else if (isSocialTab(n)) refreshTabs(n);
  }));
  if (typeof ui.onChecked === "function") {
    watchers.push(ui.onChecked(snapshot => {
      const node = ui.node(snapshot.id);
      if (!node || typeof node.checked !== "boolean") return;
      if (tabOwners.has(node.id) || original(node)?.role === "tab" || node.accessibilityId?.startsWith(segmentMatch.prefix)) {
        const bar = panelBar(node);
        if (bar) return paintPanelTabs(bar);
      }
      if (node.sheet != null && original(node)?.role === "switch" && !switchOwners.has(node.id)) guildOptions(node);
      const reactionAnchor = reactionRows.has(node.id) && ui.node(reactionRows.get(node.id));
      if (reactionAnchor) paintReactions(messageColumn(reactionAnchor) || parent(reactionAnchor), reactionAnchor);
      if (original(node)?.role === "radio") themeRadio(node);
      if (isSocialTab(node)) refreshTabs(node);
      const owner = switchOwners.get(node.id);
      if (owner == null) return;
      const row = ui.node(owner);
      const toggle = row && switchParts(row);
      if (toggle) tintSwitch(row, toggle, node.checked);
    }));
  }
  watchers.push(ui.onEvent("change", event => {
    if (!switchOwners.has(event.node)) return;
    const row = ui.node(switchOwners.get(event.node)), toggle = row && switchParts(row);
    if (!toggle || (event.node !== row.id && event.node !== toggle.track.id)) return;
    const data = event.payload;
    const checked = typeof data === "boolean" ? data : data &&
      (typeof data.accessibilityChecked === "boolean" ? data.accessibilityChecked : data.value);
    if (typeof checked === "boolean") tintSwitch(row, toggle, checked);
  }));
  watchers.push(ui.onEvent("focus", event => {
    const id = event.accessibilityId;
    if (panelSearch.includes(id)) {
      const field = ui.node(event.node);
      if (field?.accessibilityId === id) paintPanel(field);
      return;
    }
    if (id !== "composer" && id !== searchId) return;
    const node = ui.node(event.node);
    if (node && node.accessibilityId === id) (id === searchId ? styleSearch : styleComposer)(node);
  }));
  if (appearance && typeof appearance.onChange === "function") {
    watchers.push(appearance.onChange(value => { system = value; apply(selectedScheme); }));
    system = appearance.get();
  }
  apply(settings.scheme || "system");
  phoenix.onUnload(() => {
    // Omitting the optional background clears the host's cached startup
    // color. Discord supplies its current native palette on the next launch.
    if (nativeScheme && phoenix.bridge) phoenix.bridge.invoke(9, 84, { [hostTheme.dark]: activeDark });
    finishDialogWatch();
    stopPickerWatch();
    tabOwners.clear();
    releasePaint();
    clearSurfaceTags(true);
    for (const slot of profileFaces.keys()) clearProfileFace(slot);
    for (const id of categoryInsets.keys()) restoreCategory(id);
    stopGuildWatch();
    removeSkins(true);
    clearEditing();
    sweepBubbles(true);
    for (const remove of watchers) remove();
    for (const remove of rules) remove();
  });
})();
