//! Remap resolved Discord UI colors while retaining host values for live theme
//! changes.
mod animated;
mod canvas;
mod replies;

use std::collections::{
   HashMap,
   HashSet,
};

use phoenix_wire::Value;

use crate::{
   Op,
   Prop,
   mirror::Mirror,
};

#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Palette {
   pub primary:      u32,
   pub on_primary:   u32,
   pub container:    u32,
   pub system_links: bool,
}

struct Paint {
   key:         Prop,
   source:      Value,
   applied:     bool,
   scoped_font: bool,
}

#[derive(Default)]
pub struct Accents {
   animated:    animated::Animated,
   owners:      Vec<(String, Palette)>,
   font_owners: HashSet<String>,
   font_roots:  HashMap<i32, HashSet<String>>,
   originals:   HashMap<i32, Vec<Paint>>,
}

pub(crate) fn argb(v: &Value) -> Option<u32> {
   match v {
      Value::I32(n) => Some(n.cast_unsigned()),
      Value::I64(n) => {
         u32::try_from(*n)
            .ok()
            .or_else(|| i32::try_from(*n).ok().map(i32::cast_unsigned))
      },
      Value::F64(number)
         if number.fract() == 0.0
            && (f64::from(i32::MIN)..=f64::from(u32::MAX)).contains(number) =>
      {
         #[expect(
            clippy::cast_possible_truncation,
            reason = "validated exact 32-bit integer color"
         )]
         let integer = *number as i64;
         u32::try_from(integer)
            .ok()
            .or_else(|| i32::try_from(integer).ok().map(i32::cast_unsigned))
      },
      _ => None,
   }
}

enum Tone {
   Brand,
   Pale,
   Link,
}

// Named blurple, brand and text-link stops in the mobile resource palette.
#[expect(
   clippy::unreadable_literal,
   reason = "match named RGB hex swatches as written in the palette"
)]
const fn tone(rgb: u32) -> Option<Tone> {
   match rgb & 0x00FF_FFFF {
      0xDFE4FF | 0xE7E9FD | 0xDEE0FC | 0xC9CDFB | 0xBCCAFF | 0xB9C8FF => Some(Tone::Pale),
      0x5865F2 | 0x9DB0FF | 0x9AADFF | 0x94A8FF | 0x8195FB | 0x798DF9 | 0x6374F4 | 0x525FE0
      | 0x404EB1 | 0x3A48A3 | 0x273478 | 0x7984F5 | 0x707BF4 | 0x6571F3 | 0x505CDC | 0x4752C4
      | 0x3C45A5 | 0x404EED | 0x7289DA => Some(Tone::Brand),
      0x8EBEFA | 0x7AB2F7 | 0x76AFF6 | 0x66A5F3 | 0x4D96EE | 0x4591EC | 0x2781E7 | 0x006DD4
      | 0x0361BC | 0x003064 | 0x00A8FC | 0x00AFF4 | 0x006CE7 | 0x0068E0 => Some(Tone::Link),
      _ => None,
   }
}

/// Whether a surface uses an original Discord brand fill (including translucent
/// fills).
#[must_use]
pub const fn brand_fill(color: u32) -> bool {
   color >> 24 != 0 && matches!(tone(color), Some(Tone::Brand | Tone::Pale))
}

pub(crate) fn link_ink(value: &Value) -> bool {
   argb(value).is_some_and(|c| matches!(tone(c), Some(Tone::Link)))
}

fn uses_system_font(mirror: &Mirror, mut id: i32, roots: &HashMap<i32, HashSet<String>>) -> bool {
   if roots.is_empty() {
      return false;
   }
   for _ in 0..32 {
      if roots.contains_key(&id) {
         return true;
      }
      let Some(parent) = mirror.parent(id) else {
         break;
      };
      id = parent;
   }
   false
}

pub(crate) fn default_family(value: &Value) -> bool {
   if *value == Value::Null {
      return true;
   }
   let Some(name) = value.as_str() else {
      return false;
   };
   if name.trim().is_empty() {
      return true;
   }
   // The client also spells its UI face as a weighted gg sans / Noto Sans
   // fallback list. A custom first choice must survive even with gg sans last.
   name.split(',').enumerate().all(|(index, family)| {
      let part = family.trim();
      if ["gg sans", "ggsans", "sans-serif"]
         .iter()
         .any(|f| part.eq_ignore_ascii_case(f))
      {
         return true;
      }
      let (base, weight) = part.split_once('-').unwrap_or(("", ""));
      (base.eq_ignore_ascii_case("ggsans") || (index > 0 && base.eq_ignore_ascii_case("NotoSans")))
         && [
            "Normal",
            "Medium",
            "Semibold",
            "Bold",
            "ExtraBold",
            "NormalItalic",
            "MediumItalic",
            "SemiboldItalic",
            "BoldItalic",
            "ExtraBoldItalic",
         ]
         .iter()
         .any(|w| weight.eq_ignore_ascii_case(w))
   })
}

fn scalar(prop: Prop) -> bool {
   matches!(
      prop.name(),
      Some(
         "color"
            | "tint"
            | "fill"
            | "background"
            | "bg"
            | "activeBackground"
            | "borderColor"
            | "bgBorder"
            | "activeBorderColor"
            | "focusBorderColor"
            | "selectionColor"
            | "minTrackTint"
            | "maxTrackTint"
            | "thumbTint"
            | "handleColor"
            | "ripple"
            | "placeholderColor"
      )
   )
}

fn protected(mirror: &Mirror, id: i32) -> bool {
   let mut node = Some(id);
   for _ in 0..8 {
      let Some(id) = node else { break };
      if mirror.accessibility_id(id).is_some_and(|a| {
         a.starts_with("message.author:")
            || a.starts_with("message.avatar:")
            || a.starts_with("embed:author")
      }) {
         return true;
      }
      node = mirror.parent(id);
   }
   false
}

fn on_brand(mirror: &Mirror, id: i32) -> bool {
   let mut node = Some(id);
   for _ in 0..6 {
      let Some(id) = node else { break };
      if let Some(fill) = mirror.surface(id).and_then(crate::mirror::Surface::fill) {
         return matches!(tone(fill), Some(Tone::Brand));
      }
      node = mirror.parent(id);
   }
   false
}

fn colored(source: u32, target: u32) -> Value {
   Value::I64(i64::from((source & 0xFF00_0000) | (target & 0x00FF_FFFF)))
}

// Phoenix uses numeric keys for compact records and strings for map records.
fn record_field(record: &Value, key: Prop) -> Option<&Value> {
   if let Value::Map(entries) = record {
      let name = key.name()?;
      return entries.iter().find(|(k, _)| k == name).map(|(_, v)| v);
   }
   record.field(key.key())
}

fn set_record_field(record: &mut Value, key: Prop, value: Value) {
   match record {
      Value::Obj(entries) => {
         if let Some((_, v)) = entries.iter_mut().find(|(k, _)| *k == key.key()) {
            *v = value;
         } else {
            entries.push((key.key(), value));
         }
      },
      Value::Map(entries) => {
         let Some(name) = key.name() else { return };
         if let Some((_, v)) = entries.iter_mut().find(|(k, _)| k == name) {
            *v = value;
         } else {
            entries.push((name.to_owned(), value));
         }
      },
      _ => {},
   }
}

fn text_run(span: &Value) -> bool {
   matches!(span, Value::Obj(_) | Value::Map(_))
      && !matches!(
         record_field(span, crate::prop!("code")),
         Some(Value::Bool(true) | Value::I32(1))
      )
      && !matches!(
         record_field(span, crate::prop!("image")),
         Some(Value::Obj(_) | Value::Map(_))
      )
      && record_field(span, crate::prop!("font")).is_none_or(default_family)
}

fn link_color(span: &Value) -> Option<u32> {
   let url = crate::prop!("url");
   let linked = [url, crate::prop!("link")]
      .into_iter()
      .filter_map(|k| record_field(span, k))
      .any(|v| {
         v.as_str()
            .or_else(|| record_field(v, url).and_then(Value::as_str))
            .is_some_and(|s| s.starts_with("https://") || s.starts_with("http://"))
      });
   let color = record_field(span, Prop::COLOR).and_then(argb);
   (linked || color.is_some_and(|c| matches!(tone(c), Some(Tone::Link))))
      .then_some(color.unwrap_or(0xFF00_0000))
}

fn blur(prop: Prop) -> bool {
   prop == crate::prop!("blur") || prop == crate::prop!("activeBlur")
}

pub(crate) fn blur_fallback(value: &Value) -> Option<u32> {
   record_field(value, crate::prop!("fallback")).and_then(argb)
}

fn gradient(prop: Prop) -> bool {
   matches!(
      prop.name(),
      Some("backgroundGradient" | "activeBackgroundGradient" | "gradient")
   )
}

fn stop_colors(value: &Value) -> Option<&Vec<Value>> {
   match value {
      Value::Arr(colors) => Some(colors),
      Value::Obj(_) => {
         match value.field(crate::prop!("colors").key())? {
            Value::Arr(colors) => Some(colors),
            _ => None,
         }
      },
      _ => None,
   }
}

pub(crate) fn gradient_ends(value: &Value) -> Option<[u32; 2]> {
   let colors = record_field(value, crate::prop!("colors")).unwrap_or(value);
   match colors {
      Value::Arr(items) => {
         let mut stops = items.iter().filter_map(argb).filter(|c| c >> 24 != 0);
         let first = stops.next()?;
         Some([first, stops.next_back().unwrap_or(first)])
      },
      Value::Words(items) => {
         let mut stops = items
            .iter()
            .map(|c| c.cast_unsigned())
            .filter(|c| c >> 24 != 0);
         let first = stops.next()?;
         Some([first, stops.next_back().unwrap_or(first)])
      },
      _ => None,
   }
}

fn text_runs(prop: Prop) -> bool {
   prop == crate::prop!("spans") || prop == crate::prop!("valueSpans")
}

fn candidate(prop: Prop, value: &Value) -> bool {
   if blur(prop) {
      return blur_fallback(value).is_some_and(brand_fill);
   }
   if prop == canvas::DRAW {
      return matches!(value, Value::Arr(_) | Value::Words(_));
   }
   if text_runs(prop) {
      return matches!(value, Value::Arr(spans) if spans.iter().any(|s| text_run(s) || link_color(s).is_some()));
   }
   if gradient(prop) {
      return stop_colors(value).is_some_and(|v| v.iter().any(|s| argb(s).is_some_and(brand_fill)));
   }
   prop == Prop::FONT_FAMILY
      || (scalar(prop)
         && argb(value).is_some_and(|c| {
            c >> 24 != 0
               && (tone(c).is_some()
                  || ((prop == Prop::COLOR || prop == Prop::TINT)
                     && c & 0x00FF_FFFF == 0x00FF_FFFF))
         }))
}

fn themed_blur(mirror: &Mirror, id: i32, v: &Value, palette: Palette) -> Option<Value> {
   let color = blur_fallback(v)?;
   if !brand_fill(color) || protected(mirror, id) {
      return None;
   }
   // Android uses the blur fallback in preference to the ordinary fill.
   // Rewrite it in the guest's batch, including pressed-state updates.
   let target = if matches!(tone(color), Some(Tone::Pale)) {
      palette.container
   } else {
      palette.primary
   };
   let mut out = v.clone();
   set_record_field(&mut out, crate::prop!("fallback"), colored(color, target));
   Some(out)
}

fn themed_gradient(mirror: &Mirror, id: i32, v: &Value, palette: Palette) -> Option<Value> {
   let stops = stop_colors(v)?;
   if protected(mirror, id) || !stops.iter().any(|s| argb(s).is_some_and(brand_fill)) {
      return None;
   }
   let mut out = v.clone();
   let colors = match &mut out {
      Value::Arr(colors) => colors,
      Value::Obj(fields) => {
         let (_, Value::Arr(colors)) = fields
            .iter_mut()
            .find(|(k, _)| *k == crate::prop!("colors").key())?
         else {
            return None;
         };
         colors
      },
      _ => return None,
   };
   for stop in colors {
      if let Some(c) = argb(stop).filter(|c| brand_fill(*c)) {
         *stop = colored(
            c,
            if matches!(tone(c), Some(Tone::Pale)) {
               palette.container
            } else {
               palette.primary
            },
         );
      }
   }
   Some(out)
}

fn replacement(
   mirror: &Mirror,
   id: i32,
   prop: Prop,
   v: &Value,
   palette: Option<Palette>,
   system_font: bool,
) -> Option<Value> {
   if let Some(p) = palette
      && let Some(mapped) = replies::replacement(mirror, id, prop, v, p)
   {
      return Some(mapped);
   }
   if blur(prop) {
      return themed_blur(mirror, id, v, palette?);
   }
   if prop == canvas::DRAW {
      return canvas::repaint(v, mirror, id, palette?);
   }
   if gradient(prop) {
      return themed_gradient(mirror, id, v, palette?);
   }
   if prop == Prop::FONT_FAMILY {
      let link = palette.is_some_and(|p| p.system_links)
         && mirror
            .surface(id)
            .is_some_and(|s| s.link_ink || s.role == Some("link"))
         && !protected(mirror, id);
      return (default_family(v) && (link || system_font)).then(|| Value::Str("sans-serif".into()));
   }
   if text_runs(prop) {
      let Value::Arr(spans) = v else { return None };
      let mut result = None;
      let pal = palette.filter(|_| prop == crate::prop!("spans"));
      for (i, span) in spans.iter().enumerate() {
         let link = link_color(span).filter(|_| !protected(mirror, id));
         // Unstyled runs already inherit the TextView's system face and weight.
         // Adding an explicit font to those runs would force regular weight.
         let styled = [
            crate::prop!("font"),
            crate::prop!("weight"),
            crate::prop!("bold"),
         ]
         .iter()
         .any(|k| record_field(span, *k).is_some());
         let font = ((system_font && styled)
            || (pal.is_some_and(|p| p.system_links) && link.is_some()))
            && text_run(span)
            && (record_field(span, crate::prop!("font"))
               .is_some_and(|v| v.as_str().is_some_and(|s| !s.trim().is_empty()))
               || !mirror.surface(id).is_some_and(|s| s.custom_font));
         let color = link.zip(pal);
         if color.is_none() && !font {
            continue;
         }
         let out = result.get_or_insert_with(|| spans.clone());
         if let Some((color, palette)) = color {
            set_record_field(&mut out[i], Prop::COLOR, colored(color, palette.primary));
         }
         // In 357200 the TextView reads fontFamily; each inline run reads font.
         if font {
            set_record_field(
               &mut out[i],
               crate::prop!("font"),
               Value::Str("sans-serif".into()),
            );
         }
      }
      return result.map(Value::Arr);
   }
   if !scalar(prop) {
      return None;
   }
   let palette = palette?;
   let color = argb(v)?;
   if color >> 24 == 0 {
      return None;
   }
   let foreground = prop == Prop::COLOR || prop == Prop::TINT;
   let rgb = color & 0x00FF_FFFF;
   let target = match tone(rgb) {
      Some(Tone::Pale) if !foreground => palette.container,
      Some(Tone::Brand | Tone::Pale) => palette.primary,
      Some(Tone::Link) if foreground => palette.primary,
      None if foreground && rgb == 0x00FF_FFFF && on_brand(mirror, id) => palette.on_primary,
      _ => return None,
   };
   if protected(mirror, id) {
      return None;
   }
   Some(colored(color, target))
}

impl Accents {
   #[must_use]
   pub fn palette_for(&self, owner: &str) -> Option<Palette> {
      self.owners.iter().find(|(name, _)| name == owner).map(|(_, p)| *p)
   }

   pub fn enable_system_font(&mut self, owner: &str) -> bool {
      let first = self.font_owners.is_empty();
      self.font_owners.insert(owner.to_owned()) && first
   }

   pub fn font_root(&mut self, owner: &str, id: i32) -> bool {
      self
         .font_roots
         .entry(id)
         .or_default()
         .insert(owner.to_owned())
   }

   pub fn set(&mut self, owner: &str, palette: Option<Palette>) -> bool {
      let before = self.owners.last().map(|o| o.1);
      let mut removed = false;
      if palette.is_none() {
         removed = self.font_owners.remove(owner) && self.font_owners.is_empty();
         self.font_roots.retain(|_, owners| {
            removed |= owners.remove(owner);
            !owners.is_empty()
         });
      }
      self.owners.retain(|o| o.0 != owner);
      if let Some(p) = palette {
         self.owners.push((owner.to_owned(), p));
      }
      removed || before != self.owners.last().map(|o| o.1)
   }

   /// Keep only potentially themed properties so partial updates, row reuse and
   /// plugin unload all have the original value available.
   pub fn rewrite(&mut self, ops: &mut Vec<Op>, mirror: &Mirror) -> bool {
      let palette = self.owners.last().map(|o| o.1);
      let global_font = !self.font_owners.is_empty();
      let mut changed = false;
      let mut roots = Vec::new();
      for op in &mut *ops {
         match op {
            Op::Motion { words } => {
               changed |= self.animated.rewrite(words, mirror, palette);
               continue;
            },
            Op::Children { ids, .. } => roots.extend_from_slice(ids),
            Op::ChildEdits { id, .. } => roots.push(*id),
            Op::Delete { ids } => {
               for id in ids {
                  self.originals.remove(id);
                  self.font_roots.remove(id);
                  self.animated.forget(*id);
               }
            },
            Op::Create { id, .. } => {
               self.animated.forget(*id);
               self.font_roots.remove(id);
               self.originals.remove(id);
            },
            _ => {},
         }
         let default_family = matches!(op, Op::Create {kind:crate::ViewKind::Text | crate::ViewKind::Input | crate::ViewKind::Markup,props,..} if !props.iter().any(|(k,_)| *k==Prop::FONT_FAMILY));
         let (Op::Create { id, props, .. } | Op::Update { id, props }) = op else {
            continue;
         };
         if default_family {
            props.push((Prop::FONT_FAMILY, Value::Null));
         }
         let missing_paint = self.track_swipe_paint(mirror, *id, props);
         let font = global_font || uses_system_font(mirror, *id, &self.font_roots);
         let family_changed = !default_family
            && (font || palette.is_some_and(|p| p.system_links))
            && crate::get_prop(props, Prop::FONT_FAMILY).is_some()
            && self.originals.contains_key(id);
         for (prop, value) in &mut *props {
            if *prop == canvas::EDITS {
               changed |= self.expand_draw_edits(mirror, palette, *id, prop, value);
            }
            if *prop == replies::WORKLET {
               self.animated.bind(*id, value);
            }
            if matches!(*prop, Prop::ACCESSIBILITY_ID | Prop::ROLE | Prop::COLOR | Prop::URI)
               || matches!(prop.name(), Some("background" | "bg" | "blur"))
            {
               roots.push(*id);
            }
            let candidate = candidate(*prop, value) || replies::candidate(mirror, *id, *prop, value);
            if !candidate {
               self.remove(*id, *prop);
               continue;
            }
            let mapped = replacement(mirror, *id, *prop, value, palette, font);
            let item = Paint {
               key:         *prop,
               source:      value.clone(),
               applied:     mapped.is_some(),
               scoped_font: text_runs(*prop) && font,
            };
            self.save(*id, item);
            if let Some(mapped) = mapped {
               *value = mapped;
               changed = true;
            }
         }
         if family_changed && let Some(saved) = self.originals.get_mut(id) {
            changed |= refresh_inherited_runs(saved, props, mirror, *id, palette, font);
         }
         if (default_family || missing_paint) && props.last().is_some_and(|(_, v)| *v == Value::Null) {
            props.pop();
         }
      }
      if palette.is_some() || !self.font_roots.is_empty() {
         let mut seen = HashSet::new();
         while let Some(id) = roots.pop() {
            if !seen.insert(id) {
               continue;
            }
            roots.extend_from_slice(mirror.kids(id));
            if let Some(paints) = self.originals.get_mut(&id)
               && let Some(op) = repaint(
                  paints,
                  mirror,
                  id,
                  palette,
                  false,
                  global_font || uses_system_font(mirror, id, &self.font_roots),
               )
            {
               ops.push(op);
               changed = true;
            }
         }
      }
      changed
   }

   // A field may start with the native default, and the images may
   // receive tint only through a worklet. Retain absence for unload.
   fn track_swipe_paint(&self, mirror: &Mirror, id: i32, props: &mut crate::Props) -> bool {
      let key = if mirror.kind(id) == Some(&crate::ViewKind::SwipeFill) {
         if crate::get_prop(props, Prop::COLOR).is_some() {
            return false;
         }
         Prop::COLOR
      } else if replies::needs_tint(mirror, id, props) {
         Prop::TINT
      } else {
         return false;
      };
      if self.originals.get(&id).is_some_and(|v| v.iter().any(|p| p.key == key)) {
         return false;
      }
      props.push((key, Value::Null));
      true
   }

   fn expand_draw_edits(
      &mut self,
      mirror: &Mirror,
      palette: Option<Palette>,
      id: i32,
      prop: &mut Prop,
      value: &mut Value,
   ) -> bool {
      let Some(paint) = self
         .originals
         .get_mut(&id)
         .and_then(|v| v.iter_mut().find(|p| p.key == canvas::DRAW))
      else {
         return false;
      };
      if canvas::merge(&mut paint.source, value).is_none() {
         self.remove(id, canvas::DRAW);
         return false;
      }
      if !paint.applied
         && palette
            .and_then(|p| canvas::repaint(&paint.source, mirror, id, p))
            .is_none()
      {
         return false;
      }
      // Replay the current full program when a partial edit changes a themed
      // plate.
      *prop = canvas::DRAW;
      *value = paint.source.clone();
      paint.applied
   }

   fn save(&mut self, id: i32, item: Paint) {
      let stored = self.originals.entry(id).or_default();
      if let Some(old) = stored.iter_mut().find(|old| old.key == item.key) {
         *old = item;
      } else {
         stored.push(item);
      }
   }

   fn remove(&mut self, id: i32, key: Prop) {
      if let Some(props) = self.originals.get_mut(&id) {
         props.retain(|p| p.key != key);
         if props.is_empty() {
            self.originals.remove(&id);
         }
      }
   }

   pub fn refresh(&mut self, mirror: &Mirror) -> Vec<Op> {
      let palette = self.owners.last().map(|o| o.1);
      let mut ops: Vec<_> = self
         .originals
         .iter_mut()
         .filter_map(|(&id, props)| {
            repaint(
               props,
               mirror,
               id,
               palette,
               true,
               !self.font_owners.is_empty() || uses_system_font(mirror, id, &self.font_roots),
            )
         })
         .collect();
      ops.extend(self.animated.refresh(mirror, palette));
      ops
   }
}

// A family-only update also changes which inline runs inherit the face.
fn refresh_inherited_runs(
   saved: &mut [Paint],
   props: &mut crate::Props,
   mirror: &Mirror,
   id: i32,
   palette: Option<Palette>,
   font: bool,
) -> bool {
   let before = props.len();
   for run in saved.iter_mut().filter(|p| text_runs(p.key)) {
      if crate::get_prop(props, run.key).is_some() {
         continue;
      }
      let mapped = replacement(mirror, id, run.key, &run.source, palette, font);
      if mapped.is_some() || run.applied {
         run.applied = mapped.is_some();
         props.push((run.key, mapped.unwrap_or_else(|| run.source.clone())));
      }
   }
   before != props.len()
}

fn repaint(
   paints: &mut [Paint],
   mirror: &Mirror,
   id: i32,
   palette: Option<Palette>,
   force: bool,
   system_font: bool,
) -> Option<Op> {
   let mut props = Vec::new();
   for paint in paints {
      let mapped = replacement(mirror, id, paint.key, &paint.source, palette, system_font);
      let scoped = text_runs(paint.key) && system_font;
      if ((force || scoped != paint.scoped_font) && mapped.is_some())
         || paint.applied != mapped.is_some()
      {
         paint.scoped_font = scoped;
         paint.applied = mapped.is_some();
         props.push((paint.key, mapped.unwrap_or_else(|| paint.source.clone())));
      }
   }
   (!props.is_empty()).then_some(Op::Update { id, props })
}

#[cfg(test)]
mod tests {
   use super::*;
   use crate::{
      Props,
      ViewKind,
   };

   const PINK: Palette = Palette {
      system_links: false,
      primary:      0xFF81_4D5F,
      on_primary:   0xFFFF_FFFF,
      container:    0xFFED_DDE1,
   };
   const DARK: Palette = Palette {
      system_links: false,
      primary:      0xFFEF_B3C5,
      on_primary:   0xFF4B_2733,
      container:    0xFF49_373E,
   };
   fn color(value: u32) -> Value {
      Value::I64(i64::from(value))
   }
   fn create(id: i32, kind: ViewKind, props: Props) -> Op {
      Op::Create { id, kind, props }
   }
   fn send(m: &mut Mirror, a: &mut Accents, mut ops: Vec<Op>) -> Vec<Op> {
      m.apply(&ops, false);
      a.rewrite(&mut ops, m);
      ops
   }
   fn get(ops: &[Op], id: i32, prop: Prop) -> Option<&Value> {
      ops.iter().rev().find_map(|op| {
         match op {
            Op::Create { id: n, props, .. } | Op::Update { id: n, props } if *n == id => {
               crate::get_prop(props, prop)
            },
            _ => None,
         }
      })
   }

   #[test]
   fn blur_fallback_is_themed_in_each_host_batch_before_a_button_is_tagged() {
      let (mut m, mut a) = (Mirror::default(), Accents::default());
      let blur = crate::prop!("blur");
      let active = crate::prop!("activeBlur");
      let fallback = crate::prop!("fallback");
      let radius = crate::prop!("radius");
      let brand = color(0xFF58_65F2);
      let regular = Value::Obj(vec![
         (fallback.key(), brand),
         (radius.key(), Value::I32(10)),
      ]);
      let pressed = Value::Map(vec![("fallback".into(), color(0x8058_65F2))]);
      a.set("theme", Some(DARK));
      let ops = send(&mut m, &mut a, vec![
         create(1, ViewKind::Stack, vec![
            (blur, regular.clone()),
            (active, pressed.clone()),
         ]),
         create(2, ViewKind::Text, vec![(Prop::COLOR, color(0xFFFF_FFFF))]),
         Op::Children {
            id:  1,
            ids: vec![2],
         },
      ]);
      assert_eq!(
         get(&ops, 1, blur).and_then(blur_fallback),
         Some(DARK.primary)
      );
      assert_eq!(
         get(&ops, 1, active).and_then(blur_fallback),
         Some(0x80EF_B3C5)
      );
      assert_eq!(get(&ops, 2, Prop::COLOR), Some(&color(DARK.on_primary)));
      assert_eq!(
         get(&ops, 1, blur).and_then(|v| record_field(v, radius)),
         Some(&Value::I32(10))
      );

      a.set("theme", Some(PINK));
      assert_eq!(
         get(&a.refresh(&m), 1, blur).and_then(blur_fallback),
         Some(PINK.primary)
      );
      let ops = send(&mut m, &mut a, vec![Op::Update {
         id:    1,
         props: vec![(active, pressed.clone()), (blur, regular.clone())],
      }]);
      assert_eq!(
         get(&ops, 1, active).and_then(blur_fallback),
         Some(0x8081_4D5F)
      );
      a.set("theme", None);
      let restored = a.refresh(&m);
      assert_eq!(get(&restored, 1, blur), Some(&regular));
      assert_eq!(get(&restored, 1, active), Some(&pressed));
      a.set("theme", Some(DARK));
      assert_eq!(
         get(&a.refresh(&m), 2, Prop::COLOR),
         Some(&color(DARK.on_primary))
      );
      let ops = send(&mut m, &mut a, vec![Op::Update {
         id:    1,
         props: vec![(blur, Value::Null), (active, Value::Null)],
      }]);
      assert_eq!(get(&ops, 1, blur), Some(&Value::Null));
      assert_eq!(get(&ops, 2, Prop::COLOR), Some(&color(0xFFFF_FFFF)));
      assert!(get(&a.refresh(&m), 1, blur).is_none());
   }

   #[test]
   fn reaction_reuse_and_theme_changes_keep_host_alpha_and_current_state() {
      let (mut m, mut a) = (Mirror::default(), Accents::default());
      let bg = crate::prop!("background");
      let stroke = crate::prop!("borderColor");
      let original = color(0x3058_65F2);
      let ops = send(&mut m, &mut a, vec![create(1, ViewKind::View, vec![
         (bg, original.clone()),
         (stroke, color(0xFF58_65F2)),
      ])]);
      assert_eq!(get(&ops, 1, bg), Some(&original));
      a.set("theme", Some(PINK));
      let ops = a.refresh(&m);
      assert_eq!(get(&ops, 1, bg), Some(&color(0x3081_4D5F)));
      assert_eq!(get(&ops, 1, stroke), Some(&color(PINK.primary)));
      a.set("theme", Some(DARK));
      assert_eq!(get(&a.refresh(&m), 1, bg), Some(&color(0x30EF_B3C5)));
      let neutral = color(0xFF34_3335);
      send(&mut m, &mut a, vec![Op::Update {
         id:    1,
         props: vec![(bg, neutral), (stroke, Value::Null)],
      }]);
      a.set("theme", None);
      assert_eq!(a.refresh(&m), [] as [Op; 0]);
      a.set("theme", Some(PINK));
      send(&mut m, &mut a, vec![Op::Update {
         id:    1,
         props: vec![(bg, original.clone())],
      }]);
      a.set("theme", None);
      assert_eq!(get(&a.refresh(&m), 1, bg), Some(&original));
      send(&mut m, &mut a, vec![
         Op::Delete { ids: vec![1] },
         create(1, ViewKind::Image, vec![(
            Prop::URI,
            Value::Str("icon".into()),
         )]),
      ]);
      a.set("theme", Some(DARK));
      assert_eq!(a.refresh(&m), [] as [Op; 0]);
   }

   #[test]
   fn system_font_survives_new_runs_and_reverts_when_a_row_moves() {
      let (mut m, mut a) = (Mirror::default(), Accents::default());
      a.set(
         "m3e",
         Some(Palette {
            system_links: true,
            ..DARK
         }),
      );
      let key = Prop::FONT_FAMILY;
      let run_font = crate::prop!("font");
      let runs = crate::prop!("spans");
      let make = |family: &str| {
         Value::Obj(vec![
            (run_font.key(), Value::Str(family.into())),
            (crate::prop!("weight").key(), Value::I32(700)),
         ])
      };
      let url = Value::Obj(vec![(
         crate::prop!("url").key(),
         Value::Str("https://example.org".into()),
      )]);
      let raw = Value::Arr(vec![make("gg sans"), make("monospace"), url]);
      send(&mut m, &mut a, vec![
         create(1, ViewKind::View, vec![]),
         create(2, ViewKind::Text, vec![(runs, raw.clone())]),
         Op::Children {
            id:  1,
            ids: vec![2],
         },
      ]);
      assert!(a.font_root("m3e", 1));
      let painted = a.refresh(&m);
      assert_eq!(
         get(&painted, 2, key).and_then(Value::as_str),
         Some("sans-serif")
      );
      let Some(Value::Arr(v)) = get(&painted, 2, runs) else {
         panic!()
      };
      assert_eq!(v[0], make("sans-serif"));
      assert_eq!(v[1], make("monospace"));
      assert_eq!(
         v[2].field(run_font.key()).and_then(Value::as_str),
         Some("sans-serif")
      );
      let moved = send(&mut m, &mut a, vec![Op::Children {
         id:  3,
         ids: vec![2],
      }]);
      assert_eq!(get(&moved, 2, key), Some(&Value::Null));
      let Some(Value::Arr(v)) = get(&moved, 2, runs) else {
         panic!()
      };
      assert_eq!(v[0], make("gg sans"));
      a.set("m3e", None);
      assert_eq!(get(&a.refresh(&m), 2, runs), Some(&raw));
   }

   #[test]
   fn standalone_font_and_theme_can_be_enabled_and_unloaded_in_either_order() {
      let family = Prop::FONT_FAMILY;
      let run_font = crate::prop!("font");
      let runs = crate::prop!("spans");
      let url = crate::prop!("url");
      let bold = crate::prop!("weight");
      let native = Value::Str("gg sans".into());
      let system = Value::Str("sans-serif".into());
      let link = Value::Obj(vec![
         (url.key(), Value::Str("https://example.org".into())),
         (Prop::COLOR.key(), color(0xFF00_6DD4)),
         (bold.key(), Value::I32(700)),
      ]);
      let code = Value::Obj(vec![(run_font.key(), Value::Str("monospace".into()))]);
      let raw = Value::Arr(vec![link.clone(), code.clone()]);
      for font_first in [true, false] {
         let (mut m, mut a) = (Mirror::default(), Accents::default());
         send(&mut m, &mut a, vec![create(7, ViewKind::Text, vec![
            (family, native.clone()),
            (runs, raw.clone()),
         ])]);
         if font_first {
            a.enable_system_font("font");
         } else {
            a.set("theme", Some(PINK));
         }
         let first = a.refresh(&m);
         assert_eq!(get(&first, 7, family), font_first.then_some(&system));
         let Some(Value::Arr(v)) = get(&first, 7, runs) else {
            panic!()
         };
         assert_eq!(v[0].field(run_font.key()), font_first.then_some(&system));
         assert_eq!(
            v[0].field(Prop::COLOR.key()),
            Some(&color(if font_first {
               0xFF00_6DD4
            } else {
               PINK.primary
            }))
         );
         if font_first {
            a.set("theme", Some(PINK));
         } else {
            a.enable_system_font("font");
         }
         let mounted = send(&mut m, &mut a, vec![create(8, ViewKind::Input, vec![(
            crate::prop!("valueSpans"),
            raw.clone(),
         )])]);
         assert_eq!(get(&mounted, 8, family), Some(&system));
         let Some(Value::Arr(input)) = get(&mounted, 8, crate::prop!("valueSpans")) else {
            panic!()
         };
         assert_eq!(
            input[0].field(Prop::COLOR.key()),
            link.field(Prop::COLOR.key())
         );
         let both = a.refresh(&m);
         let Some(Value::Arr(v)) = get(&both, 7, runs) else {
            panic!()
         };
         assert_eq!(v[0].field(run_font.key()), Some(&system));
         assert_eq!(v[0].field(Prop::COLOR.key()), Some(&color(PINK.primary)));
         assert_eq!(v[0].field(url.key()), link.field(url.key()));
         assert_eq!(v[0].field(bold.key()), Some(&Value::I32(700)));
         assert_eq!(v[1], code);
         a.set(if font_first { "font" } else { "theme" }, None);
         let left = a.refresh(&m);
         assert_eq!(
            get(&left, 7, family),
            Some(if font_first { &native } else { &system })
         );
         let Some(Value::Arr(v)) = get(&left, 7, runs) else {
            panic!()
         };
         assert_eq!(v[0].field(run_font.key()), (!font_first).then_some(&system));
         assert_eq!(
            v[0].field(Prop::COLOR.key()),
            Some(&color(if font_first {
               PINK.primary
            } else {
               0xFF00_6DD4
            }))
         );
         a.set(if font_first { "theme" } else { "font" }, None);
         assert_eq!(get(&a.refresh(&m), 7, runs), Some(&raw));
      }
   }

   #[test]
   fn custom_typefaces_survive_inline_styles_and_partial_updates() {
      let (mut m, mut a) = (Mirror::default(), Accents::default());
      a.enable_system_font("font");
      let face = |s: &str| Value::Str(s.into());
      let family = Prop::FONT_FAMILY;
      let spans = crate::prop!("spans");
      let run_font = crate::prop!("font");
      let custom = face("Profile Script");
      let inherited = Value::Map(vec![("weight".into(), Value::I32(700))]);
      let explicit = Value::Obj(vec![(run_font.key(), custom.clone())]);
      let raw = Value::Arr(vec![inherited, explicit.clone()]);
      let ops = send(&mut m, &mut a, vec![create(1, ViewKind::Text, vec![
         (spans, raw.clone()),
         (family, custom.clone()),
      ])]);
      assert_eq!(get(&ops, 1, family), Some(&custom));
      assert_eq!(get(&ops, 1, spans), Some(&raw));
      let update = |v| {
         vec![Op::Update {
            id:    1,
            props: vec![(family, v)],
         }]
      };
      let ops = send(&mut m, &mut a, update(face("gg sans")));
      let Some(Value::Arr(runs)) = get(&ops, 1, spans) else {
         panic!()
      };
      assert_eq!(record_field(&runs[0], run_font), Some(&face("sans-serif")));
      assert_eq!(runs[1], explicit);
      let mut ops = update(custom);
      m.apply(&ops, false);
      assert!(a.rewrite(&mut ops, &m));
      assert_eq!(get(&ops, 1, spans), Some(&raw));
      for f in [
         "serif",
         "monospace",
         "ggsans-personal",
         "ABCGintoDiscordNord",
         "Noto Serif JP",
      ] {
         assert!(!default_family(&face(f)));
      }
      assert!(default_family(&face("ggsans-Bold, NotoSans-Bold")));
      for f in [
         "Sakura",
         "Modern-Medium, ggsans-Normal, NotoSans-Normal",
         "NotoSans-Medium",
      ] {
         assert!(!default_family(&face(f)));
      }
      assert!(!default_family(&Value::I32(42)));
   }

   #[test]
   fn notification_runs_keep_host_weight_code_and_inline_images() {
      let (mut m, mut a) = (Mirror::default(), Accents::default());
      a.enable_system_font("font");
      let text = |s: &str| Value::Str(s.into());
      let normal = Value::Map(vec![
         ("text".into(), text("notice")),
         ("bold".into(), Value::Bool(true)),
      ]);
      let special = [
         Value::Map(vec![("text".into(), text("inherits the title weight"))]),
         Value::Map(vec![("code".into(), Value::Bool(true))]),
         Value::Map(vec![("font".into(), text("aiglyphs"))]),
         Value::Obj(vec![(crate::prop!("image").key(), Value::Obj(vec![]))]),
      ];
      let mut data = vec![normal];
      data.extend_from_slice(&special);
      let spans = crate::prop!("spans");
      let raw = Value::Arr(data);
      let ops = send(&mut m, &mut a, vec![create(12, ViewKind::Text, vec![(
         spans,
         raw.clone(),
      )])]);
      let Some(Value::Arr(records)) = get(&ops, 12, spans) else {
         panic!()
      };
      assert_eq!(records[1..], special);
      assert_eq!(
         record_field(&records[0], crate::prop!("font")),
         Some(&text("sans-serif"))
      );
      assert_eq!(
         record_field(&records[0], crate::prop!("bold")),
         Some(&Value::Bool(true))
      );
      a.set("font", None);
      assert_eq!(get(&a.refresh(&m), 12, spans), Some(&raw));
   }

   #[test]
   fn canvas_button_remaps_fill_words_and_replays_edits_without_coloring_geometry() {
      let (mut m, mut a) = (Mirror::default(), Accents::default());
      a.set("theme", Some(DARK));
      let brand = 0xFF58_65F2_u32.cast_signed();
      let source = vec![258, brand, 1040, brand, 0, 0, 0];
      let ops = send(&mut m, &mut a, vec![
         create(12, ViewKind::View, vec![(
            Prop::ROLE,
            Value::Str("button".into()),
         )]),
         create(13, ViewKind::Canvas, vec![(
            canvas::DRAW,
            Value::Words(source.clone()),
         )]),
         Op::Children {
            id:  12,
            ids: vec![13],
         },
      ]);
      let Some(Value::Words(painted)) = get(&ops, 13, canvas::DRAW) else {
         panic!()
      };
      assert_eq!(painted[1], DARK.primary.cast_signed());
      assert_eq!(painted[3], brand);
      let edited = send(&mut m, &mut a, vec![Op::Update {
         id:    13,
         props: vec![(canvas::EDITS, Value::Words(vec![6, 42]))],
      }]);
      let Some(Value::Words(painted)) = get(&edited, 13, canvas::DRAW) else {
         panic!()
      };
      assert_eq!(painted[1], DARK.primary.cast_signed());
      assert_eq!(painted[6], 42);
      a.set("theme", None);
      let mut expected = source;
      expected[6] = 42;
      assert_eq!(
         get(&a.refresh(&m), 13, canvas::DRAW),
         Some(&Value::Words(expected))
      );
   }

   fn message_row() -> Op {
      create(10, ViewKind::View, vec![(
         Prop::ACCESSIBILITY_ID, Value::Str("message-row".into()),
      )])
   }

   #[test]
   fn swipe_tint_cannot_be_reapplied_by_motion_after_late_attachment() {
      use crate::motion::MAGIC;
      let (mut m, mut a) = (Mirror::default(), Accents::default());
      a.set("m3e", Some(DARK));
      let key = replies::WORKLET;
      let program = Value::Words(vec![MAGIC, 2, 11, 1, 31, 32, 33, 34, 7, 0, 77, 77, 77, 77, 0, -1, 9]);
      let alpha = Value::Words(vec![MAGIC, 1, 7, 0, 77, 77, 77, 77, 0, -1, 9]);
      let icon = |id, name: &str| create(id, ViewKind::Image, vec![
         (Prop::URI, Value::Str(format!("res://{name}"))),
         (key, program.clone()),
      ]);
      let before = send(&mut m, &mut a, vec![
         message_row(),
         create(11, ViewKind::Stack, vec![]),
         create(12, ViewKind::SwipeFill, vec![]),
         create(13, ViewKind::Stack, vec![]),
         icon(14, "ic_circle_fill"),
         icon(15, "ic_swipe_reply"),
         icon(16, "ic_circle_fill"),
         Op::Children { id: 11, ids: vec![16] },
         Op::Children { id: 13, ids: vec![14, 15] },
      ]);
      assert_eq!(get(&before, 14, key), Some(&program));
      assert_eq!(get(&before, 14, Prop::TINT), None);
      let linked = send(&mut m, &mut a, vec![Op::Children { id: 10, ids: vec![11,12,13] }]);
      assert_eq!(get(&linked, 14, key), Some(&alpha));
      assert_eq!(get(&linked, 15, key), Some(&alpha));
      assert_eq!(get(&linked, 14, Prop::TINT), Some(&color(DARK.on_primary)));
      assert_eq!(get(&linked, 15, Prop::TINT), Some(&color(DARK.primary)));
      assert_eq!(get(&linked, 16, key), None);
      assert_eq!(get(&linked, 16, Prop::TINT), None);

      let redraw = send(&mut m, &mut a, vec![Op::Update {
         id: 14, props: vec![(key, program.clone()), (Prop::TINT, color(0xFF58_65F2))],
      }]);
      assert_eq!(get(&redraw, 14, key), Some(&alpha));
      assert_eq!(get(&redraw, 14, Prop::TINT), Some(&color(DARK.on_primary)));
      a.set("m3e", Some(PINK));
      let light = a.refresh(&m);
      assert_eq!(get(&light, 14, Prop::TINT), Some(&color(PINK.on_primary)));
      assert_eq!(get(&light, 15, Prop::TINT), Some(&color(PINK.primary)));
      a.set("m3e", None);
      let restore = a.refresh(&m);
      assert_eq!(get(&restore, 14, key), Some(&program));
      assert_eq!(get(&restore, 14, Prop::TINT), Some(&color(0xFF58_65F2)));
      assert_eq!(get(&restore, 15, Prop::TINT), Some(&Value::Null));
   }

   #[test]
   fn swipe_field_uses_primary_even_when_the_original_paint_is_neutral() {
      let (mut m, mut a) = (Mirror::default(), Accents::default());
      let field = |c| vec![(Prop::COLOR, color(c))];
      a.set("m3e", Some(DARK));
      let first = send(&mut m, &mut a, vec![
         create(7, ViewKind::SwipeFill, field(0xFF19_171D)),
         create(8, ViewKind::View, field(0xFF19_171D)),
         create(9, ViewKind::SwipeFill, vec![]),
      ]);
      assert_eq!(get(&first, 7, Prop::COLOR), Some(&color(DARK.primary)));
      assert_eq!(get(&first, 8, Prop::COLOR), Some(&color(0xFF19_171D)));
      assert_eq!(get(&first, 9, Prop::COLOR), Some(&color(DARK.primary)));
      let changed = send(&mut m, &mut a, vec![Op::Update { id: 7, props: field(0xFF24_2424) }]);
      assert_eq!(get(&changed, 7, Prop::COLOR), Some(&color(DARK.primary)));
      a.set("m3e", Some(PINK));
      assert_eq!(get(&a.refresh(&m), 7, Prop::COLOR), Some(&color(PINK.primary)));
      a.set("m3e", None);
      let restore = a.refresh(&m);
      assert_eq!(get(&restore, 7, Prop::COLOR), Some(&color(0xFF24_2424)));
      assert_eq!(get(&restore, 9, Prop::COLOR), Some(&Value::Null));
   }

   #[test]
   fn unnamed_swipe_images_resolve_only_in_the_action_stack() {
      let (mut m, mut a) = (Mirror::default(), Accents::default());
      let mut ops = vec![message_row(), create(11, ViewKind::SwipeFill, vec![])];
      for id in 12..=15 {
         ops.push(create(id, ViewKind::Stack, vec![]));
      }
      for id in 16..=19 {
         ops.push(create(id, ViewKind::Image, vec![(replies::WORKLET,
            Value::Words(vec![crate::motion::MAGIC, 1, 11, 1, 1, 2, 3, 4]))]));
      }
      for (id, ids) in [(10, vec![11,12]), (12, vec![13]), (13, vec![14,18,19]), (14, vec![15]), (15, vec![16,17])] {
         ops.push(Op::Children { id, ids });
      }
      assert_eq!(send(&mut m, &mut a, ops.clone()), ops);
      a.set("m3e", Some(DARK));
      let enabled = a.refresh(&m);
      for id in 16..=19 {
         assert_eq!(get(&enabled, id, replies::WORKLET), Some(&Value::Null));
         assert_eq!(get(&enabled, id, Prop::TINT), Some(&color(if id < 18 { DARK.on_primary } else { DARK.primary })));
      }
      let recycled = send(&mut m, &mut a, vec![
         Op::Delete { ids: vec![16] },
         create(16, ViewKind::Image, vec![]),
      ]);
      assert_eq!(get(&recycled, 16, Prop::TINT), None);
      assert_eq!(get(&a.refresh(&m), 16, replies::WORKLET), None);
   }

   #[test]
   fn reply_backing_is_scoped_and_does_not_depend_on_a_row_event() {
      let (mut m, mut a) = (Mirror::default(), Accents::default());
      let key = replies::WORKLET;
      let bg = crate::prop!("background");
      let program = Value::Words(vec![crate::motion::MAGIC, 1, 8, 1, 1, 2, 3, 4]);
      let purple = color(0xFF34_2945);
      a.set("m3e", Some(DARK));
      let ops = send(&mut m, &mut a, vec![
         message_row(),
         create(11, ViewKind::Stack, vec![(key,program.clone())]),
         create(12, ViewKind::View, vec![(bg,purple.clone()),(key,program.clone())]),
         create(13, ViewKind::Stack, vec![]),
         create(14, ViewKind::Stack, vec![(bg, purple.clone())]),
         create(15, ViewKind::SwipeFill, vec![]),
         Op::Children { id: 13, ids: vec![14] },
         Op::Children { id: 10, ids: vec![11,12,13,15] },
      ]);
      assert_eq!(get(&ops, 11, key), Some(&Value::Null));
      assert_eq!(get(&ops, 12, key), Some(&program));
      assert_eq!(get(&ops, 12, bg), Some(&purple));
      assert_eq!(get(&ops, 14, bg), Some(&color(DARK.container)));
      let changed = send(&mut m, &mut a, vec![Op::Update {
         id: 10, props: vec![(bg, color(0x4059_64F1))],
      }]);
      assert_eq!(get(&changed, 10, bg), Some(&color(0x40EF_B3C5)));
      a.set("m3e", None);
      assert_eq!(get(&a.refresh(&m), 11, key), Some(&program));
   }

   #[test]
   fn native_color_motion_uses_monet_targets_and_keeps_the_spring() {
      let (mut m, mut a) = (Mirror::default(), Accents::default());
      a.set("m3e", Some(PINK));
      let program = Value::Words(vec![-1_792_780_819, 1, 8, 1, 14, 15, 16, 17]);
      send(&mut m, &mut a, vec![create(1, ViewKind::View, vec![(
         crate::prop!("worklet"),
         program,
      )])]);
      let spring = |c: u32| {
         crate::motion::words(
            &[14, 15, 16, 17]
               .into_iter()
               .zip(c.to_be_bytes())
               .map(|(slot, b)| {
                  crate::motion::Command::Spring {
                     slot,
                     target: f32::from(b),
                     spring: crate::motion::Spring::SWITCH,
                  }
               })
               .collect::<Vec<_>>(),
         )
      };
      let ops = send(&mut m, &mut a, vec![Op::Motion {
         words: spring(0x9958_65F2),
      }]);
      assert!(matches!(&ops[0],Op::Motion{words} if *words==spring(0x9981_4d5f)));
      a.set("m3e", Some(DARK));
      assert!(
         a.refresh(&m)
            .iter()
            .any(|op| matches!(op, Op::Motion { .. }))
      );
      let neutral = spring(0xFF83_8383);
      let ops = send(&mut m, &mut a, vec![Op::Motion {
         words: neutral.clone(),
      }]);
      assert!(matches!(&ops[0],Op::Motion{words} if *words==neutral));
      send(&mut m, &mut a, vec![Op::Delete { ids: vec![1] }]);
      assert_eq!(a.refresh(&m), [] as [Op; 0]);
   }

   #[test]
   fn links_only_change_text_paint_and_brand_buttons_pair_their_foreground() {
      let (mut m, mut a) = (Mirror::default(), Accents::default());
      a.set("theme", Some(DARK));
      let text = (Prop::TEXT.key(), Value::Str("link".into()));
      let action = (
         crate::prop!("url").key(),
         Value::Str("https://example.org/".into()),
      );
      let link = Value::Obj(vec![text.clone(), action.clone()]);
      let normal = Value::Obj(vec![text.clone(), (Prop::COLOR.key(), color(0xFF80_2291))]);
      let spans = crate::prop!("spans");
      let bg = crate::prop!("background");
      let original = Value::Arr(vec![normal.clone(), link]);
      let ops = send(&mut m, &mut a, vec![
         create(1, ViewKind::View, vec![(bg, color(0xFF58_65F2))]),
         create(2, ViewKind::Text, vec![(Prop::COLOR, color(0xFFFF_FFFF))]),
         create(3, ViewKind::Text, vec![(spans, original.clone())]),
         create(4, ViewKind::Text, vec![
            (
               Prop::ACCESSIBILITY_ID,
               Value::Str("message.author:1".into()),
            ),
            (Prop::COLOR, color(0xFF58_65F2)),
         ]),
         Op::Children {
            id:  1,
            ids: vec![2, 3, 4],
         },
      ]);
      assert_eq!(get(&ops, 1, bg), Some(&color(DARK.primary)));
      assert_eq!(get(&ops, 2, Prop::COLOR), Some(&color(DARK.on_primary)));
      assert_eq!(get(&ops, 4, Prop::COLOR), Some(&color(0xFF58_65F2)));
      let themed = Value::Arr(vec![
         normal,
         Value::Obj(vec![text, action, (Prop::COLOR.key(), color(DARK.primary))]),
      ]);
      assert_eq!(get(&ops, 3, spans), Some(&themed));
      let ops = send(&mut m, &mut a, vec![Op::Update {
         id:    1,
         props: vec![(bg, color(0xFF44_4444))],
      }]);
      assert_eq!(get(&ops, 2, Prop::COLOR), Some(&color(0xFFFF_FFFF)));
      a.set("theme", None);
      assert_eq!(get(&a.refresh(&m), 3, spans), Some(&original));
   }
}
