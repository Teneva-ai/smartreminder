"""Exercise installed Antigravity shell commands against a disposable real daemon."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack, contextmanager
import http.client
import json
import math
import os
from pathlib import Path
import platform
import resource
import re
import shutil
import socket
import subprocess
import tempfile
import time
from types import SimpleNamespace

# This preload is used by the benchmark daemon only. Count actual traffic,
# including invisible Node fallbacks. Never inspect request payloads.
METER = r"""
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
let counts, start;
function mark() {
  if (counts) fs.writeFileSync(process.env.METER, JSON.stringify({
    ...counts, cpu: process.cpuUsage(start), rss: process.memoryUsage().rss
  }));
  counts = { progress: 0, accepted: 0, rejected: 0, updates: 0, status: 0 };
  start = process.cpuUsage();
}
const emit = net.Server.prototype.emit;
net.Server.prototype.emit = function (name, ...args) {
  if (name === 'request' && this instanceof http.Server) {
    const path = args[0].url;
    if (path === '/inbox') mark();
    else if (counts && path === '/status') counts.status++;
    else if (counts && path === '/antigravity/event') counts.updates++;
  }
  if (counts && name === 'connection' && typeof this.address() === 'string') {
    counts.progress++;
    const socket = args[0], finish = socket.end;
    socket.end = function (reply, ...rest) {
      if (reply === 'K') counts.accepted++;
      if (reply === 'L') counts.rejected++;
      return finish.call(this, reply, ...rest);
    };
  }
  return emit.call(this, name, ...args);
};
"""


def inbox(port):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
    try:
        conn.request("GET", "/inbox")
        response = conn.getresponse()
        if response.status != 200:
            raise RuntimeError("inbox unavailable")
        return json.loads(response.read())
    finally:
        conn.close()


def percentiles(samples):
    ordered = sorted(samples)
    return {f"p{p}": round(ordered[math.ceil(len(ordered) * p / 100) - 1], 3)
            for p in (50, 95, 99)}


def child_cpu():
    usage = resource.getrusage(resource.RUSAGE_CHILDREN)
    return usage.ru_utime + usage.ru_stime


def lifecycle(args, home, env, host, port, commands, pair):
    """Cold daemon and real, denied review. No model is contacted or command executed."""
    state = home / ".agentreminder"
    node = shutil.which("node")
    approvals = []
    headers = {"x-agentreminder-menu-pid": str(os.getpid()), "content-type": "application/json"}

    def menu(decision=None):
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
        try:
            if decision:
                conn.request("POST", "/inbox/decision", json.dumps(decision), headers)
            else:
                conn.request("GET", "/inbox", headers=headers)
            response = conn.getresponse()
            if response.status != 200:
                raise RuntimeError("Test menu unavailable")
            return json.loads(response.read())
        finally:
            conn.close()

    try:
        cold = pair(-1)
        headers["x-agentreminder-setup"] = (state / "menu-setup.token").read_text().strip()
        if not menu()["canResolveApprovals"]:
            raise RuntimeError("Test menu not registered")
        for index in range(-args.warmup, args.pairs):
            raw = json.dumps(dict(conversationId="test", cwd="/tmp/demo", hookEventName="PreToolUse",
                                  toolCall=dict(id=f"cmd-{index}", name="run_command",
                                                args={"CommandLine": "echo sample"}))).encode()
            start = time.perf_counter()
            with subprocess.Popen(["/bin/sh", "-c", commands["PreToolUse"]], env=env, cwd=home,
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as hook:
                try:
                    hook.stdin.write(raw)
                    hook.stdin.close()
                    while time.perf_counter() - start < 5:
                        pending = menu()["approvals"]
                        if pending:
                            break
                        if hook.poll() is not None:
                            raise RuntimeError("Review exited too soon")
                        time.sleep(.002)
                    seen = time.perf_counter()
                    if len(pending) != 1 or not pending[0]["detail"].endswith("\necho sample"):
                        raise RuntimeError("Incorrect or missing approval")
                    if menu({"id": pending[0]["id"], "decision": "deny"}) != {"ok": True}:
                        raise RuntimeError("Review was not withdrawn")
                    if (hook.wait(timeout=3) != 0 or json.loads(hook.stdout.read())["decision"] != "deny"
                            or hook.stderr.read() or menu()["approvals"]):
                        raise RuntimeError("Incorrect approval lifecycle")
                    if index >= 0:
                        approvals.append((seen - start) * 1000)
                finally:
                    if hook.poll() is None:
                        hook.kill()
        if menu()["notifications"]:
            raise RuntimeError("Unexpected reminder")
        return dict(mode="fast" if args.fast else "command", cold_pre_ms=round(cold[0], 3),
                    cold_post_ms=round(cold[1], 3), approvals=len(approvals), warmup=args.warmup,
                    approval_visible_ms=percentiles(approvals))
    finally:
        # The production stop command verifies the saved owner PID and port.
        subprocess.run([node, host, "stop"], env=env, cwd=home, check=True, stdout=subprocess.DEVNULL)


def prepare(args, home, root):
    node = shutil.which("node")
    host = root.resolve() / "host/agentreminder.js"
    state = home / ".agentreminder"
    state.mkdir(mode=0o700)
    meter = home / "meter.cjs"
    meter.write_text(METER)
    report = home / "report.json"
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    env = dict(PATH=os.environ["PATH"], HOME=str(home), AGENTREMINDER_HOME=str(state),
               AGENTREMINDER_LANG="en", TMPDIR=str(home), METER=str(report),
               AGENTREMINDER_PROGRESS_AUDIT="1")
    (state / "config.json").write_text(json.dumps({
        "httpPort": port, "preventIdleSleep": False, "antigravityApprovals": args.lifecycle,
        "usb": {"enabled": False}, "wifi": {"enabled": False}, "bluetooth": {"enabled": False}
    }))
    subprocess.run([node, host, "install", "antigravity"] + (["--fast-progress"] if args.fast else []),
                   cwd=home, env=env, check=True, stdout=subprocess.DEVNULL)
    hooks = json.loads((home / ".gemini/config/hooks.json").read_text())["smartreminder"]
    events = ("PreInvocation", "PostInvocation") if args.tool == "model" else ("PreToolUse", "PostToolUse")
    commands = {}
    for event in events:
        rule = hooks[event][0]
        commands[event] = rule.get("hooks", [rule])[0]["command"]

    def pair(i, memory=False):
        data = dict(conversationId="model" if args.tool == "model" else f"chat-{i}", cwd="/tmp/demo")
        if args.tool != "model":
            data["toolCall"] = {"id": f"tool-{i}", "name": args.tool, "args": {}}
        timings = []
        for event in events:
            raw = json.dumps(dict(data, hookEventName=event, result="x" * args.bytes)).encode()
            command = ["/bin/sh", "-c", commands[event]]
            if memory:
                command = ["/usr/bin/time", "-l"] + command
            start = time.perf_counter_ns()
            result = subprocess.run(command, input=raw, cwd=home,
                                    env=env, capture_output=True, timeout=10, check=True)
            if memory:
                timings.append(int(re.search(rb"(\d+)\s+maximum resident set size", result.stderr)[1]))
                continue
            timings.append((time.perf_counter_ns() - start) / 1e6)
            if result.stdout or result.stderr:
                raise RuntimeError("Missing progress acknowledgement or unexpected hook output")
        return timings

    return SimpleNamespace(node=node, host=host, home=home, env=env, port=port, commands=commands,
                           state=state, meter=meter, report=report, pair=pair)


@contextmanager
def running(run):
    with subprocess.Popen([run.node, "--require", run.meter, run.host, "daemon"], env=run.env, cwd=run.home) as daemon:
        try:
            for _ in range(250):
                if (run.state / "menu-setup.token").exists():
                    break
                if daemon.poll() is not None:
                    raise RuntimeError("Daemon failed to start")
                time.sleep(.02)
            if int((run.state / "daemon.pid").read_text()) != daemon.pid:
                raise RuntimeError("Unexpected service owner")
            yield
        finally:
            daemon.terminate()
            daemon.wait(timeout=5)


def summarize(args, run, timings, elapsed, cpu):
    end = inbox(run.port)
    if end["notifications"] or end["approvals"]:
        raise RuntimeError("Unexpected cards during benchmark")
    meter_data = json.loads(run.report.read_text())
    if (meter_data["updates"] + meter_data["accepted"] != args.pairs * 2 or
            meter_data["accepted"] + meter_data["rejected"] != meter_data["progress"]):
        raise RuntimeError(f"Missing or duplicate calls: {meter_data}")
    expected = args.pairs * (1 if args.tool == "run_command" else 2) if args.fast else 0
    if args.bytes <= 262144 and meter_data["accepted"] != expected:
        raise RuntimeError(f"Unexpected routing: {meter_data}")
    peak = run.pair(-1000, memory=True) if platform.system() == "Darwin" else None
    pairs = [sum(row) for row in timings]
    return dict(node=subprocess.check_output([run.node, "-v"], text=True).strip(), arch=platform.machine(),
                mode="fast" if args.fast else "command", tool=args.tool, bytes=args.bytes,
                sample_rss_bytes=peak, node_hooks=meter_data["updates"],
                pairs=args.pairs, warmup=args.warmup, concurrency=args.concurrency,
                pre_ms=percentiles([t[0] for t in timings]), post_ms=percentiles([t[1] for t in timings]),
                pair_ms=percentiles(pairs), first_100_ms=round(sum(pairs[:100]), 2),
                wall_seconds=round(elapsed, 3), children_cpu_seconds=round(cpu, 3), daemon=meter_data)


def measure(args, home):
    run = prepare(args, home, args.root)
    if args.lifecycle:
        return lifecycle(args, home, run.env, run.host, run.port, run.commands, run.pair)
    with ExitStack() as stack:
        runs = [run]
        stack.enter_context(running(run))
        if args.compare_root:
            other = home / "before"
            other.mkdir()
            before = prepare(args, other, args.compare_root)
            stack.enter_context(running(before))
            runs.insert(0, before)
        for trial in runs:
            for i in range(-args.warmup, 0):
                trial.pair(i)
        for trial in runs:
            inbox(trial.port)

        if args.compare_root:
            # Alternate first position and keep both daemons warm. Charge
            # elapsed time and child CPU only while this pair is executing.
            timings = [[], []]
            elapsed = [0., 0.]
            cpu = [0., 0.]
            for i in range(args.pairs):
                for j in (i % 2, 1 - i % 2):
                    start_cpu = child_cpu()
                    start = time.perf_counter()
                    timings[j].append(runs[j].pair(i))
                    elapsed[j] += time.perf_counter() - start
                    cpu[j] += child_cpu() - start_cpu
            deltas = [sum(b) - sum(a) for a, b in zip(*timings)]
            return dict(before=summarize(args, runs[0], timings[0], elapsed[0], cpu[0]),
                        after=summarize(args, runs[1], timings[1], elapsed[1], cpu[1]),
                        pair_delta_ms=percentiles(deltas), after_faster=sum(d < 0 for d in deltas))

        start_cpu = child_cpu()
        start = time.perf_counter()
        if args.concurrency == 1:
            timings = [run.pair(i) for i in range(args.pairs)]
        else:
            with ThreadPoolExecutor(args.concurrency) as pool:
                timings = list(pool.map(run.pair, range(args.pairs)))
        return summarize(args, run, timings, time.perf_counter() - start, child_cpu() - start_cpu)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument("--compare-root", type=Path,
                        help="interleave serial pairs with a second checkout using the same mode")
    parser.add_argument("--pairs", type=int, default=500)
    parser.add_argument("--warmup", type=int, default=20)
    parser.add_argument("--concurrency", type=int, default=1)
    parser.add_argument("--bytes", type=int, default=0)
    parser.add_argument("--tool", choices=["read_file", "run_command", "model"], default="read_file")
    parser.add_argument("--fast", action="store_true")
    parser.add_argument("--lifecycle", action="store_true",
                        help="cold startup and time to pending menu approval with an automatic test denial")
    opts = parser.parse_args()
    if opts.compare_root and (opts.lifecycle or opts.concurrency != 1):
        parser.error("--compare-root requires serial pairs and no --lifecycle")
    if opts.lifecycle and (opts.tool != "read_file" or opts.bytes or opts.concurrency != 1):
        parser.error("--lifecycle expects the default tool, input size and concurrency")
    if min(opts.pairs, opts.concurrency) < 1 or min(opts.warmup, opts.bytes) < 0:
        parser.error("Expected positive pairs and concurrency, nonnegative warmup and bytes")
    with tempfile.TemporaryDirectory(prefix="sr-agy-", dir="/tmp") as work:
        print(json.dumps(measure(opts, Path(work)), ensure_ascii=False))
