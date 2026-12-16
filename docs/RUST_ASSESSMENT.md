# Rust Assessment — GameBoostForge

Owner: A.R.J. Rule: Rust first where it clearly improves speed, security, memory, or
reliability, with measured benefit and safe fallback.

## Hot path assessed

Process-table parsing: turning `/proc/<pid>/stat`-format lines (read for every process on
every refresh) into row, CPU-jiffy, RSS, and heavy counts via `core.aggregateProcStats`.
The other candidate paths are not hot: cpuinfo/meminfo/loadavg parsing is a handful of
lines, readiness scoring is a few arithmetic operations, library scanning is filesystem
traversal (I/O-bound, already capped and iterative), and boost-plan construction runs once
per user action. The dominant snapshot cost is reading two small files per process from
`/proc`, which a native helper would not remove.

## Measurement

`cargo build --release --manifest-path rust/Cargo.toml`, then `node tools/bench.mjs`.
Identical input for both implementations, identical output required (the benchmark fails
on any mismatch). Rust timing includes process spawn and stdin transfer, because that is
how a helper would actually be used. The build machine was under shared load from parallel
work, so absolute times are pessimistic; the comparison is what matters.

| Workload | JavaScript | Rust helper (incl. spawn) | Speedup |
|---|---|---|---|
| Real `/proc` process table on the build machine (51 processes) | 3.998 ms | 30.465 ms | 0.13x |
| Synthetic busy desktop, 500 processes | 12.991 ms | 33.540 ms | 0.39x |
| Synthetic large table, 50,000 processes | 781.025 ms | 319.557 ms | 2.44x |

## Decision

Defer Rust; do not ship a helper. At realistic desktop process counts (tens to a few
hundred), process spawn alone costs more than the entire JavaScript parse, so a Rust
helper would make every refresh slower. Even the 500-process JavaScript parse (~13 ms
under load) is under 0.5% of the 3-second refresh interval. Rust only wins on a synthetic
50,000-process table that no desktop produces and that the engine's 4,096-PID safety cap
truncates anyway. The JavaScript parser in `core.js` is therefore the shipped path, with
PID caps, output caps, and timeouts as its safety bounds.

The benchmark source is kept in `rust/` so the decision can be re-measured if process
counts or the refresh model change. Revisit if a future feature needs sustained
high-volume parsing where a long-lived Rust process could amortise spawn cost.
