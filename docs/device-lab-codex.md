# Live Codex conversation checks

[简体中文](device-lab-codex.zh.md) · [Bluetooth bench and recovery](device-lab-radio.md)

This opt-in macOS test uses the signed-in Codex CLI and consumes model usage. It creates one dedicated conversation per run, checks its history and archives it. It never resumes, forks or sends anything to an existing chat. It does not install hooks, edit Codex settings, start the production daemon or flash a device.

## Run

Use a local Mac with Node, zsh, a signed-in Codex CLI and the [firmware checks](device-lab.md) on the same checkout. The test needs the CLI's stdio app-server, Plan mode, blocking user input, native command approvals and turn notifications. It uses the configured model. Keep the worktree and test images unchanged throughout the run. Use a new output directory every time.

```sh
umask 077
py=.runtime/device-lab/venv/bin/python
for board in passport wave; do
  "$py" tools/device-lab/live_codex.py "$board" --backend stream-ble \
    --output ".runtime/conversations/$board" || break
done
```

For a physical run follow the [temporary Bluetooth trial](device-lab-radio.md) with explicit authorization, one board at a time. Use `--hold` and wait for **BENCH READY**. Complete the ordinary `serial-ble` suite and its verification first. Keep the same port and the trial terminal open. Close any viewer before running the following command.

```sh
"$py" tools/device-lab/live_codex.py "$board" --backend serial-ble \
  --port "$port" --reset-lab --output ".runtime/physical-conversations/$board"
```

On success or failure press Return in the trial terminal to restore. Leave enough time before automatic restoration. Check the private recovery record for readback, original application, unchanged pairings and restored USB and BLE before using another board. An interactive test result alone cannot prove restoration. Never run a live conversation or programmer from CI.

## What counts

* The CLI emits a real `agent-turn-complete` callback. A process-local adapter checks the thread, turn, workspace and assistant text before passing the event to the repository's Stop handler. User hooks stay disabled in this child. The bench checks a new card, opens Details, matches its BLE read and host acknowledgement, then looks up the owning conversation in the Hub.
* Reading a card only marks it read. The test explicitly sends a separate text reply containing the receipt identifier through the owning Desktop bridge. This checks continuation without claiming the device typed a reply or a microphone was tested.
* The question must be a blocking `item/tool/requestUserInput` with three real choices. The controller privately selects a non-default choice. The proxy must resolve the original request. The answer must match both the device index and the assistant's reply.
* A disposable executable prints a random value withheld from the conversation. Only exact, one-shot command requests in the private test directory are eligible. Granting must yield exit code zero, the expected stdout and a matching response. Refusing must produce a declined command. When Codex offers Cancel, only that turn is interrupted. The next turn must recall the actual selection in the same conversation.
* Every completed turn is read back from the original thread. No text-only question, inferred answer, skipped prompt or fallback chat counts as a pass.

## Evidence and limits

Only a successful run and archive produce `live.json`. Inspect the device manifest, events, screenshots, scenario results and turn identifiers alongside it. Keep these files private. Rerun after a fix with a fresh output directory. The per-device lock excludes concurrent lab sessions.

The production Codex proxy, Stop handler, Desktop bridge, Hub and firmware run against a private loopback relay. The relay implements only the test routes. Global hook trust, installed daemon HTTP handling, fast notices, speech, optical display, mechanical controls and upgrades need separate checks. USB streams pixels and injects gestures. The virtual radio in `stream-ble` and CoreBluetooth in `serial-ble` are separate evidence classes. The ordinary firmware gate and its reviewed pixels remain mandatory.
