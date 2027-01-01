// Did the build cut something out of the game that is needed?
//
//   node scripts/build-kept.mjs
//
// Rollup works out what can never happen and leaves it out. On 31 December 2026 it was wrong
// once: the hit test of the drones became "return false", so nobody could shoot one on the live
// site, while the dev server, which does not build, was fine. This builds the game unminified and
// lists every function whose built body is far smaller than its source. What is known to be
// right (code for the dev server only) is in KNOWN. Run it before something goes live.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { build } from "vite";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
/** Built smaller than this share of the source: worth a look. */
const LEFT = 0.72;
/** Below this many parts a function says nothing. */
const SMALL = 12;

/** Smaller on purpose: dev server only, or types that count as parts. */
const KNOWN = new Set([
  "=state", "=play", "=go", "=rowOf", "createAudioContext", "markBootEvent", "whyNotCounted", "takeHitboxDebugShots",
  "createRestPlace", "registerProbeSource", "recordEvent", "recordHit", "=read", "GripFingers.record", "Gunfire.onStop",
  "setIkDebugContext", "recordArmIk", "createFlowing", "createSpot", "Root", "=createRestPlace", "=createFlowing", "=createSpot",
  // The one of ?movedebug; and a switch over the worlds in which nothing is fetched any more.
  "=teleport", "preloadPracticeMapAssets",
]);

const isTypeOnly = (node) => ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node);

/** Every named function of a file with the number of its parts. */
function measure(text, file, into) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : undefined);
  const count = (root) => {
    let parts = 0;
    const visit = (node) => {
      if (isTypeOnly(node)) return;
      if (ts.isIfStatement(node) && /import\.meta\.env\.DEV/.test(node.expression.getText(source))) return;
      parts += 1;
      ts.forEachChild(node, visit);
    };
    visit(root);
    return parts;
  };
  const visit = (node, owner) => {
    let name = null;
    let body = null;
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) owner = node.name?.text ?? owner;
    if ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) || ts.isGetAccessor(node)) && node.name && node.body) {
      name = (ts.isFunctionDeclaration(node) ? "" : `${owner ?? ""}.`) + node.name.getText(source);
      body = node.body;
    } else if (
      (ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node) || ts.isPropertyDeclaration(node)) &&
      node.initializer && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      name = (ts.isPropertyDeclaration(node) ? `${owner ?? ""}.` : "=") + node.name.getText(source);
      body = node.initializer.body;
    }
    if (name) {
      // The build gives names that come twice a number.
      const key = name.replace(/\$\d+$/, "").replace(/(\w)\d+$/, "$1");
      if (!into.has(key)) into.set(key, []);
      into.get(key).push({ parts: count(body), file });
    }
    ts.forEachChild(node, (child) => visit(child, owner));
  };
  visit(source, null);
}

function measureSources(folder, into) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      // The tuning menu is not in a build.
      if (entry.name !== "tuning") measureSources(file, into);
    } else if (/\.tsx?$/.test(file)) measure(readFileSync(file, "utf8"), file, into);
  }
}

const out = mkdtempSync(path.join(tmpdir(), "greytrace-kept-"));
const written = new Map();
const built = new Map();
try {
  await build({ root: ROOT, logLevel: "error", build: { outDir: out, emptyOutDir: true, minify: false, reportCompressedSize: false } });
  measureSources(path.join(ROOT, "src"), written);
  const assets = path.join(out, "assets");
  for (const file of readdirSync(assets)) {
    if (file.endsWith(".js")) measure(readFileSync(path.join(assets, file), "utf8"), file, built);
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}

let bad = 0;
for (const [name, sources] of written) {
  const found = (built.get(name) ?? []).map(({ parts }) => parts).sort((a, b) => a - b);
  // Names that many functions share cannot be told apart.
  if (found.length === 0 || sources.length > 6 || KNOWN.has(name)) continue;
  sources.sort((a, b) => a.parts - b.parts);
  sources.forEach(({ parts, file }, i) => {
    const near = found.length === sources.length
      ? found[i]
      : found.reduce((best, next) => (Math.abs(next - parts) < Math.abs(best - parts) ? next : best));
    if (parts <= SMALL || near >= parts * LEFT) return;
    bad += 1;
    console.log(`${name}: ${parts} parts in ${path.relative(ROOT, file)}, ${near} in the build`);
  });
}
console.log(bad ? `${bad} to look at` : `Nothing missing (${written.size} names)`);
process.exitCode = bad ? 1 : 0;
