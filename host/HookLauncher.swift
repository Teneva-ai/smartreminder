// Optional macOS launcher. The original Hook argv follows argv[0]. Nothing
// from stdin is written to disk or passed on a process command line.
import Foundation
import Darwin

typealias Object = [String: Any]
let arguments = Array(CommandLine.arguments.dropFirst())
let env = ProcessInfo.processInfo.environment
let maxInput = 512 * 1024
let stdinFile = FileHandle.standardInput

func owned(_ path: String, _ type: mode_t) -> Bool {
    var info = stat()
    return lstat(path, &info) == 0 && info.st_mode & S_IFMT == type &&
        info.st_uid == getuid() && info.st_mode & 0o077 == 0
}

private func endpoint(_ directory: String, _ prefix: String, _ socketName: String,
                      _ matches: (Object) -> Bool) -> (String, String)? {
    guard let home = env["AGENTREMINDER_HOME"] ?? env["HOME"].map({ $0 + "/.agentreminder" }) else { return nil }
    let dir = home + "/" + directory
    let path = dir + "/session.json"
    guard dir + "/launcher" == CommandLine.arguments[0], owned(dir, S_IFDIR), owned(path, S_IFREG),
          let file = FileHandle(forReadingAtPath: path) else { return nil }
    defer { try? file.close() }
    guard let data = try? file.read(upToCount: 1024),
          let descriptor = try? JSONSerialization.jsonObject(with: data) as? Object,
          descriptor["v"] as? Int == 1, matches(descriptor),
          let token = descriptor["token"] as? String, token.utf8.count == 48,
          let socket = descriptor["socket"] as? String, socket.hasPrefix("/tmp/" + prefix),
          socket.hasSuffix("/" + socketName), !socket.contains("\0"), !socket.contains(".."),
          owned((socket as NSString).deletingLastPathComponent, S_IFDIR), owned(socket, S_IFSOCK) else { return nil }
    return (socket, token)
}

// Return false only before a complete frame is sent, or after an explicit
// rejection. An absent/late acknowledgement cannot authorize a second send.
private func submit(_ bytes: Data, _ path: String, _ audit: String) -> Bool {
    let fd = socket(AF_UNIX, SOCK_STREAM, 0)
    guard fd >= 0 else { return false }
    defer { close(fd) }
    var address = sockaddr_un()
    address.sun_family = sa_family_t(AF_UNIX)
    address.sun_len = UInt8(MemoryLayout<sockaddr_un>.size)
    let name = Array(path.utf8) + [0]
    guard name.count <= MemoryLayout.size(ofValue: address.sun_path) else { return false }
    withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: name) }
    var one: Int32 = 1
    guard setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &one, socklen_t(MemoryLayout.size(ofValue: one))) == 0,
          fcntl(fd, F_SETFL, O_NONBLOCK) == 0 else { return false }
    let connected = withUnsafePointer(to: &address) { pointer in
        pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
            connect(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size))
        }
    }
    var uid: uid_t = 0, gid: gid_t = 0
    guard connected == 0, getpeereid(fd, &uid, &gid) == 0, uid == getuid() else { return false }
    let sent = bytes.withUnsafeBytes { send(fd, $0.baseAddress, $0.count, 0) }
    guard sent == bytes.count else { return false }
    var ready = pollfd(fd: fd, events: Int16(POLLIN), revents: 0)
    var answer: UInt8 = 0
    if poll(&ready, 1, 50) == 1 && read(fd, &answer, 1) == 1 {
        if answer == 75 { return true } // K, accepted
        if answer == 76 { return false } // L, explicitly declined
    }
    if env["AGENTREMINDER_" + audit.uppercased() + "_AUDIT"] == "1" {
        FileHandle.standardError.write(Data("unconfirmed \(audit)\n".utf8))
    }
    return true
}

func replaceWithOriginal() -> Never {
    let argv = CommandLine.unsafeArgv.advanced(by: 1)
    execv(argv[0]!, argv)
    exit(1)
}

func legacy(_ prefix: Data, complete: Bool = false) -> Never {
    // For ordinary callbacks replace the launcher itself, so cancellation
    // reaches the exact process holding a pending command review.
    if complete && prefix.count <= 8192 {
        var ends = [Int32](repeating: -1, count: 2)
        if Darwin.pipe(&ends) == 0 {
            let ready = fcntl(ends[1], F_SETFL, O_NONBLOCK) == 0 &&
                prefix.withUnsafeBytes { write(ends[1], $0.baseAddress, $0.count) } == prefix.count
            close(ends[1])
            let copied = ready && dup2(ends[0], STDIN_FILENO) >= 0
            close(ends[0])
            if copied { replaceWithOriginal() }
        }
    }
    // Forward the unmodified prefix and any unread suffix exactly once. The
    // original Node process still owns review, stdout and all return values.
    let task = Process()
    task.executableURL = URL(fileURLWithPath: arguments[0])
    task.arguments = Array(arguments.dropFirst())
    let pipe = Pipe()
    task.standardInput = pipe
    let signals = [SIGINT, SIGTERM, SIGHUP].map { number -> DispatchSourceSignal in
        signal(number, SIG_IGN)
        let source = DispatchSource.makeSignalSource(signal: number, queue: .global())
        source.setEventHandler { if task.isRunning { kill(task.processIdentifier, number) } }
        source.resume()
        return source
    }
    // Process.waitUntilExit() pumps a run loop, which can add a full poll
    // interval to each large fallback. Wake immediately on child termination.
    let done = DispatchSemaphore(value: 0)
    task.terminationHandler = { _ in done.signal() }
    do { try task.run() } catch { exit(1) }
    signal(SIGPIPE, SIG_IGN)
    let writer = pipe.fileHandleForWriting
    do {
        try writer.write(contentsOf: prefix)
        while let chunk = try stdinFile.read(upToCount: 65536), !chunk.isEmpty { try writer.write(contentsOf: chunk) }
    } catch { /* The original command may already have exited. */ }
    try? writer.close()
    done.wait()
    for source in signals { source.cancel() }
    exit(task.terminationStatus)
}

func launch(directory: String, prefix: String, socketName: String, audit: String,
            matches: (Object) -> Bool = { _ in true },
            classify: (Data, String) -> Data?) {
    guard let (path, token) = endpoint(directory, prefix, socketName, matches) else { replaceWithOriginal() }
    var data = Data()
    do {
        while let chunk = try stdinFile.read(upToCount: 65536), !chunk.isEmpty {
            data.append(chunk)
            if data.count > maxInput { legacy(data) }
        }
    } catch { legacy(data) }
    guard let bytes = classify(data, token), submit(bytes, path, audit) else { legacy(data, complete: true) }
}
