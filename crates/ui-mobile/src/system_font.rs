//! Apply the platform sans-serif to text views and styled inline runs.
//! Keep their last incoming values so a live toggle can restore the same runs.
use std::collections::{
   HashMap,
   HashSet,
};

use phoenix_wire::Value;

use crate::{
   Op,
   Prop,
   Props,
   ViewKind,
   prop,
};

fn default_family(value: &Value) -> bool {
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

fn replace_run(span: &Value, default_label: bool) -> bool {
   if !matches!(span, Value::Obj(_) | Value::Map(_))
      || matches!(
         record_field(span, prop!("code")),
         Some(Value::Bool(true) | Value::I32(1))
      )
      || matches!(
         record_field(span, prop!("image")),
         Some(Value::Obj(_) | Value::Map(_))
      )
   {
      return false;
   }
   let font = record_field(span, prop!("font"));
   match font.and_then(Value::as_str) {
      Some(name) if !name.trim().is_empty() => {
         name != "sans-serif" && font.is_some_and(default_family)
      },
      _ => {
         default_label
            && font.is_none_or(default_family)
            && (font.is_some()
               || record_field(span, prop!("weight")).is_some()
               || record_field(span, prop!("bold")).is_some())
      },
   }
}

fn system_family() -> Value {
   Value::Str("sans-serif".into())
}

fn substitute(key: Prop, value: &Value, default_label: bool) -> Option<Value> {
   if key == Prop::FONT_FAMILY {
      return (default_family(value) && value.as_str() != Some("sans-serif")).then(system_family);
   }
   if key != prop!("spans") && key != prop!("valueSpans") {
      return None;
   }
   let Value::Arr(runs) = value else { return None };
   let mut changed = None;
   for (index, run) in runs.iter().enumerate() {
      // Unstyled runs inherit the TextView's face and weight. Assigning an
      // explicit family to those runs can erase a bold notification title.
      if replace_run(run, default_label) {
         let out = changed.get_or_insert_with(|| runs.clone());
         set_record_field(&mut out[index], prop!("font"), system_family());
      }
   }
   changed.map(Value::Arr)
}

struct Label {
   default_face: bool,
   originals:    Props,
}

impl Label {
   fn update(&mut self, props: &mut Props, enabled: bool) -> bool {
      let previous = self.default_face;
      if let Some(face) = crate::get_prop(props, Prop::FONT_FAMILY) {
         self.default_face = default_family(face);
      }
      let mut changed = false;
      for (key, value) in &mut *props {
         if *key != Prop::FONT_FAMILY && *key != prop!("spans") && *key != prop!("valueSpans") {
            continue;
         }
         self.originals.retain(|(k, _)| k != key);
         // Remember inherited runs even on a custom label: a later family-only
         // update may change how those same runs should render.
         if enabled && let Some(mapped) = substitute(*key, value, self.default_face) {
            self
               .originals
               .push((*key, std::mem::replace(value, mapped)));
            changed = true;
         } else if *key == Prop::FONT_FAMILY {
            if default_family(value) && value.as_str() != Some("sans-serif") {
               self.originals.push((*key, value.clone()));
            }
         } else if let Value::Arr(runs) = value
            && runs.iter().any(|run| replace_run(run, true))
         {
            self.originals.push((*key, value.clone()));
         }
      }
      if enabled && previous != self.default_face {
         for (key, value) in &self.originals {
            if *key == Prop::FONT_FAMILY || crate::get_prop(props, *key).is_some() {
               continue;
            }
            props.push((
               *key,
               substitute(*key, value, self.default_face).unwrap_or_else(|| value.clone()),
            ));
            changed = true;
         }
      }
      changed
   }
}

#[derive(Default)]
pub struct SystemFont {
   owners: HashSet<String>,
   labels: HashMap<i32, Label>,
}

impl SystemFont {
   /// Apply after other view patches so changing a face preserves the latest
   /// colors, links, weights and input content supplied by the host or plugins.
   pub fn observe(&mut self, ops: &mut [Op]) -> bool {
      let enabled = !self.owners.is_empty();
      let mut changed = false;
      for op in ops {
         match op {
            Op::Create { id, kind, props } => {
               self.labels.remove(id);
               if !matches!(kind, ViewKind::Text | ViewKind::Input | ViewKind::Markup) {
                  continue;
               }
               let inherited = crate::get_prop(props, Prop::FONT_FAMILY).is_none();
               let mut label = Label {
                  default_face: true,
                  originals:    Vec::new(),
               };
               changed |= label.update(props, enabled);
               if inherited {
                  label.originals.push((Prop::FONT_FAMILY, Value::Null));
                  if enabled {
                     props.push((Prop::FONT_FAMILY, system_family()));
                     changed = true;
                  }
               }
               self.labels.insert(*id, label);
            },
            Op::Update { id, props } => {
               if let Some(label) = self.labels.get_mut(id) {
                  changed |= label.update(props, enabled);
               }
            },
            Op::Delete { ids } => {
               for id in ids {
                  self.labels.remove(id);
               }
            },
            _ => {},
         }
      }
      changed
   }

   pub fn set_owner(&mut self, plugin: &str, enable: bool) -> Vec<Op> {
      let was_empty = self.owners.is_empty();
      if enable {
         self.owners.insert(plugin.into());
      } else {
         self.owners.remove(plugin);
      }
      if was_empty == self.owners.is_empty() {
         return Vec::new();
      }
      self
         .labels
         .iter()
         .filter_map(|(&id, label)| {
            let props: Props = label
               .originals
               .iter()
               .filter_map(|(key, original)| {
                  let mapped = substitute(*key, original, label.default_face)?;
                  Some((*key, if enable { mapped } else { original.clone() }))
               })
               .collect();
            (!props.is_empty()).then_some(Op::Update { id, props })
         })
         .collect()
   }
}

#[cfg(test)]
mod tests {
   use super::*;
   use crate::get_prop;

   fn text(s: &str) -> Value {
      Value::Str(s.into())
   }

   #[test]
   fn refresh_restores_the_latest_styled_runs_and_drops_recycled_labels() {
      let mut font = SystemFont::default();
      let spans = prop!("spans");
      let original = Value::Map(vec![
         ("text".into(), text("example")),
         ("font".into(), text("gg sans")),
         ("url".into(), text("https://example.org")),
         ("weight".into(), Value::I32(700)),
      ]);
      let special = [
         Value::Obj(vec![(prop!("font").key(), text("monospace"))]),
         Value::Map(vec![("font".into(), text("aiglyphs"))]),
         Value::Map(vec![("code".into(), Value::Bool(true))]),
         Value::Map(vec![("image".into(), Value::Map(Vec::new()))]),
         Value::Obj(vec![(prop!("text").key(), text("inherits title weight"))]),
      ];
      let mut items = vec![original.clone()];
      items.extend_from_slice(&special);
      let mut create = [Op::Create {
         id:    7,
         kind:  ViewKind::Text,
         props: vec![(spans, Value::Arr(items))],
      }];
      assert!(!font.observe(&mut create));
      let first = font.set_owner("reader", true);
      let [Op::Update { id: 7, props }] = first.as_slice() else {
         panic!("missing update");
      };
      assert_eq!(get_prop(props, Prop::FONT_FAMILY), Some(&system_family()));
      let Some(Value::Arr(runs)) = get_prop(props, spans) else {
         panic!("missing runs");
      };
      assert_eq!(
         record_field(&runs[0], prop!("weight")),
         Some(&Value::I32(700))
      );
      assert_eq!(
         record_field(&runs[0], prop!("url")),
         record_field(&original, prop!("url"))
      );
      assert_eq!(
         record_field(&runs[0], prop!("font")),
         Some(&system_family())
      );
      assert_eq!(runs[1..], special);
      assert_eq!(font.set_owner("second", true), [] as [Op; 0]);
      let mut latest = original;
      set_record_field(&mut latest, Prop::COLOR, Value::I32(42));
      let replacement = Value::Arr(vec![latest]);
      let mut update = [Op::Update {
         id:    7,
         props: vec![(spans, replacement.clone())],
      }];
      assert!(font.observe(&mut update));
      assert_eq!(font.set_owner("reader", false), [] as [Op; 0]);
      let restore = font.set_owner("second", false);
      let [Op::Update { id: 7, props }] = restore.as_slice() else {
         panic!("missing restore");
      };
      assert_eq!(get_prop(props, spans), Some(&replacement));
      assert_eq!(get_prop(props, Prop::FONT_FAMILY), Some(&Value::Null));
      font.observe(&mut [Op::Create {
         id:    7,
         kind:  ViewKind::Image,
         props: vec![],
      }]);
      assert_eq!(font.set_owner("reader", true), [] as [Op; 0]);
   }

   #[test]
   fn custom_families_survive_updates_in_both_span_formats() {
      let mut font = SystemFont::default();
      font.set_owner("reader", true);
      let family = prop!("font");
      let custom = text("Sakura, gg sans");
      let base = text("ggsans-Bold, NotoSans-Bold");
      let fields = [
         Value::Map(vec![("font".into(), custom.clone())]),
         Value::Obj(vec![(family.key(), base.clone())]),
         Value::Map(vec![("weight".into(), Value::I32(600))]),
      ];
      let spans = Value::Arr(fields.to_vec());
      let mut create = [Op::Create {
         id:    42,
         kind:  ViewKind::Input,
         props: vec![
            (prop!("valueSpans"), spans.clone()),
            (Prop::FONT_FAMILY, custom.clone()),
            (prop!("spans"), spans.clone()),
         ],
      }];
      let check_runs = |props: &Props, inherited_is_system: bool| {
         for key in [prop!("valueSpans"), prop!("spans")] {
            let Some(Value::Arr(runs)) = get_prop(props, key) else {
               panic!("missing runs")
            };
            assert_eq!(runs[0], fields[0]);
            assert_eq!(record_field(&runs[1], family), Some(&system_family()));
            assert_eq!(
               record_field(&runs[2], family).and_then(Value::as_str),
               inherited_is_system.then_some("sans-serif")
            );
         }
      };
      assert!(font.observe(&mut create));
      let Op::Create { props, .. } = &create[0] else {
         unreachable!()
      };
      assert_eq!(get_prop(props, Prop::FONT_FAMILY), Some(&custom));
      check_runs(props, false);
      for (face, default) in [(base, true), (custom, false)] {
         let mut update = [Op::Update {
            id:    42,
            props: vec![(Prop::FONT_FAMILY, face.clone())],
         }];
         assert!(font.observe(&mut update));
         let Op::Update { props, .. } = &update[0] else {
            unreachable!()
         };
         let expected = if default { system_family() } else { face };
         assert_eq!(get_prop(props, Prop::FONT_FAMILY), Some(&expected));
         check_runs(props, default);
      }
      let restore = font.set_owner("reader", false);
      let [Op::Update { id: 42, props }] = restore.as_slice() else {
         panic!("missing restore")
      };
      assert_eq!(get_prop(props, prop!("spans")), Some(&spans));
      assert_eq!(get_prop(props, prop!("valueSpans")), Some(&spans));
      assert_eq!(get_prop(props, Prop::FONT_FAMILY), None);
   }

   #[test]
   fn new_inputs_inherit_the_system_face_and_keep_their_text() {
      let mut font = SystemFont::default();
      font.set_owner("reader", true);
      let run = Value::Obj(vec![
         (prop!("weight").key(), Value::I32(700)),
         (prop!("text").key(), text("hello")),
      ]);
      let mut ops = [Op::Create {
         id:    3,
         kind:  ViewKind::Input,
         props: vec![
            (prop!("valueSpans"), Value::Arr(vec![run])),
            (Prop::VALUE, text("hello")),
         ],
      }];
      assert!(font.observe(&mut ops));
      let Op::Create { props, .. } = &ops[0] else {
         unreachable!()
      };
      assert_eq!(get_prop(props, Prop::VALUE), Some(&text("hello")));
      let Some(Value::Arr(runs)) = get_prop(props, prop!("valueSpans")) else {
         panic!("missing runs");
      };
      assert_eq!(
         record_field(&runs[0], prop!("font")),
         Some(&system_family())
      );
      assert_eq!(get_prop(props, Prop::FONT_FAMILY), Some(&system_family()));
      font.observe(&mut [Op::Delete { ids: vec![3] }]);
      assert_eq!(font.set_owner("reader", false), [] as [Op; 0]);
   }
}
