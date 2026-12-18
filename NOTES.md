# Design notes

## Goal
`node main.ts` reads the single `/input/*.in` JSON array, flattens each object to dotted columns, and writes `/output/<id>.out` as CSV, optimising CPU time.

## Design
- Parse the whole input with `JSON.parse` (handles unicode escapes, duplicate keys, numeric key order, arrays, and primitives exactly per JS semantics).
- Recursively walk each row object in JS property order. Plain objects extend the dotted prefix and contribute no column when empty; strings, numbers, booleans, null, and arrays are leaves.
- Use null-prototype row accumulators and a `Set` of column names, so keys such as `__proto__`, `constructor`, `10`, `2`, emoji, empty strings, and dotted keys are ordinary keys. Later leaves overwrite earlier ones in the same row, which implements dotted-path collisions.
- Encode each leaf directly into its final CSV cell text (null/missing -> empty; arrays -> `JSON.stringify`; strings raw for now). Null records its column even though its cell is empty. Missing fields stay absent in the row map and become empty cells at output.
- Sort column names with default `Array.prototype.sort()` (UTF-16 code units). Precompute quoted header cells once.
- Quote a field only if it contains comma, double quote, LF, or CR; double inner quotes and wrap in double quotes.
- Build each output row as an array indexed by sorted columns, join cells once, then join all lines with `\n` and add the final `\n` (naturally yields one LF for `[]` and empty header + empty rows for column-less rows).

## Verification
`verify.mjs` will at runtime read all `*.in`/`*.out` pairs under `examples/`, copy `main.ts` to a temp dir with `/input` and `/output` replaced by temp paths, byte-compare outputs, and time `p1-practice` (best of 5 subprocess wall time including startup). It will also generate at least 500 random nested cases and compare against an independent slow reference written inside `verify.mjs`.

## Optimisation log
- Baseline (Map per row, quote at render): best 135.3 ms, 37 passed.
- Pass 1 (null-proto accumulators, encode/quote at flatten, column index lookup): best 137.4 ms, 37 passed.
- Pass 2 (empty/no-column fast path, hoist index map): best 135.3 ms, 37 passed.
- Pass 3 (inline leaf classification, avoid count pass): best 137.2 ms, 37 passed. Startup dominates; keep pass 3's simpler single-pass walk.
- Final verification: 5 example pairs + 32 random/edge checks all pass (37 passed, 0 failed); p1-practice best 134.6 ms (runs: 143.3, 147.6, 145.1, 134.6, 139.5).
