//! Phoenix animates the swipe disk's tint independently of the field behind it.
//! Resolve it from the live row, including when its anonymous children arrive
//! in a later batch without a corresponding press event.
use phoenix_wire::Value;

use super::{Palette, argb, colored};
use crate::{Prop, ViewKind, mirror::Mirror, motion};

pub(super) const WORKLET: Prop = crate::prop!("worklet");
const IMAGE_TINT: i32 = 11;
const BACKGROUND: i32 = 8;

fn asset(mirror: &Mirror, id: i32) -> Option<&str> {
   let uri = mirror.uri(id)?;
   uri.split(['?', '#']).next()?.rsplit('/').next()
}

fn disk(mirror: &Mirror, id: i32) -> Option<bool> {
   if mirror.kind(id) != Some(&ViewKind::Image) {
      return None;
   }
   let mut branch = id;
   for _ in 0..6 {
      let parent = mirror.parent(branch)?;
      let nodes = mirror.kids(parent);
      if let Some(at) = nodes.iter().position(|&n| mirror.kind(n) == Some(&ViewKind::SwipeFill)) {
         if nodes.get(at + 1) != Some(&branch) {
            return None;
         }
         return match asset(mirror, id) {
            Some("ic_circle_fill") => Some(true),
            Some("ic_swipe_reply" | "ic_swipe_edit" | "ic_mana_pencil" | "ic_mana_undo") => {
               Some(false)
            },
            _ if mirror
               .uri(id)
               .is_some_and(|uri| uri.starts_with("https://") || uri.starts_with("data:")) =>
            {
               None
            },
            // 360208 can supply the two disks and two glyphs as unnamed
            // images. Only use position inside the exact action stack.
            _ => {
               let [group] = mirror.kids(branch) else {
                  return None;
               };
               let [nested, first, second] = mirror.kids(*group) else {
                  return None;
               };
               let [pair] = mirror.kids(*nested) else {
                  return None;
               };
               let [a, b] = mirror.kids(*pair) else {
                  return None;
               };
               if [a, b, first, second]
                  .iter()
                  .any(|&&n| mirror.kind(n) != Some(&ViewKind::Image))
               {
                  return None;
               }
               Some(id == *a || id == *b)
            },
         };
      }
      if mirror.kind(parent) != Some(&ViewKind::Stack) {
         break;
      }
      branch = parent;
   }
   None
}

fn backing(mirror: &Mirror, id: i32) -> bool {
   if mirror.accessibility_id(id) == Some("message-row") {
      return true;
   }
   if mirror.kind(id) != Some(&ViewKind::Stack) || !mirror.kids(id).is_empty() {
      return false;
   }
   let Some(parent) = mirror.parent(id) else {
      return false;
   };
   if mirror.accessibility_id(parent) == Some("message-row") {
      return mirror.kids(parent).first() == Some(&id);
   }
   // The transient selection overlay is a separate empty stack just
   // before swipeFill. Do not descend into the actual message column.
   mirror.kind(parent) == Some(&ViewKind::Stack)
      && mirror.kids(parent) == [id]
      && mirror.parent(parent).is_some_and(|row| {
         mirror.accessibility_id(row) == Some("message-row")
            && mirror
               .kids(row)
               .windows(2)
               .any(|w| w[0] == parent && mirror.kind(w[1]) == Some(&ViewKind::SwipeFill))
      })
}

fn color_program(v: &Value, channel: i32) -> bool {
   matches!(v, Value::Words(w) if motion::channel_table(w).is_some_and(|entries| entries.iter().any(|e| e[0] == channel)))
}

pub(super) fn needs_tint(mirror: &Mirror, id: i32, props: &crate::Props) -> bool {
   mirror.kind(id) == Some(&ViewKind::Image)
      && crate::get_prop(props, Prop::TINT).is_none()
      && (matches!(
         asset(mirror, id),
         Some("ic_circle_fill" | "ic_swipe_reply" | "ic_swipe_edit")
      ) || crate::get_prop(props, WORKLET).is_some_and(|v| color_program(v, IMAGE_TINT))
         || disk(mirror, id).is_some())
}

fn wash(key: Prop, v: &Value) -> bool {
   if !matches!(
      key.name(),
      Some("background" | "bg" | "activeBackground" | "fill")
   ) {
      return false;
   }
   argb(v).is_some_and(|c| {
      let [alpha, r, g, b] = c.to_be_bytes();
      alpha != 0
         && b.saturating_sub(g) >= 12
         && b.saturating_sub(r) > 5
         && g <= r.saturating_add(18)
   })
}

pub(super) fn candidate(mirror: &Mirror, id: i32, key: Prop, v: &Value) -> bool {
   if key == Prop::COLOR && mirror.kind(id) == Some(&ViewKind::SwipeFill) {
      return true;
   }
   if key == WORKLET {
      return match mirror.kind(id) {
         Some(ViewKind::Image) => color_program(v, IMAGE_TINT),
         Some(ViewKind::View | ViewKind::Stack) => color_program(v, BACKGROUND),
         _ => false,
      };
   }
   if key == Prop::TINT {
      return matches!(v, Value::Null) || disk(mirror, id).is_some();
   }
   wash(key, v) && backing(mirror, id)
}

pub(super) fn replacement(m: &Mirror, id: i32, key: Prop, v: &Value, p: Palette) -> Option<Value> {
   if key == Prop::COLOR && m.kind(id) == Some(&ViewKind::SwipeFill) {
      return Some(Value::I64(i64::from(p.primary)));
   }
   if key == WORKLET {
      let Value::Words(w) = v else { return None };
      let channel = if disk(m, id).is_some() {
         IMAGE_TINT
      } else if backing(m, id) {
         BACKGROUND
      } else {
         return None;
      };
      return motion::without_channel(w, channel);
   }
   if key == Prop::TINT {
      let tint = if disk(m, id)? {
         p.on_primary
      } else {
         p.primary
      };
      return Some(Value::I64(i64::from(tint)));
   }
   if wash(key, v) && backing(m, id) {
      let color = argb(v)?;
      return Some(colored(
         color,
         if color >> 24 == 255 {
            p.container
         } else {
            p.primary
         },
      ));
   }
   None
}
