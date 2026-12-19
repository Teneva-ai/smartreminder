# Before merging or releasing SmartReminder

[简体中文](release-checklist.zh.md) · [Build, migration and publishing](smartreminder-migration.md)

Record the source and target versions, actual hardware, results and issues in the PR. Keep it open until all checks pass. Repeat relevant checks whenever the candidate changes.

## Review the shipped behavior

- [ ] Compare the previous release with the actual candidate, including defaults, renamed actions, recovery and preview features. Check both models even when only one changed.
- [ ] Align the [English](../README.md) and [Chinese](../README.zh.md) READMEs, both board manuals, [English](../host/help.en.md) and [Chinese](../host/help.zh.md) offline guides, release notes and upgrade prompts. Check protocol and migration notes. Match all three version numbers and keep topics 01–10 in the same order.
- [ ] Read the short English and Chinese summaries for this release. Confirm the signed preview, What’s new and About show the same public text with zero, one and multiple paired devices. Keep device identifiers, model-specific release notes and flashing actions in Check device firmware.
- [ ] Verify the installed bell Help and setup question mark offline in both languages. Search, clear a failed search, switch topics and copy text. Check installed CLI help including `help 06 --lang en` and `help 06 --lang zh`.

| Topic | Verify on the candidate |
| --- | --- |
| 01 · First use | No account or board, skip and resume setup, missing bell, service offline |
| 02 · Pairing | New and existing boards, multiple boards, cable changes, correct confirmation key, six-digit comparison, A → B → A, four-slot limit and Forget Mac |
| 03 · Connectivity | Bluetooth permission recovery, manual and automatic Mac switching, optional Wi-Fi, USB sync prompt and Skip after a network change, verification failure, saved-network switching, authenticated service status and fallback |
| 04 · Integrations | Test and actual tasks, hook trust, both approval surfaces, handoff and read state |
| 05 · Both boards | Portrait and landscape, hints, history, unread count, details, font, volume, sleep, language and persistence |
| 06 · Voice | Eligibility, opt-in, press and release, limits, silence, original conversation and duplicate prevention |
| 07 · Waveshare | Old right and new middle approval keys, touch after rotation, slide to cancel, 35/40 px and microphone |
| 08 · Updates | Review, cancellation, restart notice, offline check, one-board guard, legacy guidance, timeout and downgrade refusal |
| 09 · Networking | Browser verification, email code on the initiating Mac, cancellation and retry, existing key sign-in, join approval, encrypted USB save and import, wrong passphrase, replace, erase, grants, offline behavior and sign-out |
| 10 · CLI | Language overrides, topic selection, status, test and uninstall |

## Validate the package and upgrade paths

- [ ] Run all four verification commands in the publishing guide. Confirm Git tracks all help and manuals. Check the final archive and installed copies against the exact commit. Automation checks structure and integrity. Review the meaning of each instruction on the actual devices.
- [ ] Verify the same candidate via checkout, extracted tar and pinned download. Check missing dependencies, a fresh home without agents, interrupted downloads and recovery without Git.
- [ ] Check the embedded tsnet version and system dependencies on both Mac architectures. Verify local mode without Tailscale and confirm the Hub menu identifies a missing helper, rejected session and unreachable hub.teneva.ai.
- [ ] Upgrade a released service through the normal updater on a real Mac. Verify preview, cancellation, install, restart, handoff, post-update notice, running version, settings, pairings and notifications.
- [ ] Upgrade one physical board of **each** type through the candidate bell’s top-level Check device firmware command. Verify ID, versions, preview, reboot, pairing, reconnection, test notification and old and new features. Use Add device for first setup. Direct flashing and simulated upgrades do not satisfy these checks.
- [ ] Check interrupted downloads, both Cloudflare hostnames and archive fallback after both chunk paths fail. Reject corrupt archives.
- [ ] Keep historical update files, sign only the reviewed commit and verify both public distribution paths after publication.
