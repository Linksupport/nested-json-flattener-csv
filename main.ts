import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";

const IN = "/input";
const OUT = "/output";
const inName = readdirSync(IN).find((f) => f.endsWith(".in"))!;
const raw = readFileSync(IN + "/" + inName, "utf8");
const rows: any[] = JSON.parse(raw);

const cols = new Set<string>();
const flat: any[] = new Array(rows.length);
const Q = /[",\n\r]/;
const q = (s: string) => (Q.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s);

function walk(obj: any, prefix: string, acc: any) {
  for (const k in obj) {
    const v = obj[k];
    const key = prefix ? prefix + "." + k : k;
    if (v === null) {
      cols.add(key);
      acc[key] = "";
    } else if (typeof v === "object") {
      if (Array.isArray(v)) {
        cols.add(key);
        const s = JSON.stringify(v);
        acc[key] = Q.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      } else {
        walk(v, key, acc);
      }
    } else {
      cols.add(key);
      acc[key] = typeof v === "string" ? q(v) : String(v);
    }
  }
}

for (let i = 0; i < rows.length; i++) {
  const acc = Object.create(null);
  walk(rows[i], "", acc);
  flat[i] = acc;
}

const names = [...cols].sort();
const n = names.length;
const colIdx: any = Object.create(null);
for (let j = 0; j < n; j++) colIdx[names[j]] = j;

const out: string[] = new Array(rows.length + 1);
out[0] = names.map(q).join(",");
for (let i = 0; i < rows.length; i++) {
  const acc = flat[i];
  const cells = new Array(n).fill("");
  for (const k in acc) cells[colIdx[k]] = acc[k];
  out[i + 1] = cells.join(",");
}

mkdirSync(OUT, { recursive: true });
writeFileSync(OUT + "/" + inName.slice(0, -3) + ".out", out.join("\n") + "\n");
