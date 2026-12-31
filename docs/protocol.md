# SmartReminder protocol

Every application message is one JSON object per line (NDJSON, UTF-8, `\n`). USB, Bluetooth and Wi-Fi share the card protocol.

- **USB**: ESP32-S3 and ESP32-C3 native USB CDC (`/dev/cu.usbmodem*`). The host scans it automatically.
- **Bluetooth LE**: macOS CoreBluetooth central and an ESP32 GATT peripheral. The installer includes a universal macOS helper. The host stays connected when USB is present so unplugging does not interrupt an approval.
- **Wi-Fi**: the device runs a TCP server on port `47322`. Both boards use a unique hostname and encrypted session (see below). The host connects as a client.

Waveshare 0.3.31 and Passport 0.3.30 prefer authenticated Bluetooth LE, then authenticated Wi-Fi, then USB. The older Wi-Fi-only versions are described below for compatibility.

The host ignores any line that is not JSON, such as boot logs. A link only counts as a device once it has answered `hello` with `"app":"agentreminder"`.

## Host → device

| t | Fields | Meaning |
|---|---|---|
| `hello` | `host, v, pairNonce?, notificationHistory?, voiceSessions?` | Handshake, sent right after connecting. `host` identifies the connected host on the idle screen. |
| `ping` | `ts` | Heartbeat every 15 s |
| `approval` | `id, agent, host, project, sessionId, conversation, reason, title, detail, timeout, ts, receivedTime?` | Approval request. The device deduplicates by `id`. |
| `resolved` | `id, decision, by` | Approval settled (here or on another channel). Remove the card. |
| `cancel` | `id, why` | Agent side cancelled (hook process exited or timed out). Remove the card. |
| `notify` | `id, agent, host, project, sessionId, conversation, kind(done/input/idle/info), title, detail, ts, receivedTime?, sequence?, history?, unread?, voiceReply?, voiceRemote?, voiceReason?, voiceStream?` | Notification. History replay is silent. |
| `read` | `ids` | Mark the matching UUIDs read and keep their cards on a compatible device. |
| `dismiss` | `ids` | Dismisses the listed notification UUIDs. Supported hosts and boards advertise `notificationDismissals: true` in `hello`. The host acknowledges a device dismissal with the same frame. |
| `ble-pair` | `id, conversation, key` | USB-only setup. Device shows its pairing approval. On allow it saves the new 32-byte hex key in NVS before replying `decision` with `ble_paired:true`. |
| `wifi` | `id?, ssid, pass, bluetooth?, verify?` | Paired USB or negotiated encrypted BLE provisioning. A verifying board tests the network before committing a slot. It responds with `wifi-result`. Saving preserves both radio preferences. |
| `wifi-sync-result` | `id, status` | Reply on the requesting link. Status is `saved`, `check-mac`, `deferred` or `busy`. |

## Device → host

| t | Fields | Meaning |
|---|---|---|
| `hello` | `app:"agentreminder", fw, id, link, ip?, ble?, ble_paired?, board?, sound?, soundLevel?, orientation?, usbPairVersion?, pairNonce?, pairProof?, notificationHistory?, notificationHistoryById?, voiceSessions?, voiceStream?` | Handshake reply. `ble:1` indicates USB enrollment support. Firmware that supports chimes reports its sound setting. Both boards report screen orientation. The board identifier is `folotoy-passport` or `waveshare-amoled-2.16`. |
| `wifi-result` | `id, ok, error?` | Acknowledgement on the provisioning link, matching its UUID. Success confirms storage. |
| `wifi-sync` | `id` | Positive 32-bit request ID. Both ends advertise `wifiSync:1` over paired USB or encrypted BLE. |
| `pong` | `ts, wifiStatus?` | Heartbeat reply. The board refreshes its backup network status here. |
| `read` | `ids` | A paired history-capable device marks notifications read on the connected Mac. |
| `decision` | `id, decision(allow/deny/skip), ble_paired?, pairProof?` | User choice. `skip` = hand it back to the agent's own terminal prompt |
| `log` | `msg` | Debug output, written to the daemon log |

Both `hello` and `pong` may include `batteryPercent` (integer 0–100)
and `batteryPower`. A missing percentage means unavailable or still
initializing. `charging` indicates confirmed charging on Waveshare.
`usb-host` on Passport indicates host presence only. The device samples
while awake, so sleeping devices can return their last measurement.
Host 0.5.35 refreshes both fields on each accepted handshake or
heartbeat. Missing or invalid readings clear the cached percentage. From 0.6.3 a missing percentage can still accompany a valid `usb-host` signal.

## Several Macs on one board

SmartReminder 0.6.15, Passport 0.3.57 and Waveshare 0.3.43 add `multiMac:1` on USB. The identity of a Mac is its per-board 32-byte random pairing key. Computer names are editable labels. Bluetooth transport state, local enrollment, Wi-Fi profiles and Hub membership have separate lifetimes.

1. Both sides retain the v1 `pairNonce` and `pairProof`. The board returns `macCount` (0–4), a 16-byte lowercase hex `macChallenge` and `macState` on each modern USB hello. A new attachment starts with `probe`. While unverified, a duplicate discovery with the same valid `pairNonce` and no proof fields gets the same pending challenge for up to six seconds from the first probe. A different nonce, a proof attempt, a disconnect or a change of protocol ends reuse. Each proof consumes its challenge even on failure. A known Mac replies with a fresh `pairNonce`, the previous `macChallenge` and `macAuth`. The latter is lowercase hexadecimal HMAC-SHA256 under the binary pairing key over `sr-host-v1:<board-id>:<macChallenge>:<pairNonce>`. The board ID is the exact 12-character ID from hello.
2. A matching slot receives `pairProof` for that slot. Only `active` permits delivery and provisioning. `standby` means another Mac was selected manually or protected work is in progress. It suppresses automatic enrollment. A stale challenge returns a new probe. If two discovery packets cross at boot, the host may retry once with the new challenge and a fresh nonce on the same board. A replay, identity change or another failed attempt closes the link. An unrecognized proof yields `unknown`. The service authenticates again after `mac-changed` or restart. A newly detected board without a local key can proceed directly from discovery to enrollment.
3. A new service sends `ble-pair` with `multiMac:1`, a UUID, a label and a new key over trusted USB. Both screens show the first three bytes of HMAC-SHA256 over `sr-pair-v1:<board-id>:<UUID>` under the proposed key as an unsigned big-endian number modulo 1,000,000, padded to six digits. It is a visual comparison. Treat the cable as trusted because it carries the new pairing key. Approval expires in 60 seconds. The board appends the key only after confirmation and returns the original v1 proof over the compact UUID. A full table, refusal or write failure preserves existing slots. Records in `ar/macs-v1` contain a count, active index, manual cycle position and four 32-byte keys with 33-byte NUL-terminated name fields. Absent tables fall back to `ar/ble-key`. A corrupt table fails closed.
4. Auto lets a verified cable select a Mac when the board is available. A new wireless Mac can take over only while idle without an active verified link. BLE and LAN use the existing v1 frame formats. On a fresh connection, the first frame is verified against eligible keys. Selecting a different Mac requires an authenticated hello. Directional keys and counters then stay fixed for that connection. Manual selection persists through restart. Switching retires previous links and separates the ten-card RAM window by Mac. Forgetting the selected slot removes its cards and returns to Auto. Network records and the encrypted Hub copy stay on the board.
5. Firmware without the capability keeps the single-Mac protocol below. Old services get v1 proof for the selected Mac and no key-transfer challenge. With several enrollments, legacy wired access requires local confirmation. The legacy single-slot cable trust rule remains for compatibility. Use current software on each Mac for mutual USB checks. Older firmware can use only its legacy record on rollback. It cannot modify the new table.

## Portable Teneva Hub key

The Mac menu encrypts one 32-byte account key per board. It derives an AES-256 key from an independent passphrase (at least 12 characters after trimming, NFC UTF-8, at most 512 bytes, no NUL) using PBKDF2-HMAC-SHA256, 600,000 iterations and a fresh 16-byte salt. Derivation uses the full normalized input including any spaces. AES-GCM authenticates `smartreminder-hub-key-v1:<board-id>` as additional data. The 154 lowercase hex characters encode version 01, salt, 12-byte nonce, 32-byte ciphertext and 16-byte tag. The nonce is fresh on every save. See [OWASP’s PBKDF2 work factors](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pbkdf2) and [CryptoKit authenticated encryption](https://developer.apple.com/documentation/cryptokit/aes/gcm/seal%28_%3Ausing%3Anonce%3Aauthenticating%3A%29).

- Only an active modern USB hello reports `hubKeySaved` and an independent 16-byte hex `keyChallenge`. It stays stable across heartbeats during consent. The authenticated local `/inbox` returns an opaque `keyAttachment` token for that challenge. `POST /hub/key` requires the local setup token, a unique matching USB board, its attachment token, `deviceId`, `op` and optionally `sealed`. There is no general-purpose raw command for this exchange.
- The USB `hub-key` frame contains `id` (16 random bytes as lowercase hex), `challenge`, `op`, `auth` and `sealed` only for `save` or `replace`. The signed prefix is `<board-id>:<challenge>:<id>:<op>:`. The request HMAC covers `sr-key-v1:`, the prefix and the envelope or empty string. Replies use `hub-key-result`, the same ID, `status`, `proof` and the envelope only on a successful `read`. The reply HMAC covers `sr-key-result-v1:`, the prefix, status, a colon and the returned envelope or empty string. Both HMACs use the current binary pairing key and lowercase SHA-256 hex.
- Each operation requires a separate physical decision within 60 seconds. The firmware checks whether the slot exists before saving, replacing, reading or erasing `ar/hub-sealed`. Completion, cancellation (`hub-key-cancel` with matching ID), timeout and USB loss end the challenge. The service rejects stale or unsigned replies. It exposes no envelope in status, logs or normal inbox data.
- The new Mac decrypts locally, derives its normal Hub login credential and creates a fresh device token. Hub HTTP 202 leaves a pending request in Keychain. Polling checks its identifier. Only a successful enrollment or approved access enables the session. The eight-character Hub join code is independent of the board comparison. The passphrase and raw key never enter the USB transfer. Local pairing keys and Wi-Fi credentials remain in ordinary NVS. A physical flash copy permits offline passphrase guesses. Use a strong independent passphrase and maintain a separate recovery copy.

## Passport USB pairing verification

Waveshare 0.3.31 implements the same protocol. Host 0.5.33 persists the Waveshare board identifier so the menu can distinguish both models even when offline.

Host 0.5.32 sends a fresh 16-byte random challenge as lowercase hexadecimal
in `pairNonce` on USB attachment and each heartbeat hello. Passport 0.3.30
echoes the challenge with `usbPairVersion:1`. An enrolled device supplies
`pairProof`, the lowercase hexadecimal HMAC-SHA256 of the ASCII text
`agentreminder-usb-v1:<id>:<pairNonce>` under the 32 binary enrollment key
bytes. Use the device ID exactly as transmitted. Each challenge is consumed
once. The host exposes only the verification result as `usbPairVerified`.

On single-Mac firmware, a mismatched key requires a physical confirmation on the attached board.
Offer it once per attachment, with manual retry via the bell menu. On
approval the board saves the replacement key, closes old wireless sessions
and proves the saved key using the pairing request UUID without hyphens as
the challenge. Only then does the Mac replace this device's record, discard
its cached Wi-Fi profile and address, and begin provisioning. A denial or
timeout leaves the previous pairing intact. Older Passport firmware cannot
prove the saved key on reattachment. Use manual USB pairing for that
attachment or update both ends to resume automatic sync. This check helps
the Mac identify its paired device. The cable and attached Mac must still
be trusted for provisioning.

## Confirmed Codex voice replies

Passport 0.3.49+, Waveshare 0.3.36+ and the matching host advertise `voiceSessions: 1` in `hello`. A paired device using per-ID history can send a fresh recording for any eligible card in that window. The local-only host supplies `voiceReply` for eligible local cards. Peer cards omit the offer, `voiceRemote` and the disabled reason to show the standard read-only hint. A forwarded payload cannot grant its own reply permission.

Passport 0.3.50+ and Waveshare 0.3.36+ advertise `voiceStream: 1`. The paired Mac sets `voiceStream: 1` on eligible notifications only when supported. In this mode the device starts on a debounced press and sends `voice` with `codec: "ima4"` while recording. Use raw IMA ADPCM at 8 kHz, predictor and index zero at the start of each attempt, low nibble first, without a per-block header. Valid recordings have 1600 to 120000 bytes. All non-final frames contain 1024 bytes and wait for `next`. A release commits the final 1–1024 bytes. Only a validated final frame may cause model submission. A matching `voice-abort` with the attempt ID, disconnect, or 16 seconds of inactivity clears unsent parts. Hitting the duration limit alone does not commit.

In compatibility mode, after confirmation the board sends `voice` frames with the notification `id`, a fresh 32-hex `attempt`, zero-based `seq`, base64 `data` and boolean `final`. Every non-final frame carries 1024 bytes. The G.711 μ-law total must be 2400–48000 bytes. Each `voice-result` echoes the ID, attempt and sequence. Only `next` permits another frame. `sent` means Codex accepted the turn. `busy`, `missing`, `unsupported`, `denied` and `offline` explain common failures. An uncertain result prompts the user to check the original computer. Legacy links use the original one-use protocol without an attempt ID.

## Bluetooth session

The GATT service UUID is `B623A0C0-5E48-46D3-BA39-<12 hex characters of board ID>`.
The write and notify characteristics use `B623A0C1-5E48-46D3-BA39-000000000000` and `B623A0C2-5E48-46D3-BA39-000000000000`, respectively. ATT values form ordered byte streams that may split frames anywhere.

Each frame starts with a two-byte big-endian payload length. The host and device send a fresh 16-byte random nonce in that order. All subsequent frames carry AES-256-GCM ciphertext followed by a 16-byte tag, with a separate key and sequence in each direction. Derive each key with HMAC-SHA256 using the USB enrollment key and the concatenation of `agentreminder-ble-v1:<c2d or d2c>:` (ASCII), the host nonce and the device nonce. The 12-byte GCM nonce is four zero bytes followed by the big-endian 64-bit sequence, starting at zero. The first encrypted exchange is the regular `hello`. The host verifies the board ID before it accepts approvals from this link. The daemon's pairing configuration is stored with mode `0600`.

## Board-initiated provisioning

Passport 0.3.54 and Waveshare 0.3.40 prefer the authenticated BLE link for an explicit sync, then USB. An older host without the capability still supports normal USB provisioning. The service checks the current pairing key and identity before looking up the network, before sending credentials and after acknowledgement. Ignore requests on Wi-Fi. Skip interactive password lookups in background discovery. A missing credential can open the paired board's form on the Mac. These older versions can save while Wi-Fi is disabled.

The request expires on disconnect or after 60 seconds (45 on older boards). Each transaction uses a separate UUID. Older boards use a 12-second acknowledgement timeout. The host throttles new requests on that link for ten seconds and defers them during pending approvals, pairing or flashing. Explicit sync and pairing request fresh discovery even if the saved SSID matches.

## Wi-Fi verification and roaming

AI Passport 0.3.55 and Waveshare 0.3.41 advertise `wifiVerify:1`. Service 0.6.10 sends `verify:1` and waits up to 26 seconds for a matching `wifi-result`. A board allows 20 seconds for association and one continuous second with a usable IPv4 address on the requested SSID. Without the flag it allows 9.5 seconds for older clients. An already connected identical profile needs no restart or write.

- Only verified credentials go into `ar/wifi-0` through `ar/wifi-3`. Each blob contains a little-endian uint32 generation followed by JSON. Slot zero falls back to `wifi-config` or the older Waveshare keys when absent. Latest writes win at boot. Same-name changes reuse their slot. A fifth distinct name replaces the oldest written slot.
- A failed test returns `wifi-verify-failed`. Storage failure returns `wifi-save-failed`. Both resume the previous profiles. An overlapping test returns `wifi-sync-in-progress`. With Wi-Fi off, `wifi-deferred` acknowledges only a pending request in RAM. Turning Wi-Fi on tests it. A restart drops it. Multi-Mac firmware retains a deferred candidate across selection changes while a pairing remains. Removing the last Mac discards it.
- `hello` and `pong` add `wifiStatus.profiles` (0–4), `checking` (includes deferred), and `service` (authenticated Wi-Fi hello and valid traffic within 40 seconds). The Mac confirms its own active session even when BLE is preferred. No SSIDs or secrets are included in these fields.
- Try the last working network in memory first. A personal network gets 10 seconds and enterprise gets 20 seconds to join. With no association, retry the set after 30 seconds. If the service is unavailable for 45 seconds on a joined network, try the other profiles once. Return to the first reachable network and pause switching for five minutes. Stay on a single reachable network and avoid switching while the service is healthy.

## Dual-radio transport selection

Passport 0.3.24 reports `ble:1`, `wifi:1` and `bleModemSleep`. The latter
reports whether the controller accepted the modem sleep request. The host
uses the existing USB enrollment key for both authenticated transports.
On a paired USB hello, host 0.5.27 reconciles the stored Bluetooth capability
with the installed firmware. Wi-Fi provisioning preserves this capability.

Passport 0.3.29 introduced `soundLevel` in `hello` as `loud`, `soft` or
`muted`. Passport 0.3.58 and Waveshare 0.3.44 add `quiet` below `soft`. The existing `sound` boolean stays true for all audible levels.
The device controls the setting locally. A handshake reports a snapshot,
so a later button press can change the level.

For each dual-radio device the host chooses one route in descending priority order
of authenticated BLE, authenticated Wi-Fi and enrolled USB. USB remains
available for provisioning. Firmware 0.3.40 (Waveshare) and 0.3.54 (Passport)
persist independent switches. Legacy wifi-mode 0 and 1 both enable Wi-Fi,
2 disables it. Status offers Retry only when enabled, paired, configured and disconnected.
The Mac still chooses one local delivery path per board. It suppresses
Wi-Fi dialing for older sleeping boards and boards reporting Wi-Fi off.
New firmware reports wifiStatus.standby as false. Association, saved credentials
and power state are separate fields.
The authenticated menu inbox lists per-board transport and USB presence.
Host 0.5.34 keeps an authenticated session open when the discovered IP is
persisted. While a v1 USB handshake reports a mismatched key, pause new
wireless attempts for just that device. A confirmed replacement or USB
detach ends the pause. Existing authenticated sessions survive discovery.
On dual-radio boards, a missing backup opens optional setup after a
new USB pairing approval (a menu notice with `enrollment: true`) or an
explicit menu pairing request (the `/pair` response), or a board sync request (`requested: true`, valid for 45 seconds). A user request can match the Mac's current network to the same SSID and authentication type on 2.4 GHz. Only the visible setup window can request an interactive read for that personal network. Reject an association change during consent. A successful save of identical settings on an already connected board leaves its radio running. On a verified USB reattachment with `wifiSync:1`, check the current Mac network silently. When it differs from the last sync, the authenticated inbox can include a random `setupDevices[].wifiOffer` for that link. The bell presents Sync or Skip once per attachment. The form echoes `wifiOffer` in `/wifi/prepare` and `/wifi/configure`. Reject expired or mismatched offers with `wifi-offer-expired` before using credentials. A reconnect cannot transfer the request to BLE. The same network can retry silently. Skip automatic setup when verification is pending, Wi-Fi is off or the service is already linked. Storage alone does not establish an authenticated session.

Passport 0.3.27 advertises every 20 ms for the first 30 seconds after
startup or a disconnect, then every 546.25 ms while waiting. The board
keeps the initial connection parameters during GATT discovery and requests
the idle parameters 1.5 seconds after the first authenticated message.
Discovery has an 11-second deadline. Receipt of the host nonce starts a
separate six-second authentication deadline. Unauthenticated BLE never
suppresses Wi-Fi fallback. An authenticated link still expires after
40 seconds without a valid packet.

Host 0.5.31 retries an interrupted authenticated BLE link on its next
one-second poll. Failed handshakes keep their retry delay. A helper
that fails to start or lacks permission waits 15 seconds before retrying.

## Encrypted Wi-Fi session

Legacy Passport 0.3.22 advertises `wifi:1, ble:0, bluetooth_enabled:false` in `hello`, along with its board ID. `ble_paired` remains the legacy acknowledgement that the shared enrollment key was saved. USB confirmation uses the existing `ble-pair` message even though the BLE stack is omitted.

The TCP server uses port 47322 and unique mDNS name `agentreminder-<lowercase device ID>.local`. It uses the same framing, nonce exchange and AES-256-GCM construction as Bluetooth, with HMAC labels `agentreminder-wifi-v1:<c2d or d2c>:`. The host verifies the encrypted board ID and rejects plaintext links for enrolled devices. New clients cannot evict an active service; unauthenticated clients expire after six seconds. Wi-Fi uses modem sleep and reconnects automatically. Each board accepts one service connection at a time.

`pairedDevices` stores ID/key, `wifiHost`, optional `wifiAddress` and `bluetooth:false` for Wi-Fi-only firmware. The daemon starts those Wi-Fi connections without the legacy global `wifi.enabled` setting. Wi-Fi takes priority over USB for ordinary cards. Enrollment still requires USB. Credentials may also use authenticated BLE with negotiated support. A device IP learned over enrolled USB or paired BLE is preferred, and the peer address is persisted only after its encrypted identity is verified. Reconnect can fall back to mDNS; connection deadlines also bound stalled DNS lookups. Socket callbacks are isolated per attempt so a late error cannot close its replacement. Wi-Fi loss resends pending approvals to available USB; reconnect replays approvals and unread notifications. Waveshare 0.3.31 can still read the prior `ar/ssid` and `ar/pass` if no new profile exists. The board only serves authenticated Wi-Fi sessions. Legacy plaintext connections are for older firmware.

The menu app uses Location permission for CoreWLAN discovery. Automatic USB sync on both dual-radio devices uses `--wifi-form-profile` without a Keychain prompt. The visible pairing form can request one interactive lookup per SSID. After a board request or explicit Sync in the USB offer, the visible form may request one lookup for the current personal network only. Older helpers support `--wifi-credentials` or `--wifi-ssid`. The legacy CLI path uses `networksetup` and `security`. A blank personal-network password requires a fresh scan confirming an open network. Both boards require 2.4 GHz and LAN reachability for local Wi-Fi delivery. Captive portals and client isolation are unsupported.

### PEAP/MSCHAPv2 enterprise provisioning (Passport 0.3.23 / host 0.5.16)

Firmware advertises `wifiEnterprise:true`. `wifi` accepts `auth:"wpa2-enterprise"`, `ssid`, `unixTime` (UTC seconds), and `eap:{method:"peap-mschapv2",identity,username,password,caPem,serverSha256}`. Old firmware rejects enterprise provisioning instead of treating an enterprise password as a personal-network passphrase. Only whitelisted fields are saved atomically in each NVS profile (legacy key `wifi-config`). The Mac saves the selected SSID, authentication type and optional country. For enterprise networks it also retains the CA certificate, EAP method and server fingerprint in `wifiSetup.trust`. The host excludes the Wi-Fi username and password from this metadata and from logs. The service can reuse the in-memory profile for 20 minutes. Provisioning writes credentials to device NVS, which this firmware leaves unencrypted.

The Mac's optional read-only `EAPOLControlCopyStateAndStatus` interface supplies the currently authenticated EAP method and server certificate chain. Auto setup requires successful PEAP (25) with inner MSCHAPv2 (26). The native helper reads just that SSID's EAP account using `CWKeychainFindWiFiEAPUsernameAndPassword`. If the keychain withholds it, a local secure-password dialog lets the owner supply it without sending secrets through chat. The helper rechecks the association/certificate after reading credentials. Missing session metadata or an unsupported method fails closed. This private macOS status API may change; no network configuration is modified by the probe.

The device requires a CA certificate and the SHA-256 fingerprint of the Mac-accepted leaf certificate. IDF 4.4's EAP TLS adapter lacks a public server-name/pin setter, so the Passport build wraps `mbedtls_ssl_conf_ca_chain` to add a leaf-verification callback while retaining required CA/chain, date, EKU and signature checks. A different leaf fails authentication even when issued by the same CA. After a legitimate certificate rotation, resync over verified USB or supported paired Bluetooth. No client certificate or private key is exported. EAP-TLS, TTLS, MFA and automatic certificate rollover are not implemented in this flow.

The host supplies a UTC clock anchor over USB. The device retains its latest known host time and refreshes it from USB or authenticated wireless heartbeats, without disabling certificate date checks. With no battery-backed RTC, an offline cold boot starts at the last persisted clock anchor. The `pong.wifiStatus` object reports configuration, enabled state, the legacy standby flag and connection state, authentication mode, numeric disconnect reason and certificate verification diagnostics (`pinMatched`, `pinRejected`, `tlsFlags`), plus the assigned IP when connected.

## Hook ↔ daemon (127.0.0.1:47321)

- Opt-in [fast notices](menu-and-updates.md#fast-notices) use a separate, owner-only macOS Unix socket in the same process. Each connection carries one newline-terminated JSON object up to 4,096 bytes. Its fields are `v: 1`, `token`, `agent`, `event`, `sessionId`, `project`, `name`, `preview` and optional `lang`. A `stop` may include the recursive guard `active`. A `notification` includes `type` and `title`. The [validator](../host/agent-notices.js) accepts Stop from Codex, Claude Code, dsh and WorkBuddy, and supported Notification types from Claude Code and dsh. The service supplies the local host. No transcript paths, tool arguments, approval fields or reply addresses are accepted. `K` means accepted locally or suppressed by policy. `L` permits fallback before any effect. An unconfirmed complete write is never replayed.

- `POST /antigravity/event` accepts reduced hook events keyed by host, session and optional tool ID. It schedules or clears reminders and never answers a prompt.
- When explicitly enabled, macOS also accepts Antigravity progress through a private per-service Unix socket. Its owner-only descriptor records a fresh token and a short socket path. An input is one JSON line of at most 4096 bytes with `v: 1`, `token`, `event`, `sessionId`, `project`, optional `lang`, and for tool calls a known `tool` and stable `toolId`. The daemon supplies the local host, policy, labels and deadlines. The socket cannot issue notifications directly or request a decision. `K` acknowledges local processing or a disabled integration. `L` permits fallback before any effect. A lost acknowledgement after sending the complete frame never triggers a retry. No changes to board or peer messages.
- `POST /antigravity/approvals {enabled}` uses the menu setup token to toggle pre-execution command review. For Antigravity only, `/approval` also takes a fresh 16-byte hex nonce. The hook checks a local HMAC over the nonce, original card and explicit decision before returning a native decision.
- `POST /approval {timeoutSec, info}` → long-polls until it returns `{decision: "allow"|"deny"|null, reason}`
- `POST /notify {info}` → `{delivered: n}`. Host 0.5.41 also
  accepts `{info, background: true}` from hooks. HTTP 202 with
  `{accepted: true}` means the daemon has started dispatch. It does
  not confirm that a peer or device received the notification.
- `POST /wifi/prepare` uses the local setup token. During manual pairing, the visible form can retry a missing credential with `allowKeychain: true` once per selected SSID. A board-initiated lookup also passes `currentOnly: true`. The service requires paired USB or a compatible encrypted BLE session with the selected board for an interactive lookup. Recheck the selected SSID and current authentication type after the system prompt. Automatic discovery uses a separate noninteractive lookup. `permissions-required` identifies Location access, `wifi-unavailable` identifies an unavailable radio, and `read-failed` identifies a probe failure.
- `GET /inbox` → local menu bar view with unread count, recent notifications, active non-pairing approvals and the number of connected devices. The in-memory inbox keeps the latest notification per host, project and conversation, up to 100 groups. Each row includes its receipt time. The inbox requires a loopback Host header. Starting in 0.6.3 the response includes the running host’s string `serviceVersion`. Older hosts may omit it. The menu waits for an exact match with the installed version before announcing a completed service upgrade.
- The menu sends the owner-only setup token and its PID in `X-AgentReminder-Menu-Pid` with `GET /inbox`. While that process is alive, new approvals can wait without a connected board. Setup-token authentication also enables approval actions in the response.
- `POST /inbox/decision {id, decision: "allow"|"deny"|"skip"}` → responds to one active non-pairing card. Requires a loopback request and the owner-only setup token. Returns `{ok:false}` if the card was settled elsewhere or the requested action is unavailable. Display-only interactions accept only `skip`.
- `POST /inbox/test {lang: "zh"|"en"}` → delivers a sample card to the local menu and its connected devices. Uses the loopback inbox guard and omits Tailnet fan-out. Host 0.5.33 accepts an optional `deviceId` with the owner setup token for a one-off test sent only to the selected active board, without storing it for replay.
- `POST /inbox/read {ids: [...]}` → marks the listed notifications read. Current cards synchronize read state to boards that support history. Only an authenticated menu can mark archive-only IDs read. Reads leave approvals pending.
- `POST /inbox/clear {notifications: [...], approvals: [...]}` → dismisses the listed notifications across connected devices and Tailnet peers and hands the listed pending approvals back to their originating clients. The app sends the IDs it displayed, so cards arriving after that snapshot stay in the inbox.
- On Mac, authenticated `GET /inbox` includes `desktopInbox: {days, retentionOptions, revision, warning, itemActions, batchActions}`, an `inHistory` flag on each grouped row, and the applicable `question`, `questionOptions` and `canReply` fields on live requests. With no desktop capability the menu can still use the grouped view. A legacy clear can remove current cards. A setup-authenticated clear of the current group also removes older entries from the same conversation on this Mac.
- The following Mac endpoints require the owner token in `X-AgentReminder-Setup`, a loopback Host and no Origin. Responses are not cacheable.
  - `GET /inbox/history` returns `{revision, notifications}` in newest-first order, without thread IDs. Send a prior revision as `X-AgentReminder-History` to request a delta. With the same generation, `notifications` contains changed rows, `base` echoes the revision and `order` lists all remaining IDs. On restart, replace the entire list.
  - When `itemActions` is true, `POST /inbox/history/item {id, action}` updates one retained notification UUID. `read` also sends the existing read receipt for a matching unread device card. `unread` updates local history and the matching bell row without replaying a device alert. `delete` removes just that notification and dismisses its matching active card on connected devices. It never clears older turns or broadcasts to peers. A valid action returns `{ok:true}` on success or `{ok:false}` for a missing ID or live request. Invalid fields return HTTP 400. Storage failure does not acknowledge the edit.
  - With `batchActions`, the same route also accepts `{ids, action}` with 1–500 distinct UUIDs and no `id`. Invalid or duplicate IDs produce HTTP 400. The service checks the entire batch for missing IDs and live requests before any write. A failed write stops the batch and returns an error. Earlier successful writes remain committed, including corresponding device receipts. The app refreshes history after the operation. Larger selections use successive requests.
  - `POST /inbox/retention {days}` saves one of the integers advertised in `retentionOptions` as `notificationRetentionDays`. Desktop inbox version 5 offers `[1,2,3,4,5,6,7,14,30,60,90]` and defaults to 30 days. Clients use 1–7 when this field is absent. Pruning uses rolling 24-hour periods. `POST /inbox/history/clear {revision}` rejects stale snapshots with `{ok:false}`. It clears local history and corresponding active board cards without settling requests or broadcasting archive IDs to peers.
  - `POST /inbox/question {timeoutSec, info}` holds a live, nonsecret asynchronous Codex question for the authenticated Mac menu. This route is used when the question group includes a free-text prompt. It uses the same deadline and cancellation checks as other requests. It never mirrors these live cards, accepts recordings, or broadcasts resolutions to boards. Boards still receive the existing combined input notification.
  - `POST /inbox/answer {id, index}` or `{id, text}` answers an active question once, before its deadline. Indices are zero-based. Only an authenticated question with `questionText: true` accepts free text. An empty option array is allowed for a text-only question. The local bridge returns the answer to the original RPC or steers the matching active turn.
  - `POST /inbox/reply {id, text, attempt}` accepts a notification UUID, nonblank text of up to 4,000 UTF-16 units and a fresh 16-byte hex attempt ID. Only the service selects the original Codex thread. The response includes `status` and never creates a fallback conversation. Do not retry an unconfirmed submission automatically.
- An authenticated local stop or notification hook may supply `desktopDetail` to `POST /notify` (up to 16,000 UTF-16 units). This detail stays on the Mac. The grouped response, peers and devices keep the shorter payload. Only a local Codex completion with a valid thread ID from this path is eligible for a typed follow-up.
- `POST /agent-integrations {agent:"codex"|"claude"|"dsh"|"workbuddy"|"antigravity", enabled}` → changes forwarding for one local agent. Enabling installs its managed hooks when missing and returns `installedHooks: true` in that case. Disabling preserves hook files and leaves pending requests intact. The Codex switch applies to terminal hooks and the desktop proxy manages approvals independently. Uses the owner-only menu setup token.
- `POST /tailnet/setup` returns 403. The legacy shared-key endpoint cannot activate online mode.
- `POST /codex-voice {enabled}` changes local voice consent with the owner-only setup token. The default is off. The service accepts `peers: false` from earlier menus, rejects `peers: true` and omits `codexVoicePeers` from the inbox.
- `POST /sleep-prevention {enabled: true|false}` → persists and applies macOS idle-sleep prevention. Requires a loopback request and the owner-only setup token. The `sleepPrevention` status reports support, preference, and whether the assertion helper is running.
- `POST /firmware/prepare {}` → releases the USB connections while the local flasher holds the update lock. The service refuses to start an update while approvals or pairing are pending. USB scanning resumes when the flasher exits. For a paired board the menu flasher sends `{deviceId, board, port, expectedFirmware}` with the serial port basename. Before releasing USB the daemon requires a single matching authenticated USB link and echoes the verified `deviceId` and `expectedFirmware`. A changed target aborts the flash. First installation through the guide uses `{}` only while no USB board has completed a handshake. A late handshake aborts that request before the port is released.
- `POST /pair {}` → asks one connected USB device for confirmation, preferring an unpaired device when there is exactly one. An optional `deviceId` from the authenticated menu restricts the request to that USB device. A missing target returns `device-disconnected`. Local display names are never sent to the service. Compatible firmware stores an enrollment key after confirmation. Both boards attempt Wi-Fi sync over paired USB. Only older firmware may put Wi-Fi on standby during authenticated BLE use. The daemon retains earlier board enrollments. Ordinary cards and decisions are restricted to registered USB devices and their authenticated Bluetooth or Wi-Fi links once at least one device is paired. The daemon broadcasts the first resolution to every ready link.
- `GET /status` also returns `usbDevices` independently of the preferred card transport, so a USB-connected board remains selectable while Wi-Fi is active.
- `POST /wifi/configure {deviceId, config}` → `{ok:true}` after the selected board acknowledges over paired USB or compatible BLE. Requires a loopback Host header and the owner-only setup token. Enforces input bounds and compatible firmware; refuses active pairing or flashing. Ordinary approvals remain usable through the USB fallback.
- `POST /raw` retains CLI provisioning, and `POST /shutdown` stops the local daemon.

`decision: null` (no available receiver, timeout, or handoff to the agent) makes the hook print nothing, so the agent falls back to its normal approval flow.

The default approval deadline is 300 seconds from receipt. The device displays the oldest approval and the total pending count. Each request keeps its own deadline while queued.

- `POST /interaction {timeoutSec, info}` is the human-input counterpart to `/approval`. This endpoint dispatches an `approval` wire message with `interaction:true` only to firmware that advertises `interaction:true` in its handshake. Older firmware receives an informational notification.
- An interaction with `choices:[left,right]` maps `deny` and `allow` to the left and right option. `skip` hands control back to the computer without an answer. An interaction without either `choices` or `questionOptions` accepts only `skip`. The Codex bridge cancels a mirrored interaction when the desktop or App Server resolves it.

Both paired models can advertise `questionPicker: 1` with history support.
A local authenticated interaction can send `questionOptions` (2–16 distinct
strings) on an approval with `interaction: true`. The board returns a
`decision` with `decision: "choice"`, the card ID and a zero-based `index`.
The final custom voice action is local UI only. It uses the existing streamed
voice protocol with the pending card ID when the Mac advertises voice on that
card and the board allows voice with Show Details. Disabling Show Details
on that board still permits a numbered choice. Resolution removes all copies. Voice never grants a command approval.
An older board receives the numbered question as text or its existing two
choices. Ordinary approvals keep the existing button mapping.

The optional Codex desktop launcher mirrors native command and file approvals
through the App Server stdio proxy. It sends the request to the desktop before
waiting for the same decision in the menu bar or on a device. A desktop
response or `serverRequest/resolved` aborts the matching `/approval` call,
which closes the menu and device cards. A menu or device choice sends a single
native `accept` or `decline` response.
The Codex permission hook returns without a decision for a bridged desktop
or a configured automatic reviewer. It also defers on a detected unbridged
desktop with default review or desktop integration enabled. Only the native
App Server requests trigger mirroring in these cases. With CLI automatic
review, any remaining manual prompts stay in the CLI. A manual CLI hook
still waits for an answer. To Mac closes the mirrored cards without answering
the native request. Late responses for a settled request are ignored.

The bridge also maps [Codex permission profiles](https://github.com/openai/codex/blob/main/codex-rs/app-server-protocol/src/protocol/v2/permissions.rs) from `item/permissions/requestApproval` to an ordinary approval card. The card shows the turn scope, any environment, network access and each absolute read or write path. Approval returns the requested profile with `scope: "turn"`. Denial returns an empty profile for the same scope. A root path, a pattern, a special path, an unfamiliar permission or a summary exceeding the bell’s 500-character limit stays in Codex. There is no session grant.

An empty object schema in `mcpServer/elicitation/request` can represent a [one-time tool confirmation](https://github.com/openai/codex/blob/main/codex-rs/core/src/mcp_tool_call.rs). Show the one-time scope, server, available connector and tool names and the message. Include a named application, its identifier or a plain HTTP(S) origin if supplied. A malformed origin or one containing credentials or a query goes back to the computer. An explicit Allow produces `{action:"accept",content:{}}`. Deny produces `{action:"decline",content:null}`. Never copy persistence options, tool arguments or request metadata into the response. URL requests, [explicit user-input and browser authentication markers](https://github.com/openai/codex/blob/main/codex-rs/protocol/src/mcp_approval_meta.rs) and unknown approval kinds require the desktop. Keep the existing two-choice mapping for supported [MCP forms](https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation). An unresolved prompt stays open in the client.

An active menu keeps ordinary requests pending after the last compatible device disconnects. With no available local receiver, the daemon hands those requests back. USB pairing always requires its target board. Device heartbeats expire after 40 seconds without a response. Approval IDs are UUIDs. Reconnects replay outstanding approvals with their remaining timeout. The device also expires stale approval cards locally if a cancellation cannot arrive.

Passport 0.3.45+, Waveshare 0.3.36+ and the host advertise `notificationHistory: 10`
in `hello`. Passport 0.3.48+ and Waveshare 0.3.36+ also send `notificationHistoryById: true` to
request the ten most recent message UUIDs, including multiple turns of the
same conversation. Without this flag the host restores ten recent groups.
Only the preferred paired link, including authenticated USB, can receive
history. Each replayed `notify` retains its ID, receipt time and sequence
and adds `history: true` and the current `unread` flag. The host rechecks
the link and the ten-card window before each paced send, newest first.
Replay neither sounds a cue nor opens the list.

Both per-ID builds send `read` when a summary stays visible for two continuous
seconds or the user opens Details. This includes live previews. Switching
cards or leaving the summary interrupts the interval. A receipt for an older
message in a conversation leaves newer messages unread.

A `read` frame updates matching IDs in place. The Mac also sends changes
from its menu to connected history-capable devices. If a matching unread
card is replayed after the device marked it read offline, the device resends
the read while it still holds that card in memory. Marking read and local
eviction never issue `dismiss`. Read state is local to the connected Mac.
Explicit UUID dismissals still propagate to devices and Tailnet peers.
Clearing a current group from the Mac menu also clears its earlier turns
from local device history. Device and peer dismissals target only their
listed UUIDs.

Other enrolled Bluetooth and authenticated Wi-Fi boards receive up to 20
unread notifications, oldest first. Reading or clearing a card during
replay removes it from those remaining sends.

`conversation` is the current chat name; `reason` is the agent-provided approval message. `title` remains the tool name and `detail` the operation arguments. Session transcripts are inspected locally only for their title/first prompt, never forwarded wholesale.

On cards, `host` identifies the machine where the agent runs, which may differ from the connected host when forwarding over SSH. `project` is the basename of the agent's working directory. The daemon fills in its own hostname for older hooks or local HTTP clients that omit it. The device also accepts older daemons and can use the handshake host if a card lacks `host`.

`ts` is the receiving daemon's Unix time in milliseconds. `receivedTime` is the same instant formatted in that daemon's local time as `MM-DD HH:mm`. Replayed approvals keep both fields. Firmware omits the display time on older cards that lack `receivedTime`.

The device groups `done` notifications by `host`, `project`, and `sessionId`. When both cards lack a session ID, a known conversation title can identify the group. For each group the device displays the latest card, comparing `ts` and using the daemon's `sequence` to order notifications with the same timestamp. Other notification kinds retain their individual cards.

## SSH 远程 agent

设备留在本机时，在远程主机用 `bash install.sh --no-menu-bar --no-pair` 安装 hooks，设置远程
`~/.agentreminder/config.json` 中的 `httpPort` 为 `47331`。保持本机守护进程运行，
从本机执行：

```bash
ssh -N -o ExitOnForwardFailure=yes -R 127.0.0.1:47331:127.0.0.1:47321 user@remote
```

远程运行 `~/.local/bin/smartreminder status`，检查是否看到
本机 USB 设备。SSH 转发步骤仍待真实远程 agent 验证。

## Tailnet peer transport

A confirmed enrollment starts the bundled smartreminder-mesh helper over private Unix sockets. The helper exchanges a Teneva device credential for an ephemeral Headscale preauthorization key. It carries Noise control traffic over the authenticated WebSocket at `/v1/control` and publishes same-user IPv4 peers to the daemon. WireGuard connects nodes directly or via DERP on TCP service port 47323. The Hub does not receive application cards. Before a
card is sent, `POST /v1/peer` authenticates both ends using HMAC proofs bound
to the two addresses. The receiving daemon gives the sender a single-use
challenge for its signed `POST /v1/card` body. The key stays local.
The local hook, pairing, shutdown, and raw endpoints stay on loopback.

Host 0.5.41 gives a probe up to six seconds and a
notification or dismissal up to twelve seconds including the probe.
Single-use challenges expire after twelve seconds. Approval cancellation
also interrupts a pending probe. The approval deadline is unchanged.

Host 0.5.40 accepts `X-AgentReminder-Menu-Open: 1` on an authenticated
`GET /inbox`. This starts a nonblocking, bounded check of discovered or
configured peers using only the existing `/v1/peer` exchange. The menu
receives `tailnetNodeCount` and `tailnetError` along with the existing
configuration and listener flags. `/status` exposes the same cached count
as `tailnet.nodeCount`. It includes the listening host and peers that
returned valid proofs. Missing or expired results are null. Checks share
an in-flight request and results expire after 30 seconds or a change in
membership or local address. No card is sent during a check.

The originating daemon sends `{card, timeoutMs}` to each peer. A receiver
shares the existing card with its menu and connected devices. The origin
assigns the card ID and timestamp once. Approval HTTP requests remain open
for a local menu or device decision. The origin accepts one valid outcome,
closes the other requests, and clears its own card. A closed origin connection
cancels incoming peer cards. Unreachable peers are skipped and new cards are
not queued for offline peers.

An authenticated `{card: {t: "dismiss", ids: [...]}, timeoutMs: 0}` clears
matching notifications from the receiver's inbox and devices. The initiating
daemon retries its latest 100 dismissal IDs while it runs. Connected devices
and peers discard late deliveries for recently dismissed IDs. A board retries
its unacknowledged dismissals when it reconnects.

### Deferred cross-computer voice protocol

The local-only build omits `voicePeer` and rejects peer voice requests. The following protocol remains covered by isolated tests for a later release.

A voice-enabled issuer advertises `voicePeer: 1` to the peers receiving a completion. The receiver records the authenticated sender and network scope. `voice-check`, `voice` and `voice-status` use the challenged `/v1/card` transport to this one peer. The first request checks the original notification, peer grant and attempt and returns a single-use 30-second ticket. The second carries the ticket and up to 64,000 base64 characters of μ-law audio. For negotiated IMA ADPCM, the signed body includes `codec: "ima4"` and up to 160,000 base64 characters. The `x-teneva-voice: ima4` request header enables a 161,024-byte request limit only for this authenticated voice message type. Only the original computer chooses the thread. A lost response permits one status lookup bound to the same peer, ID and attempt. The issuer caches at most 128 outcomes, available for 90 seconds.

## macOS Wi-Fi settings fallback

Host 0.5.18 adds Bell → Wi-Fi settings. The window selects an enrolled board
connected over USB and a separate 2.4 GHz SSID; the Mac can stay on its existing
network. It supports personal Wi-Fi and PEAP/MSCHAPv2, secure password entry,
current-Mac trust/account reads, and manual CA/pin input. A network change clears
loaded secrets. Password fields are cleared on successful save or window close;
only the selected SSID is remembered as a UI preference. The native profile
probe uses a private pipe and no secret command-line arguments. Status refresh
continues in common/modal run-loop modes and distinguishes association from
an authenticated service connection. The installer fetches the extra Swift
source only for revisions whose main menu uses it, preserving older refs.

On automatic USB discovery, host 0.5.26 skips provisioning when the freshly
read Mac SSID matches the saved and selected SSID and the same paired device
has sent authenticated Wi-Fi traffic in the last 20 seconds. A manual retry
still provisions the device. This avoids resetting the radio on healthy links.
Each TCP attempt schedules at most one retry on error, timeout or close.
Late events from the previous attempt cannot cancel the next deadline.

## Bell menu device setup (host 0.5.36)

The authenticated loopback `GET /inbox` response lists all enrolled
devices in `passports` with an optional `batteryPercent` and `batteryPower`
from the current delivery link. Offline entries omit both. The `usb`
flag describes a separate local serial attachment. A Passport reporting
`usb-host` does not establish charging.

The same authorized response includes `setupDevices` for USB handshakes,
including devices awaiting approval. Each entry contains the ID, model,
optional firmware version and a phase of `waiting`, `confirm`, `retry`,
`syncing` or `paired`. No keys, proofs, credentials or serial paths are
included. The guide observes existing pairing and provisioning operations.
The guide allows manual pairing while waiting or retrying.
An explicit `wifiSupported: false` in a paired device row hides Wi-Fi
setup. An explicit `usbUpdateSupported: false` disables direct flashing
without hiding the reported version. Older hosts may omit both flags.

Host 0.5.37 includes an optional `fw` string in each authenticated
`passports` entry for a connected board with a numeric three-part
firmware version. The menu compares this value with the local bundle.

## Teneva Hub account presence

Registration and login send the SHA-256 hex digest of `teneva-login-v1:` and the account key as a Bearer credential over HTTPS. A separate random device token is supplied in JSON. Both 256-bit secrets live in the macOS login Keychain. The menu migrates legacy JSON on launch. The file at `teneva/account.json` then contains only a pending or ready marker with a random session generation. The menu passes the device token and derived peer key to the daemon over a same-user Unix socket in the private Teneva directory. It repeats the handoff after daemon restarts. Peer proofs use a separate HMAC derived from the original key. The menu saves pending enrollment before the request and the daemon skips pending and signed-out accounts.

The helper sends a device heartbeat every 15 seconds while connected. Presence expires after 35 seconds. Sign-out calls `DELETE /v1/session`, removes local credentials and stops the helper. Legacy network settings alone cannot enable networking.

### New Mac approval

Registration accepts a boolean `requireApproval`, defaulting to false. Accounts created before the setting existed default to true. An enrolled device reads this preference from `GET /v1/access` and updates it with `POST /v1/access/approval`. Disabling cancels pending requests. Login includes a self-reported computer name. When approval is required, HTTP 202 supplies a request UUID. The pending Mac stores the UUID in Keychain, shows its first eight characters and polls authenticated `GET /v1/access`. An enrolled Mac compares the code and posts to `/v1/access/{uuid}/allow` or `/deny`. Only a 200 response with a device ID enables the local session. Pending devices may withdraw with `DELETE /v1/session`. Requests expire after ten minutes or a Hub restart. The first login after every device signs out uses the account key alone.

### Device permissions and key rotation

The menu reports a base64-encoded display name when polling access. Names stay in memory. Each device selects which other device IDs may process its outgoing approvals. The embedded daemon requests authorized peer addresses from `GET /v1/approvers` before sending approvals and before using a decision. The Hub matches grants to the Headscale user's current nodes. Requests contain no card data. Offline or failed permission checks disable remote approvals. Ordinary card delivery still uses the encrypted tailnet.

The earliest remaining enrollment manages remote removal and rotation. The menu stages a random replacement key in Keychain before posting both derived login credentials. Retry uses the staged key. Rotation revokes network grants, invalidates pending joins, preserves the joining preference and retains only the initiating enrollment. A removed menu clears its local account upon an authenticated access poll returning 401.

### Experimental paired Waveshare transport

Only the experimental Waveshare 0.3.39 build advertises a random 12-byte hex `tailnetChallenge` over USB after pairing. The Mac checks the current USB proof and board ID. With explicit validation enrollment the Mac sends `tailnet-config` through the local service. The sealed field is hex of IV, AES-256-GCM ciphertext and a 16-byte tag. Its key is HMAC-SHA256 of the paired key and `sr-enroll-v1:<id>`. Plaintext is the 32-byte temporary board session and 32-byte control public key. Only one valid envelope is accepted per challenge. Generate a single envelope and retry those exact bytes if necessary. Removal authenticates `sr-remove-v1:<id>:<profile IV hex>`. Replacing the pairing invalidates the sealed profile. Local removal and Hub session revocation are separate operations.

After association the board obtains its own registration grant via HTTPS, authenticates the control WebSocket and discovers Tailnet peers. The Hub handles membership. No notification content is sent to the Hub API. The board sends POST /v1/peer to port 47323 with X-SR-Board set to 1. The tsnet bridge supplies the source address. The ASCII body contains nonce, delivered UUID, read UUID and tag, separated by colons. IDs can be empty. The nonce is 32 random bytes in hex. The tag is HMAC-SHA256 under the pairing key over `sr-poll-v1:<source>:<destination>:<nonce>:<delivered>:<read>`. The response is a hex tag followed by a colon and the exact UTF-8 JSON body, signed over `sr-reply-v1:<source>:<destination>:<nonce>:<body>`. Only paired devices can request unread notifications from the last ten or return receipts for offered IDs. Empty JSON objects signal no pending delivery. No approval, command or audio endpoint is available through this exchange.

The host keeps bounded in-memory receipt and nonce caches. Normal UI deduplication by notification ID still applies. A restart of both endpoints can replay an unread card. The validation board is an ordinary device on a dedicated test account. Production enrollment requires a restricted device role and revocation on unpair.
