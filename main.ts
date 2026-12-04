// Sphntr nonogram solver: line-DP propagation + full probing + DFS.
// Deterministic: budgets counted in line-DP work units, never wall clock.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const INPUT = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

let workUsed = 0;
let workCap = 0;

// ---------- per-line automaton (precomputed once per clue list) ----------
// State id = blockIndex * 128 + openRun (openRun 0 = gap before that block).
let lineSeq = 0;
const lineCache = new Map(); // key -> {cells, out} | null (contradiction)
const countCache = new Map();
function hashCells(cells) {
  let h = 2166136261;
  for (let i = 0; i < cells.length; i++) { h ^= cells[i] + 2; h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function makeLine(blocks) {
  const k = blocks.length;
  const states = [];
  const index = new Map();
  const add = (b, r) => {
    const s = b * 128 + r;
    if (!index.has(s)) { index.set(s, states.length); states.push(s); }
    return index.get(s);
  };
  for (let b = 0; b <= k; b++) {
    add(b, 0);
    if (b < k) for (let r = 1; r <= blocks[b]; r++) add(b, r);
  }
  const S = states.length;
  const tD = new Int16Array(S).fill(-1);
  const tH = new Int16Array(S).fill(-1);
  const accept = new Uint8Array(S);
  for (let i = 0; i < S; i++) {
    const s = states[i], b = (s / 128) | 0, r = s % 128;
    if (r === 0) tD[i] = i;
    else if (b < k && r === blocks[b]) tD[i] = index.get((b + 1) * 128);
    if (b < k && r < blocks[b]) tH[i] = index.get(s + 1);
  }
  accept[index.get(k * 128)] = 1;
  if (k > 0) accept[index.get((k - 1) * 128 + blocks[k - 1])] = 1;
  return { blocks, S, tD, tH, accept, start: index.get(0), id: lineSeq++ };
}

// Scratch buffers (max line length 256, max states 512).
const MAXN = 256, MAXS = 512;
const fwdMark = new Uint8Array(MAXS);
const bwdMark = new Uint8Array(MAXS);
const fwdLists = Array.from({ length: MAXN + 1 }, () => new Int16Array(MAXS));
const fwdLen = new Int16Array(MAXN + 1);
const bwdLists = Array.from({ length: MAXN + 1 }, () => new Int16Array(MAXS));
const bwdLen = new Int16Array(MAXN + 1);

// Solve one line: write forced values into out (same length as cells).
// Returns false on contradiction.
function lineForced(cells, L, out) {
  workUsed++;
  const n = cells.length;
  const key = L.id * 4294967296 + hashCells(cells);
  const hit = lineCache.get(key);
  if (hit !== undefined) {
    if (hit === null) return false;
    let same = hit.cells.length === n;
    if (same) for (let i = 0; i < n; i++) if (hit.cells[i] !== cells[i]) { same = false; break; }
    if (same) { out.set(hit.out.subarray(0, n)); return true; }
  }
  const res = lineForcedDP(cells, L, out);
  if (lineCache.size > 400000) lineCache.clear();
  lineCache.set(key, res ? { cells: Int8Array.from(cells.subarray(0, n)), out: Int8Array.from(out.subarray(0, n)) } : null);
  return res;
}

function lineForcedDP(cells, L, out) {
  const n = cells.length;
  const { tD, tH, accept } = L;
  // forward
  fwdLists[0][0] = L.start; fwdLen[0] = 1;
  for (let p = 0; p < n; p++) {
    const v = cells[p];
    const cur = fwdLists[p], cl = fwdLen[p];
    const nxt = fwdLists[p + 1];
    let nl = 0;
    for (let i = 0; i < cl; i++) {
      const s = cur[i];
      if (v !== 1) { const t = tD[s]; if (t >= 0 && !fwdMark[t]) { fwdMark[t] = 1; nxt[nl++] = t; } }
      if (v !== 0) { const t = tH[s]; if (t >= 0 && !fwdMark[t]) { fwdMark[t] = 1; nxt[nl++] = t; } }
    }
    for (let i = 0; i < nl; i++) fwdMark[nxt[i]] = 0;
    if (!nl) return false;
    fwdLen[p + 1] = nl;
  }
  // backward: states at p that can complete (subset of fwd[p])
  {
    const last = fwdLists[n], ll = fwdLen[n];
    const bl = bwdLists[n]; let bln = 0;
    for (let i = 0; i < ll; i++) if (accept[last[i]]) bl[bln++] = last[i];
    if (!bln) return false;
    bwdLen[n] = bln;
  }
  for (let p = n - 1; p >= 0; p--) {
    const v = cells[p];
    const bk = bwdLists[p + 1], bkl = bwdLen[p + 1];
    for (let i = 0; i < bkl; i++) bwdMark[bk[i]] = 1;
    const cur = fwdLists[p], cl = fwdLen[p];
    const bl = bwdLists[p]; let bln = 0;
    for (let i = 0; i < cl; i++) {
      const s = cur[i];
      let ok = 0;
      if (v !== 1) { const t = tD[s]; if (t >= 0 && bwdMark[t]) ok = 1; }
      if (!ok && v !== 0) { const t = tH[s]; if (t >= 0 && bwdMark[t]) ok = 1; }
      if (ok) bl[bln++] = s;
    }
    for (let i = 0; i < bkl; i++) bwdMark[bk[i]] = 0;
    if (!bln) return false;
    bwdLen[p] = bln;
  }
  for (let p = 0; p < n; p++) {
    const v = cells[p];
    if (v !== -1) { out[p] = v; continue; }
    const bk = bwdLists[p + 1], bkl = bwdLen[p + 1];
    for (let i = 0; i < bkl; i++) bwdMark[bk[i]] = 1;
    let canH = 0, canD = 0;
    const bl = bwdLists[p], bln = bwdLen[p];
    for (let i = 0; i < bln; i++) {
      const s = bl[i];
      if (!canD) { const t = tD[s]; if (t >= 0 && bwdMark[t]) canD = 1; }
      if (!canH) { const t = tH[s]; if (t >= 0 && bwdMark[t]) canH = 1; }
      if (canH && canD) break;
    }
    for (let i = 0; i < bkl; i++) bwdMark[bk[i]] = 0;
    out[p] = canH && canD ? -1 : canH ? 1 : 0;
  }
  return true;
}

// Count placements of a line (capped), for ordering heuristics.
const cntA = new Float64Array(MAXS), cntB = new Float64Array(MAXS);
function lineCount(cells, L, cap = 1e7) {
  const key = L.id * 4294967296 + hashCells(cells);
  const hit = countCache.get(key);
  if (hit !== undefined) {
    let same = hit.cells.length === cells.length;
    if (same) for (let i = 0; i < cells.length; i++) if (hit.cells[i] !== cells[i]) { same = false; break; }
    if (same) return hit.v;
  }
  const v = lineCountDP(cells, L, cap);
  if (countCache.size > 400000) countCache.clear();
  countCache.set(key, { cells: Int8Array.from(cells), v });
  return v;
}

function lineCountDP(cells, L, cap = 1e7) {
  const n = cells.length;
  const { tD, tH, accept } = L;
  let curL = [L.start];
  cntA[L.start] = 1;
  for (let p = 0; p < n; p++) {
    const v = cells[p];
    const nxtL = [];
    for (const s of curL) {
      const c = cntA[s];
      if (v !== 1) { const t = tD[s]; if (t >= 0) { if (!cntB[t]) nxtL.push(t); cntB[t] = Math.min(cap, cntB[t] + c); } }
      if (v !== 0) { const t = tH[s]; if (t >= 0) { if (!cntB[t]) nxtL.push(t); cntB[t] = Math.min(cap, cntB[t] + c); } }
    }
    for (const s of curL) cntA[s] = 0;
    for (const t of nxtL) { cntA[t] = cntB[t]; cntB[t] = 0; }
    curL = nxtL;
    if (!curL.length) return 0;
  }
  let total = 0;
  for (const s of curL) if (accept[s]) total += cntA[s];
  for (const s of curL) cntA[s] = 0;
  return Math.min(cap, total);
}

// ---------- puzzle ----------
class Puzzle {
  constructor(w, h, rowClues, colClues) {
    this.w = w; this.h = h;
    this.rows = rowClues; this.cols = colClues;
    this.rL = rowClues.map(makeLine);
    this.cL = colClues.map(makeLine);
    this.g = new Int8Array(w * h).fill(-1);
    this._rc = new Int8Array(w);
    this._cc = new Int8Array(h);
    this._out = new Int8Array(Math.max(w, h));
  }
  clone() {
    const p = Object.create(Puzzle.prototype);
    p.w = this.w; p.h = this.h;
    p.rows = this.rows; p.cols = this.cols;
    p.rL = this.rL; p.cL = this.cL;
    p.g = Int8Array.from(this.g);
    p._rc = new Int8Array(this.w);
    p._cc = new Int8Array(this.h);
    p._out = new Int8Array(Math.max(this.w, this.h));
    return p;
  }
  rowCells(r) {
    const a = this._rc;
    for (let c = 0; c < this.w; c++) a[c] = this.g[r * this.w + c];
    return a;
  }
  colCells(c) {
    const a = this._cc;
    for (let r = 0; r < this.h; r++) a[r] = this.g[r * this.w + c];
    return a;
  }
  propagate(seedCells = null) {
    const inR = new Uint8Array(this.h), inC = new Uint8Array(this.w);
    const rQ = [], cQ = [];
    const pushR = (r) => { if (!inR[r]) { inR[r] = 1; rQ.push(r); } };
    const pushC = (c) => { if (!inC[c]) { inC[c] = 1; cQ.push(c); } };
    if (seedCells) {
      for (const i of seedCells) { pushR((i / this.w) | 0); pushC(i % this.w); }
    } else {
      for (let r = 0; r < this.h; r++) pushR(r);
      for (let c = 0; c < this.w; c++) pushC(c);
    }
    let ri = 0, ci = 0;
    while (ri < rQ.length || ci < cQ.length) {
      if (workUsed > workCap) return true;
      while (ri < rQ.length) {
        const r = rQ[ri++]; inR[r] = 0;
        if (!lineForced(this.rowCells(r), this.rL[r], this._out)) return false;
        for (let c = 0; c < this.w; c++) {
          const i = r * this.w + c;
          if (this.g[i] === -1 && this._out[c] !== -1) { this.g[i] = this._out[c]; pushC(c); }
        }
      }
      while (ci < cQ.length) {
        const c = cQ[ci++]; inC[c] = 0;
        if (!lineForced(this.colCells(c), this.cL[c], this._out)) return false;
        for (let r = 0; r < this.h; r++) {
          const i = r * this.w + c;
          if (this.g[i] === -1 && this._out[r] !== -1) { this.g[i] = this._out[r]; pushR(r); }
        }
      }
    }
    return true;
  }
  unknownCount() {
    let u = 0;
    for (const v of this.g) if (v === -1) u++;
    return u;
  }
  solved() { return this.unknownCount() === 0; }
  verify() {
    const runs = (line) => {
      const out = []; let run = 0;
      for (const v of line) { if (v === 1) run++; else if (run) { out.push(run); run = 0; } }
      if (run) out.push(run);
      return out;
    };
    const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
    for (let r = 0; r < this.h; r++) if (!eq(runs(this.rowCells(r)), this.rows[r])) return false;
    for (let c = 0; c < this.w; c++) if (!eq(runs(this.colCells(c)), this.cols[c])) return false;
    return true;
  }
}

function probe(p, idx) {
  const results = [];
  for (const v of [1, 0]) {
    const q = p.clone();
    q.g[idx] = v;
    results.push(q.propagate([idx]) ? q : null);
  }
  return results;
}

// Full probing round: probe unknowns in order of line tightness; apply the
// first forced cell found (adopt survivor). Returns {state, kids} where
// kids = best-gain branch pair when nothing forced; state null = dead node.
function probeRound(p, maxProbe = 300) {
  const rowCnt = new Float64Array(p.h), colCnt = new Float64Array(p.w);
  for (let r = 0; r < p.h; r++) rowCnt[r] = lineCount(p.rowCells(r), p.rL[r]);
  for (let c = 0; c < p.w; c++) colCnt[c] = lineCount(p.colCells(c), p.cL[c]);
  const cells = [];
  for (let i = 0; i < p.g.length; i++) {
    if (p.g[i] !== -1) continue;
    const r = (i / p.w) | 0, c = i % p.w;
    cells.push([Math.min(rowCnt[r], colCnt[c]), i]);
  }
  cells.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const baseUnknown = p.unknownCount();
  let kids = null, bestGain = -1;
  let probed = 0;
  for (const [, idx] of cells) {
    if (workUsed > workCap || probed >= maxProbe) break;
    if (p.g[idx] !== -1) continue;
    probed++;
    const [a, b] = probe(p, idx);
    if (!a && !b) return { state: null, kids: null };
    if (!a || !b) return { state: a || b, kids: null, forced: true };
    // Common implications: cells forced to the same value in both children
    // hold in the parent too.
    let common = null;
    for (let i = 0; i < p.g.length; i++) {
      if (p.g[i] === -1 && a.g[i] !== -1 && a.g[i] === b.g[i]) (common ??= []).push(i);
    }
    if (common) {
      const q = p.clone();
      for (const i of common) q.g[i] = a.g[i];
      if (!q.propagate(common)) return { state: null, kids: null };
      return { state: q, kids: null, forced: true };
    }
    const gain = (baseUnknown - a.unknownCount()) + (baseUnknown - b.unknownCount());
    if (gain > bestGain) { bestGain = gain; kids = [a, b]; }
  }
  return { state: p, kids, rowCnt, colCnt };
}

// Per-cell placement counts (hash placements, dot placements), cached.
const cellCountCache = new Map();
function lineCellCounts(cells, L) {
  const key = L.id * 4294967296 + hashCells(cells);
  const hit = cellCountCache.get(key);
  if (hit) {
    let same = hit.cells.length === cells.length;
    if (same) for (let i = 0; i < cells.length; i++) if (hit.cells[i] !== cells[i]) { same = false; break; }
    if (same) return hit.v;
  }
  const v = lineCellCountsDP(cells, L);
  if (cellCountCache.size > 200000) cellCountCache.clear();
  cellCountCache.set(key, { cells: Int8Array.from(cells), v });
  return v;
}
function lineCellCountsDP(cells, L, cap = 1e12) {
  const n = cells.length;
  const { tD, tH, accept } = L;
  const fwd = [];
  let cur = new Map([[L.start, 1]]);
  fwd.push(cur);
  for (let p = 0; p < n; p++) {
    const v = cells[p];
    const nxt = new Map();
    const add = (s, c) => nxt.set(s, Math.min(cap, (nxt.get(s) || 0) + c));
    for (const [s, cnt] of cur) {
      if (v !== 1) { const t = tD[s]; if (t >= 0) add(t, cnt); }
      if (v !== 0) { const t = tH[s]; if (t >= 0) add(t, cnt); }
    }
    fwd.push(nxt);
    cur = nxt;
  }
  const bwd = new Array(n + 1);
  let back = new Map();
  for (const s of cur.keys()) if (accept[s]) back.set(s, 1);
  bwd[n] = back;
  for (let p = n - 1; p >= 0; p--) {
    const v = cells[p];
    const prev = new Map();
    for (const s of fwd[p].keys()) {
      let tot = 0;
      if (v !== 1) { const t = tD[s]; if (t >= 0) tot += back.get(t) || 0; }
      if (v !== 0) { const t = tH[s]; if (t >= 0) tot += back.get(t) || 0; }
      if (tot) prev.set(s, Math.min(cap, tot));
    }
    bwd[p] = prev;
    back = prev;
  }
  const hc = new Float64Array(n), dc = new Float64Array(n);
  for (let p = 0; p < n; p++) {
    if (cells[p] !== -1) continue;
    for (const [s, fc] of fwd[p]) {
      const td = tD[s]; if (td >= 0) dc[p] += fc * (bwd[p + 1].get(td) || 0);
      const th = tH[s]; if (th >= 0) hc[p] += fc * (bwd[p + 1].get(th) || 0);
    }
  }
  return [hc, dc];
}

// Placements of one line in guided order: at each cell try the value the
// perpendicular lines favour first (greedy DFS order), capped.
function guidedPlacements(cells, L, scoreH, scoreD, cap = 10) {
  const n = cells.length;
  const out = [];
  const cur = new Int8Array(n);
  const rec = (pos, s) => {
    if (out.length >= cap) return;
    if (pos === n) { if (L.accept[s]) out.push(Int8Array.from(cur)); return; }
    const v = cells[pos];
    const order = scoreH[pos] >= scoreD[pos] ? [1, 0] : [0, 1];
    for (const val of order) {
      if (val === 1 && v !== 0) { const t = L.tH[s]; if (t >= 0) { cur[pos] = 1; rec(pos + 1, t); } }
      if (val === 0 && v !== 1) { const t = L.tD[s]; if (t >= 0) { cur[pos] = 0; rec(pos + 1, t); } }
      if (out.length >= cap) return;
    }
  };
  rec(0, L.start);
  return out;
}

function solve(p) {
  if (!p.propagate()) return p;
  const stack = [p];
  let best = p;
  while (stack.length) {
    if (workUsed > workCap) break;
    let cur = stack.pop();
    let dead = false;
    let rounds = 0;
    while (workUsed <= workCap) {
      if (cur.unknownCount() < best.unknownCount()) best = cur;
      if (cur.solved()) break;
      const r = probeRound(cur, rounds < 3 ? 100000 : 300);
      if (!r.state) { dead = true; break; }
      if (r.forced) { cur = r.state; rounds++; continue; }
      if (r.kids) {
        const [a, b] = r.kids;
        if (a.unknownCount() <= b.unknownCount()) { stack.push(b); stack.push(a); }
        else { stack.push(a); stack.push(b); }
      } else {
        const idx = cur.g.indexOf(-1);
        if (idx < 0) break;
        for (const v of [0, 1]) { const q = cur.clone(); q.g[idx] = v; if (q.propagate([idx])) stack.push(q); }
      }
      break;
    }
    if (dead) continue;
    if (cur.solved() && cur.verify()) return cur;
    if (cur.unknownCount() < best.unknownCount()) best = cur;
  }
  return best;
}

function complete(p) {
  const g = Int8Array.from(p.g);
  const q = p.clone(); q.g.set(g);
  for (let r = 0; r < p.h; r++) {
    const cells = q.rowCells(r).slice();
    const out = new Int8Array(p.w);
    const ok = lineForced(cells, p.rL[r], out);
    for (let c = 0; c < p.w; c++) {
      const i = r * p.w + c;
      if (g[i] === -1) g[i] = ok && out[c] === 1 ? 1 : 0;
    }
  }
  return g;
}

function parsePuzzle(text) {
  const lines = text.split(/\r?\n/);
  const [w, h] = lines[0].trim().split(/\s+/).map(Number);
  const clue = (s) => {
    const t = (s ?? "").trim();
    if (!t || t === "0") return [];
    return t.split(/\s+/).map(Number).filter((x) => x > 0);
  };
  const rows = [], cols = [];
  for (let r = 0; r < h; r++) rows.push(clue(lines[1 + r]));
  for (let c = 0; c < w; c++) cols.push(clue(lines[1 + h + c]));
  return new Puzzle(w, h, rows, cols);
}

function render(p, g) {
  let s = "";
  for (let r = 0; r < p.h; r++) {
    for (let c = 0; c < p.w; c++) s += g[r * p.w + c] === 1 ? "#" : ".";
    s += "\n";
  }
  return s;
}

function main() {
  const ids = readdirSync(INPUT).filter((d) => existsSync(join(INPUT, d, "puzzle.txt"))).sort();
  const puzzles = ids.map((id) => ({ id, p: parsePuzzle(readFileSync(join(INPUT, id, "puzzle.txt"), "utf8")) }));
  for (const { id, p } of puzzles) {
    // Work-unit budget per puzzle (deterministic; never clock-based).
    // Medium puzzles get generous budgets; very large ones are capped so
    // the whole set stays well inside the time limit.
    const area = p.w * p.h;
    workCap = workUsed + (area <= 2000 ? area * 230 : 110000);
    const solved = solve(p);
    const g = solved.solved() && solved.verify() ? solved.g : complete(solved);
    mkdirSync(join(OUTPUT, id), { recursive: true });
    writeFileSync(join(OUTPUT, id, "solution.txt"), render(p, g));
  }
}

main();
