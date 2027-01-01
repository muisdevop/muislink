# Offline comparative scoring

Use [protocol 1.0](../COMPETITIVE_SCORECARD.md) and the [lab instructions](README.md). From the project root in cmd.exe with Node 22, run

```cmd
node tests/score.test.cjs
node benchmarks/score.cjs raw.json > result.json
node tests/scorecard.cjs result.json
```

The first command exercises synthetic data only. The second reads one UTF-8 JSON file and writes a derived summary to stdout. Exit codes are 0 for PASS, 1 for FAIL or INCONCLUSIVE and 2 for invocation, read or parse errors. The third independently reapplies the frozen validator. Keep the input, registration, source logs, scorer revision and output together. Never overwrite raw.json with output.

## Input contract

See `tests/score.test.cjs` for a complete synthetic builder. To print the exact case-sensitive scenario keys, minimums and ordered check names, run

```cmd
node -e "const s=require('./benchmarks/score.cjs'); console.table(s.scenarios); console.log(s.capabilities,s.security)"
```

Supply `protocol` equal to `"1.0"`, `synthetic` (boolean), `seed` (unsigned 32-bit integer), `registration` (reference to the preregistration archive), `days` (three different YYYY-MM-DD dates in collection order) and `products` keyed by MUISLink, AnyDesk, RustDesk and UltraViewer. Use `synthetic: true` for examples and simulations. Only independently audited physical runs qualify for false. A true marker on a product, check or row also blocks a measured pass.

Each product needs nonempty `version`, `plan`, `evidence` (archive reference), primary `route` (direct or relay), `checks` and `samples`. Archive configuration, restrictions, cost, hardware, build hashes, operator, order, network verification, deviations, timestamps and failure reasons externally. Keep optional forced relay data separate. Do not combine plans or mix routes in a scenario.

Each named check needs `date` (YYYY-MM-DD), matching `version` and `plan`, `steps`, `evidence`, boolean `pass` and `source` equal to `observed`. Only a negative capability can use `official` with explicit documented absence. Unknown outcomes stay missing. A false viewer capability prevents a complete comparison. For verified unavailable self-hosting omit setup rows for zero credit. Never infer absence from missing logs. Clipboard means explicit text sharing. Automatic transfers and background execution receive no extra points.

Each samples key maps to an array. Every row needs a unique nonempty string `id` within the product and a `day` from the shared dates. Use stable participant IDs and distinct session IDs. Include all failures. Distribute each condition across all three days. The following fields depend on scenario kind.

| Kind | Additional fields and count |
|---|---|
| latency | Exactly 100 rows per day. Nonnegative integer camera frame indices `start` and `end`, camera `hz` at least 240. Use null end for missing. Delays over 2000 ms also count as missing. |
| fps | One 60-second block per day. `frames` counts distinct viewer numbers from 0 to 3600 received in total. |
| reliability | At least 30 sessions. Boolean `pass` means uninterrupted usable control and display for 30 minutes. |
| recovery | At least 30 sessions per viewer, equally split by `network` lan and impaired. `seconds` until both current frame and control after restoration, null for failure. |
| stop | At least 30 sessions per viewer. Boolean `pass` requires capture ended and all ten subsequent inputs ineffective. |
| attempt | At least 20 per mobile condition. Boolean `pass` uses the protocol criteria, including rejection for view-only. |
| participant | Equal counts across viewers, at least ten each. `session` and `stop` in seconds, null for failure, plus boolean `assisted` for session setup. |
| setup | At least ten operators. `method` UI or CLI and `seconds` until working session, null for failure. Preserve steps separately. |
| disk | One clean installation per day. Incremental `mib`, `inclusive` including shared runtimes, and installer `download`, all in MiB. |

## Computation and limits

`details` gives scenario counts, daily coverage and unweighted results. Camera p50 and p95 use nearest rank among responses. More than 3 missing of 300 in any scenario invalidates scoring. `maxFrameMs` reports the largest one-frame interval. Record other camera uncertainty externally. Browser dispatch timing and host updates cannot substitute for viewer evidence. Rates include failed attempts. Equal condition means feed `components`, then `weighted` uses the unchanged validator weights. Only `display` rounds to two decimals.

With valid records, Mulberry32 draws three shared day indices with replacement for each of 10,000 replicates. Within each selected day, independently resample reliability, recovery, stop, participant and setup rows with replacement at their original day sizes per product and scenario. Keep session and stop usability together per participant. Other observations follow their day as a block. Apply coverage and missingness checks to original records. Keep documented binary outcomes fixed. Recompute each total and subtract competitor totals within replicate before nearest-rank 2.5% and 97.5% quantiles. Preserve input order for replay. Three clusters give limited precision.

`margins.frozen10` uses the existing gate including security failure precedence. `aspirational100` additionally requires all three paired lower bounds to reach 100 on the same 100-point scale. This is the maximum possible difference. Synthetic outputs are diagnostics only. The tool cannot authenticate provenance, check archive contents, detect relabeled simulations, verify independence or establish compliance with physical procedures. Review those before interpreting any result.
