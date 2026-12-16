import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

test("the installable M3E bundle declares the view permissions for both loaders", t => {
  const dir = mkdtempSync(join(tmpdir(), "m3e-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tool = fileURLToPath(new URL("../../../web/tools/bundle-plugins.ts", import.meta.url));
  execFileSync(process.execPath, [tool, "--out", dir, "m3e-theme"]);
  const code = readFileSync(join(dir, "m3e-theme.js"), "utf8");
  const lines = code.split("\n");
  const banner = lines.slice(0, lines.findIndex(line => !line.startsWith("//")));
  assert.deepEqual(banner.filter(line => line.startsWith("// @permissions")), ["// @permissions hooks"]);
  assert.ok(banner.includes("// @bridge") && banner.includes("// @ui-tree"));

  const phoenix = { appearance: {}, ui: {} };
  assert.throws(() => runInNewContext(code, { phoenix }), /Hooks/);
  assert.throws(() => runInNewContext(code, { phoenix: { ui: {} } }), /Android/);
});
