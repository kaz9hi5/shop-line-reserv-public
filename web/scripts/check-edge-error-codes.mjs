import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const webFile = path.join(here, "../src/lib/edge-errors.ts");
const edgeFile = path.join(here, "../../supabase/functions/_shared/error-codes.ts");

const CONST_RE = /export const (EDGE_(?:ERROR|WARNING)_[A-Z0-9_]+) = "([^"]*)";/g;

function readConstants(file) {
  const text = fs.readFileSync(file, "utf8");
  const map = new Map();
  for (const match of text.matchAll(CONST_RE)) {
    map.set(match[1], match[2]);
  }
  if (map.size === 0) {
    throw new Error(`${file} から EDGE_ERROR_ / EDGE_WARNING_ 定数を読めませんでした`);
  }
  return map;
}

function diff(leftName, left, rightName, right) {
  const lines = [];
  for (const [name, value] of left) {
    if (!right.has(name)) {
      lines.push(`${leftName} にだけある: ${name}`);
      continue;
    }
    if (right.get(name) !== value) {
      lines.push(`${name} の値が違う: ${leftName}=${value} / ${rightName}=${right.get(name)}`);
    }
  }
  for (const name of right.keys()) {
    if (!left.has(name)) lines.push(`${rightName} にだけある: ${name}`);
  }
  return lines;
}

if (!fs.existsSync(edgeFile)) {
  console.log(
    "skip edge error-code check: supabase/functions/_shared/error-codes.ts is outside this build"
  );
  process.exit(0);
}

const web = readConstants(webFile);
const edge = readConstants(edgeFile);
const mismatches = [
  ...[...web].flatMap(([name, value]) =>
    name === value ? [] : [`${webFile}: ${name} の値が定数名と違う (${value})`]
  ),
  ...[...edge].flatMap(([name, value]) =>
    name === value ? [] : [`${edgeFile}: ${name} の値が定数名と違う (${value})`]
  ),
  ...diff("web/src/lib/edge-errors.ts", web, "supabase/functions/_shared/error-codes.ts", edge),
];

if (mismatches.length > 0) {
  console.error("Edge の識別子が一致しません:");
  for (const line of mismatches) console.error(`- ${line}`);
  process.exit(1);
}

console.log(`edge error codes match (${web.size})`);
