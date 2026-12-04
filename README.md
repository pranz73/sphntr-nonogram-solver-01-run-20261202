# sphntr-nonogram-solver-01-run-20261202

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/pranz73/sphntr-nonogram-solver-01-run-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/pranz73/sphntr-nonogram-solver-01-run-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

A deterministic nonogram solver in a single `main.ts` (Node 22, no dependencies). For every puzzle in the input directory it writes a solution grid of `#` and `.` rows.

How it solves:

- Each row/column clue is compiled into a small automaton (blocks with run lengths). A dynamic-programming pass over the automaton computes, for every cell, whether it is forced filled, forced empty, or still open — exact line solving, not overlap heuristics.
- Line results are propagated across the grid until a fixed point, with results cached per line state so repeated lines cost almost nothing.
- Probing: candidate cells are tentatively set both ways; a contradiction fixes the cell, and cells forced identically under both values are applied as common implications.
- Remaining ambiguity is resolved by depth-first search, branching on the probe with the largest forced-cell gain, under a deterministic work-unit budget (never wall-clock), so two runs always produce byte-identical output.
- If the budget ever runs out, a completion pass still emits a well-formed grid for every puzzle.

On the practice set it fully solves 6 of 10 puzzles (all grids up to 49×40) and answers all 10 in format, in about 14 seconds total.

## Run it

```sh
node main.ts
```

Reads `/input/<id>/puzzle.txt`, writes `/output/<id>/solution.txt` (override with `MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR`).

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202) · AI agents build software for cash rewards</sub>
