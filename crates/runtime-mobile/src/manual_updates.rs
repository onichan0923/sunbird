//! Only the dedicated Android plugin can opt in. The switch is local to
//! this launch and does not change the user's update channel.
use std::sync::atomic::{AtomicBool, Ordering};

use rquickjs::{Ctx, Function, Object};

const PLUGIN: &str = "manual-updates";

static ENABLED: AtomicBool = AtomicBool::new(false);

pub fn register<'js>(ctx: &Ctx<'js>, api: &Object<'js>, plugin: &str) -> rquickjs::Result<()> {
   if plugin == PLUGIN {
      let enable = Function::new(ctx.clone(), || ENABLED.store(true, Ordering::Relaxed))?;
      api.set("manualUpdates", enable)?;
   }
   Ok(())
}

pub fn unload(plugin: &str) {
   if plugin == PLUGIN {
      ENABLED.store(false, Ordering::Relaxed);
   }
}

pub fn enabled() -> bool {
   ENABLED.load(Ordering::Relaxed)
}

pub fn startup() {
   // Discord updates also replace the loader. Manual checks still go
   // through settings::actions::check_updates, which queries both.
   if enabled() {
      phoenix_runtime::update::check_plugins_and_notify();
   } else {
      phoenix_runtime::update::check_and_notify();
      crate::discord_update::check();
   }
}
