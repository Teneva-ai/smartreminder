# Build, migration and publishing

[简体中文](smartreminder-migration.zh.md) · [Merge and release checklist](release-checklist.md)

[SmartReminder 0.6.20](release-0.6.20.md) (build 67) upgrades 0.6.19 (66) in place and retains hook commands and settings. Reopen ChatGPT for Codex sync. Confirm AI Passport 0.3.67 and Waveshare 0.3.50 separately in Devices → Check device firmware.

[SmartReminder 0.6.19](release-0.6.19.md) (build 66) upgrades 0.6.18 (build 65) in place. Settings, hook authorizations for unchanged definitions, pairings and notifications carry over to the desktop inbox. Reopen ChatGPT for Codex sync. AI Passport 0.3.64 and Waveshare 0.3.48 are unchanged.

[SmartReminder 0.6.10](release-0.6.10.md) (build 57) bundles AI Passport 0.3.55 and Waveshare 0.3.41. A Mac update preserves the installation, settings and pairing state. Firmware always needs a separate confirmation.

[SmartReminder 0.6.18](release-0.6.18.md) (build 65) includes Passport 0.3.64 and Waveshare 0.3.48. Reopen ChatGPT after upgrading from [0.6.17](release-0.6.17.md) (build 64, Passport 0.3.59 and Waveshare 0.3.45). Older boards keep the existing binary controls. Answer other questions in the original chat. Only new Hub accounts need email verification. Upgrades preserve the current account and key. Update the service and each board through the bell before adding another Mac. The original pairing becomes the first slot and existing networks remain. Older firmware sees only its legacy record and cannot use the new table or Hub copy. Verify the selected Mac after a downgrade. Real service and both board upgrade checks remain necessary before merging.

## Application and command names

Install `~/Applications/SmartReminder.app` with `Contents/MacOS/SmartReminder` and the existing signed bundle and login item identifiers. Migrate only an app belonging to the same state directory. An upgrade leaves a relative link at `AgentReminder.app`. If launch fails, restore the previous app and runtime. A fresh installation has one app. Keep `~/.agentreminder`, `AGENTREMINDER_HOME`, keychain access, device identities and wire formats unchanged.

New hooks call `host/smartreminder.js`. The old `host/agentreminder.js` forwards to it without starting a second Node process. Preserve the exact text of a valid existing Codex hook. Keep both archive names byte-identical and the legacy checksum entry for older clients. The default command is `~/.local/bin/smartreminder`. Leave unrelated commands and shell startup files in place. Uninstall removes only owned links.

## GitHub Actions

Pull requests and pushes to main run **Verify and prepare release**. Its read-only jobs check the macOS service, both languages of the AppKit menu, isolated migration, both PlatformIO targets, native tests, fonts, board manifests and the release package. A candidate artifact containing notes, the installer archive and its compatibility alias, two firmware ZIPs and SHA256SUMS is available for seven days. Keep untrusted PR artifacts out of the publishing directory.

Firmware and lab pushes to other branches also run the [dual-board check](device-lab.md#firmware-check). For Passport and Waveshare, the firmware job builds ordinary applications, isolated USB images and [USB images with virtual BLE](device-lab-radio.md). It runs all six in ESP-EMU, verifies three suites and runs native checks. Its separate `device-lab-*` artifact lasts seven days. This simulation does not satisfy the physical upgrade checklist.

Reproduce the checks from a full clone. Use a Mac with Xcode tools, Node.js 22 and Python 3.12. The firmware check installs PlatformIO 6.2.0 and its simulator dependencies locally. Choose an empty candidate directory.

```sh
bash host/tools/verify.sh mac
bash host/tools/verify.sh firmware
bash host/tools/verify.sh package dist/candidate
bash host/tools/verify.sh installs dist/candidate
```

The macOS install job consumes the Ubuntu candidate artifact and compares checkout, extracted tar and commit-pinned download installations. It uses separate homes, real compilation and signing, fixture downloads and simulated launch. Check versions, defaults, privileges, CLI help, menu resources, firmware and recovery. Each package is checked against the tracked digest. Keep firmware objects by hash alongside the existing revision paths for installations without Git metadata.

Update the host version, build, board versions, bilingual summaries, guides and versioned release notes together. After replacing the checked-in board bundles and manifests, run `python3 host/tools/release-package.py --update` and commit the new digest. The Mac job uses real compilation and signing with simulated network, dialogs and launch. The migration test signs an isolated site with an ephemeral key. Never deploy that directory.

## Stage and publish

1. Complete the [checklist](release-checklist.md), including real upgrades and evidence in the PR. Merge only after acceptance. Legacy menus can discover a new main revision immediately. Keep the gap before publishing short.
2. On main, run **Verify and prepare release** manually. Enter the exact version without the v prefix and confirm recorded acceptance. An empty version runs verification only. The write job requires successful checks, a matching current main SHA and a new tag name. It stages a draft, then compares all five GitHub asset digests. Inspect any failed draft before retrying. No branch push publishes an update.
3. On a trusted release Mac, check out the reviewed commit. Run `python3 host/tools/release-package.py` and compare the resulting archive with the draft. Ship `SmartReminder-X.Y.Z-<digest-prefix>.tar` and the two SmartReminder firmware ZIPs. Keep the byte-identical `AgentReminder-X.Y.Z-<digest-prefix>.tar` alias and its original entry in `release-package.sha256` for older GitHub clients. Verify both tar names in SHA256SUMS. Restore the complete previous dist/update-site from a trusted archive before rebuilding. Keep previous chunks and repair files for in-flight installs. Check that no credentials or private builds are present.
4. Run `node host/tools/update-site.mjs <full-commit-sha>`. It checks tar members against Git and reads the publisher’s local Ed25519 key at `~/.config/teneva/smartreminder-update.pem`. Keep the key and Cloudflare credentials outside GitHub. Back up the key offline. Rotate through a client release trusted by the existing key first.
5. With release authorization, deploy the whole directory using `wrangler pages deploy dist/update-site --project-name smartreminder-updates --branch main`. Verify the live signed feed and installation paths, then publish the checked GitHub draft at the same commit. Roll back Pages if validation fails. Installed clients reject downgrades.
6. **Verify public release** checks a published stable release anonymously. Rerun manually from main or run `node host/tools/verify-published.mjs v0.6.20` for the active tag. It verifies the public checksums, tar, both ZIP downloads, signed metadata, exact commit, installer, ordered chunks and current and legacy repair files. Recheck the real menu after rollout.

## Compatibility contract

The catalog, installer and firmware repair files use updates.teneva.ai followed by smartreminder-updates.pages.dev on transport errors. Both names serve the same Pages project. Check both after deployment. A signature failure stops the update. Older bells need the primary domain until they receive the new bell.

The signed installer stores resumable content under the private app/.update-cache, keyed by archive and chunk SHA-256. Recheck each saved object, retry each host twice and accept a full response when Range is unavailable. Only a failed chunk on both hosts permits a GitHub Release archive. Derive its name from the signed version and digest. Only allow existing GitHub release CDN redirects. The fallback must match the signed archive and ordered 8 MiB chunks. Keep this size in sync with update-site.mjs. Never discover a version through GitHub for this flow.

- Preserve the old publisher popomars/agentreminder and its original files and assets. Versions through 0.5.43 use the original bridge. 0.5.44 adds repository and catalog pinning. 0.5.45 checks release availability. SmartReminder 0.6.0–0.6.2 use GitHub and require anonymous access to the exact commit’s plist, installer, checksum and release tar. Keep repository, commit, expected version and plist SHA fixed for each installation. The installer presents changes for older menus.
- AgentReminder 0.5.46 and SmartReminder from 0.6.3 verify the signed updates.teneva.ai feed. Verify the raw payload before parsing the plist, installer hash, ordered chunk hashes and archive digest. The original 0.6.1 archive lacks chunk support. Keep its six firmware files available for AgentReminder repair.
- Keep bundle identifier, executable, login item, application and state paths, hook commands, pairing secrets and network configuration stable. Preserve `--skip-hooks --refresh-codex-hooks --no-pair --no-autostart` and the selected language. Do not replace the running app on failed verification. Test declined updates, interruption, corrupt downloads, rollback, preserving user hooks and an offline startup.
