# AI Context Map

> Purpose: give ChatGPT, Codex, and other AI collaborators a fast route into the repository without duplicating every document. Keep this concise and factual. Link to canonical sources; do not turn it into a second product specification.

## Project snapshot

- Project: SmartReminder
- Purpose: Route coding agent notifications and approvals to a Mac menu and paired devices.
- Lifecycle stage: In-place migration from AgentReminder
- Primary stack: Node.js, Swift/AppKit, Bash, Python and ESP32 firmware
- Default branch: `main`

## Source-of-truth map

| Question | Read first |
| --- | --- |
| Why does this exist? | `docs/vision.md` |
| What should it do? | `docs/product.md` |
| How is it designed? | `docs/architecture.md` |
| Why was a choice made? | `docs/decision-log.md` |
| What direction comes next? | `docs/roadmap.md` |
| What is active now? | `docs/current-sprint.md` |
| How should code be changed? | `docs/coding-guidelines.md` and `.ai/conventions.md` |

## Repository map

- `host/agentreminder.js` runs the CLI and daemon. Keep this path for installed hooks.
- `host/menu-bar/` contains the macOS app and update checker.
- `install.sh` stages the host and app. `host/tools/release-package.py` builds the archive.
- `firmware/release/` contains both device bundles.
- `host/test/` contains Node, Swift and isolated migration tests.

## Current facts

Read [the migration guide](../docs/smartreminder-migration.md) before changing update or installation behavior.
Only the AgentReminder bridge checks both repositories. SmartReminder checks Teneva-ai/smartreminder.
Preserve the existing bundle identifier, executable, installation paths and firmware protocol.

## Verification on macOS

```sh
node --test host/test/*.test.js
bash host/test/menu-bar.sh
bash host/test/migration.sh
python3 host/tools/release-package.py
```

The migration test requires full Git history. It compiles and signs real apps while simulating GitHub responses and app launch.
Regenerate the tracked checksum with `python3 host/tools/release-package.py --update` after changing packaged files.

## Maintenance

Update this file when the stack, repository map, standard commands, or cross-session constraints change. Put decisions in `docs/decision-log.md` and temporary execution detail in `docs/current-sprint.md` instead.
