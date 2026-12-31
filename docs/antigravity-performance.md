# Antigravity progress pilot

[简体中文](antigravity-performance.zh.md) · 2026-12-28 · macOS, local development build

This report records the initial Antigravity pilot. See the later [all-agent comparison](event-architecture.md#checks) and the separate [fast notice results](event-architecture.md#fast-notices) for Codex, Claude Code, dsh and WorkBuddy.

**A pair of ordinary tool hooks took 15.89 ms at P95, down 83.8% from 98.19 ms.** The standard path retains the installed commands and reached 85.79 ms. The optional Swift path met both targets for serial, warm `read_file` calls, P95 at most 25 ms and a reduction of at least 70%. The [setup and rollback steps](menu-and-updates.md#antigravity) affect only Antigravity.

These are elapsed times from starting an installed shell command to its exit. They include the local service response. The inputs were generated for the test. Full Antigravity tasks, model latency and delivery to a physical board remain unmeasured.

## Same-machine results

Apple M3 Max, macOS 27.3.1 arm64, Node 20.19.6. The baseline is the original implementation at `b3ca60a`. Release `v0.6.18` predates the Antigravity endpoint. Both hosts have the same service version, so the tests also exercise them independently. The final fast measurements use the host extracted from the candidate archive built at `ee40492`.

Each path ran 20 warm-up pairs followed by 500 measured pairs. Times below are P50 / P95 / P99 in milliseconds. Each pair is the sum of its own two measured launches.

| Path | PreToolUse | PostToolUse | Pair |
| --- | ---: | ---: | ---: |
| Baseline | 46.79 / 49.35 / 51.52 | 46.83 / 49.38 / 51.56 | 93.71 / 98.19 / 101.79 |
| Standard | 42.12 / 42.94 / 44.01 | 42.08 / 43.11 / 44.04 | 84.22 / 85.79 / 87.60 |
| Fast pilot | 7.39 / 8.04 / 11.30 | 7.36 / 7.87 / 11.88 | 14.76 / 15.89 / 23.74 |

| Path | First 100 pairs (s) | Child CPU (s) | Daemon CPU (s) | Hook peak (MiB) | Daemon RSS (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Baseline | 9.43 | 43.555 | 0.480 | 36.6 | 42.4 |
| Standard | 8.44 | 37.845 | 0.330 | 33.7 | 41.2 |
| Fast pilot | 1.48 | 4.583 | 0.196 | 4.0 | 49.5 |

The standard path removed 1,000 status requests but kept 1,000 Node launches and 1,000 HTTP posts. The pilot used 1,000 short native launches, with 1,000 acknowledged socket frames, no Node fallbacks, no status requests, and no cards or pending reviews. Child CPU time fell by 89.5%. The launcher still starts once per hook.

The test daemon counts actual HTTP requests and socket acknowledgements. Each Node hook in these workloads posts one HTTP event, so that count estimates Node launches. Separate tests make Node startup fail to verify that eligible native calls succeed on their own.

The first 100 pairs are a sum of serial launch times. CPU includes user and system time. Hook peak is the larger of two additional `/usr/bin/time -l` samples outside the timed run. Daemon RSS is a single end-of-run reading and was higher for the pilot. The service keeps bounded invocation history for native calls. One RSS reading cannot establish long-term memory behavior.

## Other workloads

Pair P95 in milliseconds. The command workload skips interactive review and exercises the original pre-hook on every invocation.

| Workload | Baseline | Standard | Fast pilot |
| --- | ---: | ---: | ---: |
| 8 workers, 128 pairs | 110.06 | 104.76 | 27.31 |
| Model, 100 pairs | 91.64 | 88.54 | 15.90 |
| 256 KiB, 30 pairs | 92.66 | 86.90 | 19.22 |
| run_command, 500 pairs | 90.45 | 85.18 | 54.15 |
| 600 KiB, 50 pairs | 97.66 | 92.72 | 97.86 |

- At eight workers the short run exceeded the 25 ms serial target. A second run sent 5,000 pairs in 15.50 s. Pair P50 / P95 / P99 were 24.37 / 29.27 / 32.24 ms. All 10,000 frames were acknowledged, with no HTTP fallback or unexpected cards.
- The fast path reduced ordinary progress overhead on Node 22.17.0 as well, from 83.03 to 15.94 ms at P95 for 500 serial pairs.
- Every command start went through the original handler. Only the 500 successful ends used the socket. A preliminary 50-pair sample put standard P95 above baseline, 92.55 vs 90.39 ms. That ordering did not recur in the larger 500-pair sample shown above.
- Inputs over 512 KiB take the original route. All 100 events in the 600 KiB test used Node, preserving the input and exit status. An earlier launcher recorded 258.28 ms at P95 for this workload. A child termination callback removed the long wait. Final P95 was 0.20 ms above the original.

## Startup and approval

| Path | Cold start (ms) | Pending approval, P50 / P95 / P99 (ms) |
| --- | ---: | ---: |
| Baseline | 3551.87 | 46.55 / 47.19 / 50.64 |
| Standard | 3549.04 | 43.09 / 46.74 / 46.93 |
| Fast pilot | 3562.45 | 46.61 / 49.88 / 50.64 |

Cold timing is one first tool start with no service running and no paired device. It includes the existing reconnection grace period. The pilot keeps the original startup and firmware update lock. For approval timing, each configuration had 20 warm-ups and 100 measured starts. A temporary authenticated menu polled the inbox every 2 ms, checked the command, issued a test denial and verified withdrawal and native output. Latency ends at the first visible pending entry. The measurement excludes display rendering, user response time, the test denial and any execution of the command.

The pilot added 2.69 ms at approval P95 on the final run. It keeps the original handler and incurs an extra dispatch step on command starts. This cost matters in review-heavy workflows.

## Retained memory

The 5,000-pair concurrent run ended at 77.2 MiB RSS in the daemon. A [separate in-process probe](../host/tools/benchmark-antigravity-memory.js) uses real timer creation and cancellation, synthetic IDs and forced garbage collection between samples. Live JS heap was 2.84 MiB initially, 3.99 at 5,000 pairs, 4.02 at 20,000, 3.91 at 50,000 and 3.95 at 100,000. Clearing the source brought it to 2.89 MiB. Process RSS still measured 71.02 MiB after clearing. These samples show bounded retained state for this workload. They do not establish a maximum for the whole service or long-term use.

## Compatibility and rollout

- The [differential test](../host/test/antigravity-upgrade.js) found no differences across 3,688 combinations of events, languages, notification toggles and stop reasons. It also exercised old commands with the new service and new commands with both previous services, including the legacy immediate-card fallback.
- Original release tests produced identical results on the baseline and the pilot. Of 194 tests, 191 passed unchanged. Two expected the earlier AgentReminder wording and one asserted an agent list without Antigravity. Rerunning those three in separate copies with only those expectations updated passed on both hosts. The original release tests were left intact.
- [Mixed-path tests](../host/test/antigravity-progress.test.js) cover delayed reminders, cancellation, errors, questions, signed decisions, explicit decline, missing confirmation, disable and re-enable, crash recovery, damaged launchers, byte-preserving fallback, upgrade and rollback. Both device profiles were exercised through simulated links with and without interaction support. The [Hub tests](../host/test/smartreminder.test.js) check a single shared UUID and read propagation.
- The opt-in path stays local to macOS. Linux and older services keep HTTP. No user settings, installed agent commands, live service or board firmware were changed by these trials. The hardware builds and simulated links leave real screens, sound, sleep/wake, Linux on a Linux host, client scheduling and physical upgrades for separate acceptance. Complete the [release checklist](release-checklist.md) before merging or releasing.

The final code passed 239 host tests and 3 historical compatibility tests under Node 20. Node 22 checks on the final candidate covered source, archive and simulated download installations, localized app and CLI help and 15 launcher and compatibility tests. The full macOS check and 125 Node 24 cases passed before the large-input wait fix. The affected paths were retested after that fix. Upgrade tests used historical installers, isolated homes and simulated application launch.

## Reproducing the measurements

See the [numeric results](benchmarks/antigravity-2026-12-28.jsonl), [event design](event-architecture.md) and [benchmark driver](../host/tools/benchmark-antigravity.py). From a full checkout on macOS with Node, Python 3 and Xcode Command Line Tools, run the following commands. They generate temporary settings, disable device transports and use real commands from the installer with a local daemon on a random loopback port.

```sh
work=$(mktemp -d)
git archive -o "$work/baseline.tar" b3ca60a host
tar -xf "$work/baseline.tar" -C "$work"
bench=host/tools/benchmark-antigravity.py
python3 "$bench" --root "$work"
python3 "$bench"
python3 "$bench" --fast
python3 "$bench" --fast --pairs 5000 --concurrency 8
python3 "$bench" --fast --lifecycle --pairs 100
node --expose-gc host/tools/benchmark-antigravity-memory.js
```

Use `--tool model`, `--tool run_command` or `--bytes 614400` for the other cases. To test a specific extracted package, point `--root` at the directory containing `host/`. For comparability, run one measurement at a time. The harness treats missing acknowledgement, unexpected output, duplicate submissions or spurious cards as failures. It records aggregate counters only.

Each numeric record names the stage. Latencies use milliseconds, child CPU uses seconds, daemon CPU uses microseconds and RSS uses bytes. For concurrent runs use wall time, since `first_100_ms` sums individual samples and can overlap. The file includes earlier development samples so the 600 KiB regression and its fix can be compared.
