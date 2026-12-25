import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Text the production build would drop (k-1109).
 *
 * Next.js 16.2.11's minifier joins two templates added with `+` when both hold only constants,
 * and loses the end of the first: `x${C}y` + `p${C}q` comes out as "x1p1q". Tests and `npm run
 * dev` don't minify, so only the built app is wrong: it once wrote Word files with broken XML.
 *
 * Every template that has another part added after it gets a mark at its end, the file goes
 * through Next's own minifier, and a mark that is gone is reported. The way out is one template
 * for both: `x${C}yp${C}q`.
 *
 *   node scripts/check-minify.mjs        (also run by `postbuild` and `check-minify.test.ts`)
 */
const require = createRequire(import.meta.url);
const ts = require('typescript');
const swc = require('next/dist/build/swc/index.js');

const isPlus = (node) => ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken;
const lastPart = (node) => {
  let at = node;
  while (ts.isParenthesizedExpression(at) || isPlus(at)) at = isPlus(at) ? at.right : at.expression;
  return at;
};

/** The lines of `source` holding a template whose end the minifier drops. */
export async function droppedText(source, name = 'file.tsx') {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
  const ends = [];
  const visit = (node) => {
    if (isPlus(node)) {
      const left = lastPart(node.left);
      if (ts.isTemplateExpression(left)) ends.push({ at: left.getEnd() - 1, line: file.getLineAndCharacterOfPosition(left.getStart()).line + 1 });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  if (ends.length === 0) return [];
  const mark = (at) => `@@end${at}@@`;
  let marked = source;
  for (const { at } of [...ends].sort((a, b) => b.at - a.at)) marked = marked.slice(0, at) + mark(at) + marked.slice(at);
  const js = ts.transpileModule(marked, { fileName: name, compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  await swc.loadBindings();
  // Unused code stays, or its marks would go with it.
  const { code } = await swc.minify(js, { compress: { unused: false, dead_code: false }, mangle: false, module: true });
  return ends.filter(({ at }) => !code.includes(mark(at))).map(({ line }) => line);
}

const sources = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.(test|d)\.tsx?$/.test(entry.name) ? [path] : [];
  });

/** `file:line` of every place under `src` where the build would lose text. */
export async function droppedInSource(root) {
  const found = [];
  for (const path of sources(join(root, 'src'))) {
    const source = readFileSync(path, 'utf8');
    if (!source.includes('${')) continue;
    for (const line of await droppedText(source, path)) found.push(`${relative(root, path)}:${line}`);
  }
  return found;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const found = await droppedInSource(fileURLToPath(new URL('..', import.meta.url)));
  if (found.length > 0) {
    console.error(`check-minify: the build drops text here; make the templates one:\n  ${found.join('\n  ')}`);
    process.exit(1);
  }
  console.log('check-minify: no text lost to the minifier');
}
