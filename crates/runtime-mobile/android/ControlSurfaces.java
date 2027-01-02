package dev.sunbird.appearance;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffColorFilter;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.drawable.Drawable;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.ViewTreeObserver;
import android.widget.ImageView;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.IdentityHashMap;
import java.util.Iterator;
import java.util.Map;

/** Decorations owned by invisible, zero-size plugin children in this window. */
final class ControlSurfaces implements ViewTreeObserver.OnGlobalLayoutListener, ViewTreeObserver.OnPreDrawListener {
    private final View root;
    private final int tagKey;
    private final IdentityHashMap<ViewGroup, Surface> live = new IdentityHashMap<>();
    private final IdentityHashMap<ViewGroup, UploadInset> uploads = new IdentityHashMap<>();
    private boolean dirty = true;

    ControlSurfaces(View root) {
        this.root = root;
        int key = root.getResources().getIdentifier("wasm_native_id", "id", root.getContext().getPackageName());
        tagKey = key != 0 ? key : root.getResources().getIdentifier("wasm_native_id", "id", "com.discord");
        imageKey = root.getResources().getIdentifier("wasm_image_uri", "id", root.getContext().getPackageName());
        if (imageKey == 0) imageKey = root.getResources().getIdentifier("wasm_image_uri", "id", "com.discord");
        if (tagKey != 0) {
            root.getViewTreeObserver().addOnGlobalLayoutListener(this);
            root.getViewTreeObserver().addOnPreDrawListener(this);
        }
    }

    public void onGlobalLayout() { dirty = true; }

    private void collect(View node, IdentityHashMap<ViewGroup, String> marks) {
        if (accent != 0 && swipeField(node)) collectSwipe(node);
        Object id = node.getTag(tagKey);
        if (id instanceof String && ((String) id).startsWith("sunbird.m3e/") && node.getParent() instanceof ViewGroup) {
            marks.put((ViewGroup) node.getParent(), ((String) id).substring("sunbird.m3e/".length()));
            return;
        }
        if (node instanceof ViewGroup) {
            ViewGroup group = (ViewGroup) node;
            for (int i = 0; i < group.getChildCount(); i++) collect(group.getChildAt(i), marks);
        }
    }

    private void reconcile() {
        IdentityHashMap<ViewGroup, String> marks = new IdentityHashMap<>();
        for (SwipeIcon icon : icons.values()) icon.live = false;
        for (Wash wash : washes.values()) wash.live = false;
        collect(root, marks);
        for (Map.Entry<ViewGroup, String> entry : marks.entrySet()) {
            if (accent != 0 && entry.getValue().startsWith("message/")) message(entry.getKey(), entry.getValue());
        }
        Iterator<SwipeIcon> iconIt = icons.values().iterator();
        while (iconIt.hasNext()) {
            SwipeIcon icon = iconIt.next();
            if (!icon.live) { icon.restore(); iconIt.remove(); }
        }
        Iterator<Wash> washIt = washes.values().iterator();
        while (washIt.hasNext()) {
            Wash wash = washIt.next();
            if (!wash.live) { wash.restore(); washIt.remove(); }
        }
        Iterator<Map.Entry<ViewGroup, UploadInset>> media = uploads.entrySet().iterator();
        while (media.hasNext()) {
            Map.Entry<ViewGroup, UploadInset> entry = media.next();
            if (!"upload".equals(marks.get(entry.getKey()))) {
                entry.getValue().restore();
                media.remove();
            }
        }
        Iterator<Map.Entry<ViewGroup, Surface>> it = live.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<ViewGroup, Surface> entry = it.next();
            Surface surface = entry.getValue();
            if (!surface.spec.equals(marks.get(entry.getKey())) ||
                (surface instanceof Action && surface.host.getParent() != surface.owner)) {
                surface.owner.getOverlay().remove(surface);
                it.remove();
            }
        }
        for (Map.Entry<ViewGroup, String> mark : marks.entrySet()) {
            String spec = mark.getValue();
            if (spec.startsWith("message/") || spec.equals("seam") || spec.equals("seam-actions")) continue;
            ViewGroup host = mark.getKey();
            if (spec.equals("upload")) {
                UploadInset inset = uploads.get(host);
                if (inset == null) uploads.put(host, inset = new UploadInset(host));
                inset.position(tagKey);
                continue;
            }
            Surface surface = live.get(host);
            if (surface == null) {
                String[] f = spec.split("/");
                try {
                    if (f.length == 2 && f[0].equals("pane")) {
                        surface = new Corners(host, spec, Long.parseLong(f[1], 16));
                    } else if (f.length == 3 && f[0].equals("action") && host.getParent() instanceof ViewGroup) {
                        surface = new Action(host, spec, Long.parseLong(f[1], 16), Float.parseFloat(f[2]), tagKey);
                    } else continue;
                } catch (NumberFormatException ignored) { continue; }
                live.put(host, surface);
                surface.owner.getOverlay().add(surface);
            }
            if (surface instanceof Corners) {
                ((Corners) surface).headers.clear();
                ((Corners) surface).toolbars.clear();
            }
            if (surface instanceof Action) ((Action) surface).findLabel();
        }
        for (Map.Entry<ViewGroup, String> mark : marks.entrySet()) {
            boolean toolbar = mark.getValue().equals("seam-actions");
            if (!toolbar && !mark.getValue().equals("seam")) continue;
            for (ViewParent up = mark.getKey().getParent(); up instanceof ViewGroup; up = up.getParent()) {
                Surface pane = live.get(up);
                if (pane instanceof Corners) {
                    Corners corners = (Corners) pane;
                    (toolbar ? corners.toolbars : corners.headers).add(mark.getKey());
                    break;
                }
            }
        }
    }

    public boolean onPreDraw() {
        if (dirty) { dirty = false; reconcile(); }
        for (SwipeIcon icon : icons.values()) icon.position();
        for (Wash wash : washes.values()) wash.position(accent, pressed);
        for (Surface surface : live.values()) surface.position();
        return true;
    }

    void remove() {
        ViewTreeObserver observer = root.getViewTreeObserver();
        if (observer.isAlive()) {
            observer.removeOnGlobalLayoutListener(this);
            observer.removeOnPreDrawListener(this);
        }
        for (Surface surface : live.values()) surface.owner.getOverlay().remove(surface);
        live.clear();
        for (UploadInset inset : uploads.values()) inset.restore();
        uploads.clear();
        for (SwipeIcon icon : icons.values()) icon.restore();
        icons.clear();
        for (Wash wash : washes.values()) wash.restore();
        washes.clear();
    }

    // SwipeFill owns a path, while the circle and glyph live in a separate
    // sibling. Android applies image tint in the frame callback, after the
    // prop batch. Explicit image filters take precedence over that tint.
    private final IdentityHashMap<ImageView, SwipeIcon> icons = new IdentityHashMap<>();
    private final IdentityHashMap<View, Wash> washes = new IdentityHashMap<>();
    private final IdentityHashMap<Class<?>, Boolean> fieldTypes = new IdentityHashMap<>();
    private int accent, onAccent, pressed, imageKey;

    void setPalette(int accent, int onAccent, int pressed) {
        if (this.accent == accent && this.onAccent == onAccent && this.pressed == pressed) return;
        this.accent = accent;
        this.onAccent = onAccent;
        this.pressed = pressed;
        dirty = true;
        root.invalidate();
    }

    private boolean swipeField(View v) {
        // The class name is obfuscated. Only this Phoenix leaf has both
        // setters. Cache the capability, never access private host fields.
        Class<?> type = v.getClass();
        if (type.getSuperclass() != View.class || !type.getName().startsWith("com.discord.nativeapp.leyline.")) return false;
        Boolean known = fieldTypes.get(type);
        if (known != null) return known;
        try {
            type.getMethod("setShape", java.util.List.class);
            type.getMethod("setColor", int.class);
            fieldTypes.put(type, true);
            return true;
        } catch (ReflectiveOperationException | SecurityException ignored) {
            fieldTypes.put(type, false);
            return false;
        }
    }

    private void collectSwipe(View field) {
        if (!(field.getParent() instanceof ViewGroup)) return;
        ViewGroup row = (ViewGroup) field.getParent();
        int at = row.indexOfChild(field);
        if (at < 0 || at + 1 >= row.getChildCount()) return;
        View branch = row.getChildAt(at + 1);
        // With a custom icon pack all four URIs can be anonymous. 360208
        // nests both circles together and places both glyphs after them.
        ViewGroup actions = onlyGroup(branch);
        if (actions != null && actions.getChildCount() == 3) {
            ViewGroup pair = onlyGroup(actions.getChildAt(0));
            if (pair != null && pair.getChildCount() == 2 &&
                    pair.getChildAt(0) instanceof ImageView && pair.getChildAt(1) instanceof ImageView &&
                    actions.getChildAt(1) instanceof ImageView && actions.getChildAt(2) instanceof ImageView) {
                for (int i = 0; i < 2; i++) {
                    trackIcon((ImageView) pair.getChildAt(i), onAccent);
                    trackIcon((ImageView) actions.getChildAt(i + 1), accent);
                }
                return;
            }
        }
        collectIcons(branch, 0);
    }

    private static ViewGroup onlyGroup(View v) {
        if (!(v instanceof ViewGroup)) return null;
        ViewGroup g = (ViewGroup) v;
        if (g.getChildCount() != 1 || !(g.getChildAt(0) instanceof ViewGroup)) return null;
        return (ViewGroup) g.getChildAt(0);
    }

    private void trackIcon(ImageView view, int color) {
        SwipeIcon icon = icons.get(view);
        if (icon == null || icon.color != color) {
            if (icon != null) icon.restore();
            icons.put(view, icon = new SwipeIcon(view, color));
        }
        icon.live = true;
    }

    private void collectIcons(View part, int depth) {
        if (part instanceof ImageView) {
            ImageView view = (ImageView) part;
            Object resource = imageKey == 0 ? null : view.getTag(imageKey);
            String uri = resource instanceof String ? (String) resource : "";
            boolean disk;
            if (uri.contains("ic_circle_fill")) disk = true;
            else if (uri.contains("ic_swipe_reply") || uri.contains("ic_mana_pencil") ||
                    uri.contains("ic_mana_undo") || uri.contains("ic_swipe_edit")) disk = false;
            else {
                // Icon packs can replace the resource URI. Phoenix lays out
                // the backing at 40dp and its glyph at 32dp or less.
                float density = view.getResources().getDisplayMetrics().density;
                float side = Math.max(view.getWidth(), view.getHeight()) / density;
                if (side < 10 || side > 44) return;
                disk = side >= 37;
            }
            trackIcon(view, disk ? onAccent : accent);
        } else if (part instanceof ViewGroup && depth < 6) {
            ViewGroup group = (ViewGroup) part;
            if (group.getChildCount() > 6) return;
            for (int i = 0; i < group.getChildCount(); i++) collectIcons(group.getChildAt(i), depth + 1);
        }
    }

    private static final class SwipeIcon {
        final ImageView image;
        final int color;
        final ColorFilter filter;
        ColorFilter original;
        boolean live;
        SwipeIcon(ImageView image, int color) {
            this.image = image;
            this.color = color;
            filter = new PorterDuffColorFilter(color, PorterDuff.Mode.SRC_IN);
        }
        void position() {
            if (image.getColorFilter() != filter) {
                original = image.getColorFilter();
                image.setColorFilter(filter);
            }
        }
        void restore() {
            if (image.getColorFilter() == filter) image.setColorFilter(original);
        }
    }

    // The plugin marks only the bubble's column, never its avatar or media.
    // A late background replacement can outlive the selection callback.
    private static final class Wash {
        final View view;
        Drawable drawable;
        ColorFilter original, applied;
        int color, normal;
        boolean live, selected, bubble;
        Wash(View view) { this.view = view; }

        boolean violet(Drawable d) {
            int c;
            if (d instanceof ColorDrawable) c = ((ColorDrawable) d).getColor();
            else if (d instanceof GradientDrawable && ((GradientDrawable) d).getColor() != null)
                c = ((GradientDrawable) d).getColor().getDefaultColor();
            else return false;
            return c != normal && Color.alpha(c) > 0 && Color.blue(c) - Color.red(c) > 5 &&
                    Color.blue(c) - Color.green(c) >= 12 && Color.green(c) <= Color.red(c) + 18;
        }

        void position(int accent, int pressed) {
            Drawable next = view.getBackground();
            if (drawable != next) restore();
            if (!(next instanceof ColorDrawable || next instanceof GradientDrawable) ||
                    (!selected && !violet(next))) {
                if (drawable != null) restore();
                return;
            }
            int tint = bubble ? pressed : accent;
            if (drawable == next && color == tint && next.getColorFilter() == applied) return;
            restore();
            drawable = next;
            color = tint;
            original = next.getColorFilter();
            applied = new PorterDuffColorFilter(tint, PorterDuff.Mode.SRC_IN);
            next.setColorFilter(applied);
        }

        void restore() {
            if (drawable != null && drawable.getColorFilter() == applied) drawable.setColorFilter(original);
            drawable = null;
        }
    }

    private Wash trackWash(View view, boolean bubble, boolean selected) {
        Wash wash = washes.get(view);
        if (wash == null) washes.put(view, wash = new Wash(view));
        wash.live = true;
        wash.bubble = bubble;
        wash.selected = selected;
        return wash;
    }

    private void message(ViewGroup bubble, String spec) {
        int levels, normal;
        String[] fields = spec.split("/");
        if (fields.length != 4) return;
        try {
            levels = Integer.parseInt(fields[2]);
            normal = (int) Long.parseLong(fields[3], 16);
        } catch (NumberFormatException ignored) { return; }
        if (levels < 1 || levels > 10) return;
        // The user's own Monet palette may itself be purple.
        trackWash(bubble, true, "selected".equals(fields[1])).normal = normal;
        View child = bubble;
        for (int i = 0; i < levels && child.getParent() instanceof ViewGroup; i++) {
            ViewGroup parent = (ViewGroup) child.getParent();
            trackWash(parent, false, false);
            if (i == levels - 1) {
                for (int n = 0; n < parent.getChildCount(); n++) {
                    View layer = parent.getChildAt(n);
                    if (layer == child || !(layer instanceof ViewGroup)) continue;
                    ViewGroup stack = (ViewGroup) layer;
                    if (stack.getChildCount() == 0) trackWash(stack, false, false);
                    else if (stack.getChildCount() == 1 && stack.getChildAt(0) instanceof ViewGroup &&
                            ((ViewGroup) stack.getChildAt(0)).getChildCount() == 0) {
                        trackWash(stack, false, false);
                        trackWash(stack.getChildAt(0), false, false);
                    }
                }
            }
            child = parent;
        }
    }

    /** Present the stock preview as one unit; Android also maps touches through this transform. */
    private static final class UploadInset {
        final ViewGroup host;
        final Rect bounds = new Rect();
        float scale = 1f;
        float offset = 0f;
        int marginDelta;
        UploadInset(ViewGroup host) { this.host = host; }

        void position(int tagKey) {
            if (!(host.getParent() instanceof ViewGroup)) return;
            ViewGroup bubble = (ViewGroup) host.getParent();
            // Wrappers can fill the column around a much narrower portrait. The first
            // branching frame owns the stock mosaic, including its gutters and overlays.
            View content = host;
            while (content instanceof ViewGroup) {
                ViewGroup group = (ViewGroup) content;
                View only = null;
                for (int i = 0; i < group.getChildCount(); i++) {
                    View child = group.getChildAt(i);
                    if (child.getVisibility() == View.GONE || child.getWidth() == 0 ||
                        "sunbird.m3e/upload".equals(child.getTag(tagKey))) continue;
                    if (only != null) { only = null; break; }
                    only = child;
                }
                if (only == null) break;
                content = only;
            }
            bounds.set(0, 0, content.getWidth(), content.getHeight());
            if (content != host) host.offsetDescendantRectToMyCoords(content, bounds);
            int inset = Math.round(10 * host.getResources().getDisplayMetrics().density);
            int left = bubble.getPaddingLeft() + inset;
            int right = bubble.getWidth() - bubble.getPaddingRight() - inset;
            if (right <= left || bounds.isEmpty()) {
                adjustBottomMargin(0);
                return;
            }
            if (host.getScaleX() != scale || host.getScaleY() != scale || host.getTranslationX() != offset) return;
            float next = Math.min(1f, (right - left) / (float) bounds.width());
            float start = host.getLeft() + host.getPivotX() + (bounds.left - host.getPivotX()) * next;
            float target = Math.max(left, Math.min(host.getLeft() + bounds.left, right - bounds.width() * next));
            float shift = target - start;
            if (scale != next) { host.setScaleX(next); host.setScaleY(next); scale = next; }
            if (offset != shift) { host.setTranslationX(shift); offset = shift; }
            // Scaling changes the painted bounds, but LinearLayout still reserves the
            // unscaled height. Reclaim only the unused tail of the last attachment.
            boolean last = true;
            for (int i = bubble.indexOfChild(host) + 1; i < bubble.getChildCount(); i++) {
                View sibling = bubble.getChildAt(i);
                if (sibling.getVisibility() != View.GONE && sibling.getHeight() > 0) { last = false; break; }
            }
            float bottom = host.getPivotY() + (bounds.bottom - host.getPivotY()) * next;
            adjustBottomMargin(last ? Math.min(0, Math.round(bottom) - host.getHeight()) : 0);
        }

        private ViewGroup.MarginLayoutParams marginParams;
        private int originalMargin;

        void adjustBottomMargin(int delta) {
            ViewGroup.LayoutParams params = host.getLayoutParams();
            if (!(params instanceof ViewGroup.MarginLayoutParams)) { marginParams = null; marginDelta = 0; return; }
            ViewGroup.MarginLayoutParams margins = (ViewGroup.MarginLayoutParams) params;
            if (margins != marginParams || margins.bottomMargin != originalMargin + marginDelta) {
                marginParams = margins;
                originalMargin = margins.bottomMargin;
                marginDelta = 0;
            }
            if (marginDelta == delta) return;
            margins.bottomMargin = originalMargin + delta;
            marginDelta = delta;
            host.setLayoutParams(margins);
        }

        void restore() {
            adjustBottomMargin(0);
            if (host.getScaleX() == scale) host.setScaleX(1f);
            if (host.getScaleY() == scale) host.setScaleY(1f);
            if (host.getTranslationX() == offset) host.setTranslationX(0f);
        }
    }

    private abstract static class Surface extends Drawable {
        final ViewGroup host;
        final ViewGroup owner;
        final String spec;
        final int color;
        final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        Surface(ViewGroup host, ViewGroup owner, String spec, long color) {
            this.host = host;
            this.owner = owner;
            this.spec = spec;
            this.color = (int) color;
            paint.setColor(this.color);
        }
        float dp(float value) { return value * host.getResources().getDisplayMetrics().density; }
        boolean contains(View descendant) {
            for (ViewParent ancestor = descendant.getParent(); ancestor instanceof View; ancestor = ancestor.getParent())
                if (ancestor == host) return true;
            return false;
        }
        abstract void position();
        public int getOpacity() { return PixelFormat.TRANSLUCENT; }
        public void setColorFilter(ColorFilter filter) { paint.setColorFilter(filter); }
        public void setAlpha(int alpha) { paint.setAlpha(alpha); }
    }

    private static class Action extends Surface {
        private final float radius;
        private final Rect labelBounds = new Rect();
        private TextView label;
        private final Matrix transform = new Matrix();
        private final Matrix nextTransform = new Matrix();
        private final RectF mapped = new RectF();
        private final Rect bounds = new Rect();
        private float alpha;
        private final Rect visible = new Rect();
        private boolean pressed;
        private final int tagKey;
        Action(ViewGroup host, String spec, long color, float radius, int tagKey) {
            // View.draw draws its own foreground after its overlay. The parent draws
            // this decoration after the button has completed both operations.
            super(host, (ViewGroup) host.getParent(), spec, color);
            this.radius = dp(radius);
            this.tagKey = tagKey;
        }
        void findLabel() {
            TextView next = singleLabel(host, 0);
            if (label != next) { label = next; invalidateSelf(); }
        }
        private TextView singleLabel(View node, int depth) {
            if (node instanceof TextView) return (TextView) node;
            if (!(node instanceof ViewGroup) || depth >= 7) return null;
            ViewGroup group = (ViewGroup) node;
            TextView found = null;
            for (int i = 0; i < group.getChildCount(); i++) {
                View child = group.getChildAt(i);
                Object tag = child.getTag(tagKey);
                if (tag instanceof String && ((String) tag).startsWith("sunbird.m3e/")) continue;
                if (child.getVisibility() != View.VISIBLE || child.getWidth() == 0 || child.getHeight() == 0) continue;
                if (found != null) return null;
                found = singleLabel(child, depth + 1);
                if (found == null) return null;
            }
            return found;
        }
        void position() {
            nextTransform.setTranslate(host.getLeft() - owner.getScrollX(), host.getTop() - owner.getScrollY());
            nextTransform.preConcat(host.getMatrix());
            mapped.set(0, 0, host.getWidth(), host.getHeight());
            nextTransform.mapRect(mapped);
            mapped.roundOut(bounds);
            setBounds(bounds);
            if (!transform.equals(nextTransform) || host.isDirty() || (label != null && label.isDirty()) ||
                pressed != host.isPressed() || alpha != host.getAlpha()) invalidateSelf();
            transform.set(nextTransform);
            boolean wasPressed = pressed;
            pressed = host.isPressed();
            // Stateless Phoenix backgrounds may not invalidate the parent when
            // Android releases a delayed press inside a scrolling container.
            if (pressed || wasPressed) owner.postInvalidateOnAnimation();
            alpha = host.getAlpha();
        }
        public void draw(Canvas canvas) {
            if (label == null || host.getParent() != owner || !host.isEnabled() || !label.isShown() ||
                !contains(label) || host.getAlpha() <= 0f || !host.getLocalVisibleRect(visible)) return;
            int outer = canvas.save();
            canvas.concat(transform);
            canvas.clipRect(visible);
            if (host.getAlpha() < 1f)
                canvas.saveLayerAlpha(0, 0, host.getWidth(), host.getHeight(), Math.round(255 * host.getAlpha()));
            labelBounds.set(0, 0, label.getWidth(), label.getHeight());
            host.offsetDescendantRectToMyCoords(label, labelBounds);
            int fill = color;
            if (host.isPressed()) {
                int ink = label.getCurrentTextColor();
                fill = android.graphics.Color.rgb(channel(color, ink, 16), channel(color, ink, 8), channel(color, ink, 0));
            }
            paint.setColor(fill);
            canvas.drawRoundRect(0, 0, host.getWidth(), host.getHeight(), radius, radius, paint);
            canvas.translate(labelBounds.left, labelBounds.top);
            label.draw(canvas);
            canvas.restoreToCount(outer);
        }
        private static int channel(int bg, int fg, int shift) {
            return (((bg >>> shift & 255) * 9) + (fg >>> shift & 255)) / 10;
        }
    }

    private static class Corners extends Surface {
        final ArrayList<View> headers = new ArrayList<>();
        final ArrayList<View> toolbars = new ArrayList<>();
        private int join;
        private final Path path = new Path();
        private final Rect rect = new Rect();
        private final Rect visible = new Rect();
        private final float radius;
        Corners(ViewGroup host, String spec, long color) { super(host, host, spec, color); radius = dp(26); }
        void position() {
            int y = -1, left = 0, right = 0;
            for (View header : headers) {
                if (!contains(header) || !header.isShown() || header.getHeight() == 0 || !header.getLocalVisibleRect(visible) ||
                    visible.bottom < header.getHeight()) continue;
                rect.set(0, 0, header.getWidth(), header.getHeight());
                host.offsetDescendantRectToMyCoords(header, rect);
                if (rect.bottom > y && rect.bottom >= 0 && rect.bottom < host.getHeight()) {
                    y = rect.bottom; left = rect.left; right = rect.right;
                }
            }
            if (y < 0) {
                setBounds(0, 0, 0, 0);
                return;
            }
            // Two separately laid out header copies can expose a strip of the list
            // above the arc. Repaint only the empty band below their visible actions.
            int bottom = -1;
            for (View toolbar : toolbars) {
                if (!contains(toolbar) || !toolbar.isShown() || !toolbar.getLocalVisibleRect(visible)) continue;
                rect.set(visible);
                host.offsetDescendantRectToMyCoords(toolbar, rect);
                bottom = Math.max(bottom, rect.bottom);
            }
            join = y;
            int top = bottom < 0 ? y : Math.min(y, Math.max(y - Math.round(dp(8)), bottom));
            setBounds(left, top, right, y + (int)Math.ceil(radius));
        }
        protected void onBoundsChange(Rect b) {
            path.reset();
            if (b.isEmpty()) return;
            float r = Math.min(radius, b.width() / 2f);
            if (b.top < join) path.addRect(b.left, b.top, b.right, join, Path.Direction.CW);
            path.moveTo(b.left,join); path.lineTo(b.left+r,join);
            path.arcTo(b.left,join,b.left+2*r,join+2*r,270,-90,false); path.close();
            path.moveTo(b.right,join); path.lineTo(b.right-r,join);
            path.arcTo(b.right-2*r,join,b.right,join+2*r,270,90,false); path.close();
        }
        public void draw(Canvas canvas) { canvas.drawPath(path, paint); }
    }
}
