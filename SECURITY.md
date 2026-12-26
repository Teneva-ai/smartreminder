# Security Policy

SmartReminder handles live tool-execution approvals for AI coding agents, local wireless pairings, and optional multi-Mac sync keys. We take security reports seriously.

## Supported versions

Security fixes are released on the latest `v0.6.x` release line (Mac host and matching reference board firmware). Please update to the latest release before reporting an issue.

## Reporting a vulnerability

**Please do not report security vulnerabilities in public GitHub issues.**

Instead, report vulnerabilities privately through **GitHub Security Advisories** (under the repository's **Security → Advisories → Report a vulnerability** tab).

Please include:
- A clear description of the issue and potential impact.
- Steps to reproduce or a minimal proof of concept.
- Affected component(s) and versions (Mac host, board model & firmware version, or transport: BLE / Wi-Fi / USB / SSH / Teneva Hub).

We aim to acknowledge reports within 3 business days and coordinate a fix before public disclosure.

## Security model highlights

For context when evaluating or auditing SmartReminder:
- **Local-first by default**: local notifications, approvals, and Codex voice replies do not require a Teneva account or internet access on the device-to-Mac link.
- **Explicit approval boundaries**: waking the screen or viewing a card never triggers an approval. Remote approvals over multi-Mac sync are disabled by default and require explicit per-Mac authorization.
- **Per-Mac isolated keys & verified updates**: each paired Mac derives separate directional keys; updates verify origin, Ed25519 signatures, and chunked SHA-256 digests and never auto-flash hardware.
- **Portable hardware key**: multi-Mac key enrollment is USB-only, protected by a passphrase and physical on-device button confirmation.
