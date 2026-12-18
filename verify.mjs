import { readdirSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";

const ROOT = dirname(fileURLToPath(import.meta.url));
const EX = join(ROOT, "examples");
const EXI = join(EX, "input");
const EXR = join(EX, "reference");
const MAIN = readFileSync(join(ROOT, "main.ts"), "utf8");
const TMP = mkdtempSync(join(tmpdir(), "jf-"));
const WORK = join(TMP, "work");
mkdirSync(WORK);
writeFileSync(join(WORK, "main.ts"), MAIN.split("/input").join(join(WORK, "input")).split("/output").join(join(WORK, "output")));
mkdirSync(join(WORK, "input"));
mkdirSync(join(WORK, "output"));

let failures = 0;
let passed = 0;

function fail(msg) {
  failures++;
  console.error("FAIL:", msg);
}

function runCode(input) {
  writeFileSync(join(WORK, "input", "t.in"), input);
  for (const f of readdirSync(join(WORK, "output"))) rmSync(join(WORK, "output", f));
  const r = spawnSync(process.execPath, [join(WORK, "main.ts")], { cwd: WORK, encoding: "utf8", timeout: 20000 });
  if (r.status !== 0) throw new Error("main.ts exited " + r.status + "\n" + r.stderr);
  return readFileSync(join(WORK, "output", "t.out"));
}

function byteCompare(label, got, want) {
  if (got.equals(want)) { passed++; return true; }
  let i = 0;
  while (i < got.length && i < want.length && got[i] === want[i]) i++;
  fail(label + ": mismatch at byte " + i + " got=" + JSON.stringify(got.subarray(Math.max(0, i - 30), i + 50).toString()) + " want=" + JSON.stringify(want.subarray(Math.max(0, i - 30), i + 50).toString()));
  return false;
}

// independent slow reference
function ref(rows) {
  const cols = new Set();
  const maps = [];
  function visit(obj, prefix, map) {
    for (const k of Object.keys(obj)) {
      const v = obj[k];
      const key = prefix ? prefix + "." + k : k;
      if (v !== null && typeof v === "object" && !Array.isArray(v)) visit(v, key, map);
      else {
        cols.add(key);
        let cell;
        if (v === null) cell = "";
        else if (typeof v === "string") cell = v;
        else if (typeof v === "object") cell = JSON.stringify(v);
        else cell = String(v);
        map.set(key, cell);
      }
    }
  }
  for (const row of rows) {
    const map = new Map();
    visit(row, "", map);
    maps.push(map);
  }
  const names = Array.from(cols).sort();
  const quote = (s) => /[",\n\r]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
  const out = [names.map(quote).join(",")];
  for (const map of maps) out.push(names.map((n) => map.has(n) ? quote(map.get(n)) : "").join(","));
  return Buffer.from(out.join("\n") + "\n", "utf8");
}

// example pairs at runtime
const ins = readdirSync(EXI).filter((f) => f.endsWith(".in")).sort();
for (const f of ins) {
  const id = f.slice(0, -3);
  const input = readFileSync(join(EXI, f));
  const want = readFileSync(join(EXR, id + ".out"));
  try {
    byteCompare("example " + id, runCode(input), want);
  } catch (e) { fail("example " + id + ": " + e.message); }
}
console.log("examples checked:", ins.length);

// random nested structures
let seed = 0x9e3779b9;
function rnd() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }
function pick(a) { return a[Math.floor(rnd() * a.length)]; }
const KEYS = ["a", "b", "c", "10", "2", "__proto__", "constructor", "", "x.y", "dot.key", "😀", "é", 'q"q', "c,m", "l\nf", "tab\t", "toString", "0", "01", "length"];
const VALS = ["", "plain", "with,comma", 'with"quote', "line\nfeed", "cr\rhere", "😀 emoji", "\\u0041", 0, -0, 1, -1.5, 1e21, 1e-7, true, false, null, [], [1, "a", null], [true, [2]], "true", "null", "10"];

function makeObj(depth) {
  const o = Object.create(null);
  const n = Math.floor(rnd() * 5);
  for (let i = 0; i < n; i++) {
    const k = pick(KEYS);
    let v;
    if (depth < 5 && rnd() < 0.32) v = makeObj(depth + 1);
    else v = pick(VALS);
    if (rnd() < 0.4) v = structuredClone(v);
    o[k] = v;
  }
  return o;
}

const randomCount = 500;
const batchSize = 25;
for (let start = 0; start < randomCount; start += batchSize) {
  const rows = [];
  for (let i = 0; i < batchSize; i++) rows.push(makeObj(0));
  const input = JSON.stringify(rows);
  const want = ref(JSON.parse(input));
  try {
    byteCompare("random batch " + start, runCode(input), want);
  } catch (e) { fail("random batch " + start + ": " + e.message); }
}

// targeted edge cases incl. raw duplicate keys & unicode escapes
const edges = [
  "[]",
  "[{},{}]",
  "[{}]",
  '[{"a":null,"b":{},"c":{"d":{}}}]',
  '[{"a":1,"a":2,"b":{"c":3},"b":{"d":4}}]',
  '[{"x.y":1,"x":{"y":2}}]',
  '[{"x":{"y":2},"x.y":1}]',
  '[{"__proto__":{"x":1},"constructor":2,"10":"ten","2":"two"}]',
  '[{"s":"\\u0041\\n\\uD83D\\uDE00","k\\u0041":"v"}]',
  '[{"n":-0,"big":1e21,"small":1e-7,"arr":[1, true, null, "a,b"],"str":"a\\"b"}]',
  '[{"":"empty key","a":{"":"nested empty"}}]',
  '[{"a":[],"b":{},"c":null}]'
];
for (let i = 0; i < edges.length; i++) {
  const want = ref(JSON.parse(edges[i]));
  try {
    byteCompare("edge " + i, runCode(edges[i]), want);
  } catch (e) { fail("edge " + i + ": " + e.message); }
}

// timing p1-practice, best of 5 subprocess wall incl. startup
let timingFile = ins.find((f) => f.includes("p1-practice"));
if (!timingFile && ins.length) {
  timingFile = ins.slice().sort((a, b) => readFileSync(join(EXI, b)).length - readFileSync(join(EXI, a)).length)[0];
}
let timingLine = "p1-practice: not found";
if (timingFile) {
  const id = timingFile.slice(0, -3);
  const input = readFileSync(join(EXI, timingFile));
  const times = [];
  for (let r = 0; r < 5; r++) {
    writeFileSync(join(WORK, "input", "time.in"), input);
    for (const f of readdirSync(join(WORK, "output"))) rmSync(join(WORK, "output", f));
    const t0 = performance.now();
    const p = spawnSync(process.execPath, [join(WORK, "main.ts")], { cwd: WORK, encoding: "utf8", timeout: 20000 });
    const dt = performance.now() - t0;
    if (p.status !== 0) { fail("timing run: " + p.stderr); break; }
    times.push(dt);
  }
  if (times.length) {
    const best = Math.min(...times);
    timingLine = "p1-practice (" + timingFile + "): best " + best.toFixed(1) + " ms of [" + times.map((x) => x.toFixed(1)).join(", ") + "]";
    console.log(timingLine);
  }
}

console.log("passed:", passed, "failed:", failures);
rmSync(TMP, { recursive: true, force: true });
if (failures) process.exit(1);
