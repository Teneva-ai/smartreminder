# Before merging or releasing SmartReminder

[简体中文](release-checklist.zh.md) · [Build, migration and publishing](smartreminder-migration.md)

## Select checks once for the change

1. Run `bash host/tools/verify.sh plan` from a full checkout. Review the actual diff against the last accepted baseline. Include changes since the last release when preparing a release. Trace shared dependencies, configuration, generated files, installation, compatibility and recovery to all consumers. Use the [PR template](../.github/pull_request_template.md) to record the scope.
2. For each applicable area, record **passed now**, **reused**, **not applicable**, **failed** or **unverified**. Cite a PR, CI run or acceptance record, its commit, relevant versions, model, environment and result. Explain why the inputs and conditions still match. Keep simulation, visual review and real devices separate. A skipped job, a partial report or an unrelated success cannot fill a gap.
3. Run only affected checks and checks missing valid evidence. Repeat failed checks and those affected by a fix. Expand to both models for shared paths and to full verification if the impact cannot be bounded. A new commit or release stage alone does not invalidate results. Block merge and publication on failed or unverified required checks.

| Change | Checks to select |
| --- | --- |
| Internal guidance or process | Review the text or test the affected automation. Retain product acceptance. |
| Agent or host | Exercise affected adapters, consumers and delivery or reply paths. Include all consumers of changed shared events. |
| Model-specific firmware | Run the [lab](device-lab.md#firmware-check) for that model. Test shared protocols, UI, drivers or builds on both models. |
| Shipped files | Validate the candidate. Compare installations when installer, packaging layout or recovery changes. |
| Real upgrades | Follow the conditions below. Carry forward unaffected results without reinstalling or reflashing. |

## Review affected behavior

- [ ] Compare changed behavior with the previous release, including defaults, renamed controls, recovery and any differences between bundled binaries and preview features.
- [ ] Align the affected [English](../README.md) and [Chinese](../README.zh.md) READMEs, board manuals, [English](../host/help.en.md) and [Chinese](../host/help.zh.md) offline guides, release notes, upgrade prompts, protocol and migration notes. Keep three versions and topics 01–10 aligned. Update search, CLI ranges, packaging and tests when topics change.
- [ ] For each new version check the same bilingual public summary in the signed preview, What’s new and About with zero, one and multiple paired devices. Keep model details and flashing instructions in Check device firmware.
- [ ] When help, packaging or access changes, check both installed languages offline. Open bell Help and the setup question mark. Search, clear a failed search, change topics, copy text and try CLI `help 06 --lang en` and `help 06 --lang zh`.

| Topic | Select affected scenarios |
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

## Installation and hardware when affected

- [ ] For installer, archive layout or recovery changes, compare checkout, extracted tar and pinned downloads. Cover missing dependencies, a fresh home without agents, interruption and repair without Git. For download changes check resumable chunks, both Cloudflare hosts, archive fallback and rejection of corrupt archives.
- [ ] For networking changes, check embedded tsnet on both Mac architectures, local mode without Tailscale and Hub errors for a missing helper, rejected session or unreachable hub.teneva.ai.
- [ ] For changed installation, update, migration, startup handoff or retention paths, upgrade a released service through the normal updater on a real Mac. Check preview, cancellation, installation, restart, handoff, notice, version, settings, pairings and notifications.
- [ ] For changed firmware images or device upgrade paths, connect one affected model at a time. Use the bell’s Check device firmware. Check model, ID suffix, versions, preview, reboot, pairing, Bluetooth reconnection, targeted notification and affected controls. Use Add device for first setup. A shared updater affects both models. For service interaction changes alone, exercise the interaction without reflashing. Simulations and direct writes cannot stand in for required physical upgrades.

## Every publication

- [ ] Build fresh assets from the accepted main commit. Confirm Git tracks both guides and check archive membership, versions and digests. Retain historical files, sign only that revision and verify the actual public downloads and signed feed after publishing. See the [publishing guide](smartreminder-migration.md).
