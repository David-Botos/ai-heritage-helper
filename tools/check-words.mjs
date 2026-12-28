#!/usr/bin/env node
// Finds words the app shows that nobody has put into Indonesian. Part of `npm test`.
// It reads the source, so it catches a button or message that was never passed to t(), as well as one missing from lib/indonesian.ts.
import { createRequire } from "node:module";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const { parse } = createRequire(import.meta.url)("next/dist/compiled/babel/parser");
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
/** Attributes people see or hear, and ones that never hold words. */
const SPOKEN = new Set(["aria-label", "aria-valuetext", "label", "title", "placeholder", "hint", "alt", "ask", "done"]);
const SILENT = new Set(["className", "d", "viewBox", "style", "key", "href", "src", "id", "name", "type", "role", "transform", "rel", "target", "accept", "autoComplete", "data-key"]);
/** Capitalised, but not for reading: keys, headers, names of things in code. */
const CODE = /^(Escape|Enter|Arrow(Left|Right|Up|Down)|UTC|SHA-256|English|Bahasa Indonesia|Claude|PasswordException|M\d[\d.\s\w-]*|[A-Z_-]+)$/;
const SKIP = new Set(["lib/i18n.ts", "lib/outline.ts", "lib/translate.ts", "lib/indonesian.ts", "lib/env.ts", "app/keys/page.tsx", "components/UploadKeys.tsx", "lib/connector.ts", "lib/connector-rules.ts", "app/mcp/route.ts"]); // the keys page is only for the owner, and the connector speaks to Claude

const letters = (s) => /\p{L}{2,}/u.test(s);
const prose = (s) => letters(s) && !CODE.test(s.trim()) && (/^\s*[“‘]?\p{Lu}\p{Ll}*(?=[\s’'.,…?!:]|$)/u.test(s) || /[’“”…]/.test(s) || /\p{L}{2,}[.?!](\s|$)/u.test(s) || /^[.,]?\s+\p{Ll}+(\s|$)/u.test(s));

/** Every string in a file: `keys` go through t() or mark(), `loose` are shown without. */
export function wordsIn(code, file = "x.tsx") {
  const keys = [], loose = [];
  const line = (n) => n.loc.start.line;
  const plain = (n) => (n.type === "StringLiteral" ? n.value : n.type === "TemplateLiteral" ? n.quasis.map((q) => q.value.cooked).join("{}") : null);
  const isT = (c) => (c.type === "Identifier" && (c.name === "t" || c.name === "mark")) || (c.type === "MemberExpression" && c.object.name === "t" && c.property.name === "rich");
  function visit(n, ctx) {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach((x) => visit(x, ctx));
    if (typeof n.type !== "string" || /^TS|^Import|^Directive/.test(n.type) && !/^TS(As|Satisfies|NonNull)/.test(n.type)) return;
    if (n.type === "CallExpression" && isT(n.callee)) { visit(n.arguments[0], { said: true }); return visit(n.arguments.slice(1), {}); }
    if (n.type === "JSXText") { if (letters(n.value)) loose.push({ file, line: line(n), text: n.value.trim().replace(/\s+/g, " "), node: n }); return; }
    if (n.type === "JSXAttribute") { const name = n.name.name; return SILENT.has(name) ? undefined : visit(n.value, { attr: SPOKEN.has(name) }); }
    if (n.type === "JSXExpressionContainer") return visit(n.expression, { ...ctx, shown: ctx.child || ctx.attr });
    if (n.type === "JSXElement" || n.type === "JSXFragment") { visit(n.openingElement, {}); return visit(n.children, { child: true }); }
    if (n.type === "StringLiteral" || n.type === "TemplateLiteral") {
      const text = plain(n);
      if (ctx.said) keys.push({ file, line: line(n), text });
      else if (!ctx.code && (prose(text) || (ctx.shown && letters(text) && !CODE.test(text)))) loose.push({ file, line: line(n), text, node: n });
      if (n.type === "TemplateLiteral") visit(n.expressions, ctx.said ? {} : ctx);
      return;
    }
    if (n.type === "BinaryExpression" && /^[=!]==?$/.test(n.operator)) { const code = { code: true }; visit(n.left, code); return visit(n.right, code); }
    if (n.type === "ConditionalExpression") { visit(n.test, {}); visit(n.consequent, ctx); return visit(n.alternate, ctx); }
    if (n.type === "LogicalExpression") { visit(n.left, n.operator === "&&" ? {} : ctx); return visit(n.right, ctx); }
    if (n.type === "ObjectProperty") { if (n.computed) visit(n.key, {}); return visit(n.value, /^className$/.test(n.key.name ?? "") ? { code: true } : {}); }
    if (n.type === "MemberExpression") { visit(n.object, {}); return n.computed ? visit(n.property, { code: true }) : undefined; }
    for (const [k, v] of Object.entries(n)) if (k !== "loc" && typeof v === "object") visit(v, { said: ctx.said && n.type === "ParenthesizedExpression", shown: /^(TS|Paren)/.test(n.type) && ctx.shown });
  }
  const quiet = new Set(code.split("\n").flatMap((l, i) => (l.includes("// not words") ? [i + 1] : [])));
  visit(parse(code, { sourceType: "module", plugins: ["typescript", "jsx"] }).program, {});
  return { keys, loose: loose.filter((l) => !quiet.has(l.line)) };
}
export function appFiles() {
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
  return ["app", "components", "lib"].flatMap((d) => walk(join(ROOT, d))).map((f) => relative(ROOT, f)).filter((f) => !SKIP.has(f));
}
/** Sentences the database shows people when it says no. */
function refusals() {
  const dir = join(ROOT, "supabase/migrations"), sql = readdirSync(dir).map((f) => [f, readFileSync(join(dir, f), "utf8")]);
  return sql.flatMap(([file, text]) => [...text.matchAll(/private\.no\('((?:[^']|'')*)'\)|errcode = 'FT002', message = (?:coalesce\([^;]*?, )?'((?:[^']|'')*)'\)?;|\breturn '(\p{Lu}(?:[^']|'')*\.)';/gu)].map((m) => ({ file, line: 0, text: (m[1] ?? m[2] ?? m[3]).replaceAll("''", "'").replaceAll("'", "’") })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { INDONESIAN: words } = await import("../lib/indonesian.ts"), { phraseInIndonesian } = await import("../lib/i18n.ts");
  const found = appFiles().map((f) => wordsIn(readFileSync(join(ROOT, f), "utf8"), f)), used = [...found.flatMap((f) => f.keys), ...refusals()];
  const say = (title, list) => { if (list.length) console.log(`\n${title}\n${list.map((x) => `  ${x.file}${x.line ? `:${x.line}` : ""}  ${JSON.stringify(x.text)}`).join("\n")}`); return list.length; };
  const gaps = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  const known = new Set(used.map((k) => k.text));
  // Questions the app asks by itself come out of the database in English.
  const dir = join(ROOT, "supabase/migrations"), asked = existsSync(dir) ? readdirSync(dir).filter((f) => f >= "0015").flatMap((file) => [...readFileSync(join(dir, file), "utf8").matchAll(/(?:then |else |array\[|, )'([A-Z][^']*\?)'/g)].map((m) => ({ file, line: 0, text: m[1] }))) : [];
  asked.forEach((a) => known.add(a.text));
  const wrong = say("Shown without t(). Wrap it in t(), or in mark() if it’s translated later:", found.flatMap((f) => f.loose))
    + say("No Indonesian yet. Add it to lib/indonesian.ts:", [...new Map([...used, ...asked].filter((k) => letters(k.text) && !Object.hasOwn(words, k.text) && phraseInIndonesian(k.text) === null).map((k) => [k.text, k])).values()])
    + say("The {gaps} don’t match the English:", Object.entries(words).filter(([en, id]) => gaps(en) !== gaps(id)).map(([text]) => ({ file: "lib/indonesian.ts", text })))
    + say("Not used any more. Take it out of lib/indonesian.ts:", Object.keys(words).filter((w) => !known.has(w)).map((text) => ({ file: "lib/indonesian.ts", text })));
  console.log(wrong ? `\n${wrong} to fix.` : `words: all ${known.size} are in Indonesian`);
  process.exitCode = wrong ? 1 : 0;
}
