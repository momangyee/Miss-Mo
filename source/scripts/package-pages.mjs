import {readFile, writeFile, mkdir} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const output = path.join(root, "publish");
let html = await readFile(path.join(dist, "index.html"), "utf8");

function assetPath(reference) {
  if (/^(?:[a-z]+:)?\/\//i.test(reference) || reference.startsWith("data:")) {
    throw new Error(`Expected a local build asset, received ${reference}`);
  }
  const resolved = path.resolve(dist, reference.replace(/^\.\//, "").replace(/^\//, ""));
  if (!resolved.startsWith(`${dist}${path.sep}`)) throw new Error("Build asset escapes dist directory.");
  return resolved;
}

let scripts = 0;
const scriptMatches = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>\s*<\/script>/gi)];
for (const match of scriptMatches) {
  const js = await readFile(assetPath(match[1]), "utf8");
  const source = ts.createSourceFile("bundle.js", js, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  if (source.parseDiagnostics.length) throw new Error("Built JavaScript could not be parsed.");
  let imports = false;
  function visit(node) {
    if (ts.isImportDeclaration(node) || (ts.isExportDeclaration(node) && node.moduleSpecifier) ||
      (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)) imports = true;
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (imports) throw new Error("Self-contained package must not contain module imports or dynamic chunks.");
  html = html.replace(match[0], () => `<script type="module">${js.replace(/<\/script/gi, "<\\/script")}</script>`);
  scripts++;
}
if (scripts !== 1) throw new Error(`Expected one bundled script, found ${scripts}.`);

let styles = 0;
const styleMatches = [...html.matchAll(/<link\b(?=[^>]*\brel=["']stylesheet["'])[^>]*\bhref=["']([^"']+)["'][^>]*>/gi)];
for (const match of styleMatches) {
  const css = await readFile(assetPath(match[1]), "utf8");
  if (/@import\s/i.test(css)) throw new Error("Stylesheet contains an unresolved import.");
  html = html.replace(match[0], () => `<style>${css.replace(/<\/style/gi, "<\\/style")}</style>`);
  styles++;
}
if (!styles) throw new Error("No bundled stylesheet was found.");

const iconMatches = [...html.matchAll(/<link\b(?=[^>]*\brel=["']icon["'])[^>]*\bhref=["']([^"']+)["'][^>]*>/gi)];
for (const match of iconMatches) {
  const bytes = await readFile(assetPath(match[1]));
  const data = `data:image/svg+xml;base64,${bytes.toString("base64")}`;
  html = html.replace(match[0], () => `<link rel="icon" type="image/svg+xml" href="${data}">`);
}
html = html.replace(/<link\b(?=[^>]*\brel=["']modulepreload["'])[^>]*>/gi, "");
if (/<script\b[^>]*\bsrc=/i.test(html) || /<link\b[^>]*\bhref=["'](?!data:)/i.test(html)) {
  throw new Error("Package still refers to a separate script, stylesheet, or icon.");
}
await mkdir(output, {recursive: true});
await writeFile(path.join(output, "index.html"), html);
await writeFile(path.join(output, ".nojekyll"), "");
const readme = await readFile(path.join(root, "README.md"), "utf8");
await writeFile(path.join(output, "README.md"), readme);
console.log(JSON.stringify({directory: output, html: path.join(output, "index.html"), bytes: Buffer.byteLength(html), scripts, styles, selfContained: true}));
