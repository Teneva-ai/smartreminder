// Read-only command hooks. Metadata stays in the calling process. The socket
// receives only display fields and never accepts a request to open a file.
import Foundation
import Darwin
import SQLite3
import SystemConfiguration

private enum Fallback: Error { case original }

private func string(_ object: Object, _ keys: String...) throws -> String {
    for key in keys {
        guard let value = object[key], !(value is NSNull) else { continue }
        guard let text = value as? String, !text.utf8.contains(0) else { throw Fallback.original }
        if !text.isEmpty { return text }
    }
    return ""
}

// Match the host's UTF-16 limits. Leave a split surrogate to the original
// JSON encoder rather than changing a character in the preview.
private func clip(_ text: String, _ limit: Int) throws -> String {
    if text.utf16.count <= limit { return text }
    let units = text.utf16.prefix(limit - 1)
    guard let last = units.last, !(0xD800...0xDBFF).contains(last) else { throw Fallback.original }
    return String(decoding: units, as: UTF16.self) + "…"
}

private func displayName(_ title: String) throws -> String {
    if title.isEmpty { return "" }
    // JavaScript \s includes BOM, but not the Unicode next-line character.
    var result = ""
    var space = false
    for c in title.unicodeScalars {
        if c.value == 0xFEFF || (c.properties.isWhitespace && c.value != 0x85) {
            space = !result.isEmpty
        } else {
            if space { result.append(" "); space = false }
            result.unicodeScalars.append(c)
            if result.utf16.count > 100 { break }
        }
    }
    return try clip(result.isEmpty ? " " : result, 100)
}

// Same bounded title sources as transcriptTitle(). Only inspect regular
// files. On unsupported shapes or uncertain reads, replay the original stdin.
private func localFile(_ path: String) throws -> (FileHandle, Int) {
    let fd = open(path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
    guard fd >= 0 else { throw Fallback.original }
    let file = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
    var info = stat()
    guard fstat(fd, &info) == 0, info.st_mode & S_IFMT == S_IFREG else { throw Fallback.original }
    return (file, Int(info.st_size))
}

private func transcriptTitle(_ path: String, _ session: String) throws -> String {
    if path.isEmpty { return "" }
    let parent = (path as NSString).deletingLastPathComponent
    let index = (parent.isEmpty ? "." : parent) + "/sessions-index.json"
    if FileManager.default.fileExists(atPath: index) {
        let (file, size) = try localFile(index)
        if size < 2_000_000 {
            guard let bytes = try file.read(upToCount: size), bytes.count == size,
                  let object = try JSONSerialization.jsonObject(with: bytes) as? Object,
                  let entries = object["entries"] as? [Object] else { throw Fallback.original }
            if let row = entries.first(where: { $0["sessionId"] as? String == session }) {
                let title = try string(row, "customTitle", "summary")
                if !title.isEmpty { return title }
            }
        }
    }
    let (file, size) = try localFile(path)
    var named = "", first = ""
    let slices = size > 32768 ? [(0, 32768), (max(0, size - 65536), min(size, 65536))] : [(0, size)]
    for (start, count) in slices where count > 0 {
        try file.seek(toOffset: UInt64(start))
        guard let bytes = try file.read(upToCount: count), bytes.count == count else { throw Fallback.original }
        for line in bytes.split(separator: 10) {
            guard let row = try? JSONSerialization.jsonObject(with: Data(line)) as? Object else { continue }
            switch row["type"] as? String {
            case "custom-title":
                if let title = row["customTitle"] as? String { named = title }
            case "session_meta":
                let title = try string(row["payload"] as? Object ?? [:], "title")
                if !title.isEmpty { named = title }
            case "user" where first.isEmpty && (row["isMeta"] == nil || row["isMeta"] is NSNull || row["isMeta"] as? Bool == false):
                let content = (row["message"] as? Object)?["content"]
                let text = content as? String ?? (content as? [Object] ?? [])
                    .filter { $0["type"] as? String == "text" }
                    .map { $0["text"] as? String ?? "" }.joined(separator: " ")
                if !text.isEmpty, try !displayName(text).hasPrefix("<") { first = text }
            default: break
            }
        }
    }
    return named.isEmpty ? first : named
}

// Query the calling profile only, read-only, with the same title precedence
// as codexThread(). Unknown schemas and busy databases use the Node fallback.
private func codexThread(_ id: String) throws -> (String, String) {
    guard !id.isEmpty, !id.contains("."), !id.contains(":") else { return ("", "") }
    guard let home = env["CODEX_HOME"] ?? env["HOME"].map({ $0 + "/.codex" }), home.hasPrefix("/") else {
        throw Fallback.original
    }
    if !FileManager.default.fileExists(atPath: home) { return ("", "") }
    let files = try FileManager.default.contentsOfDirectory(atPath: home)
        .filter { $0.hasPrefix("state_") && $0.hasSuffix(".sqlite") }
        .compactMap { name -> (Int, String)? in
            let version = name.dropFirst(6).dropLast(7)
            guard version.allSatisfy({ $0.isASCII && $0.isNumber }), let n = Int(version) else { return nil }
            return (n, name)
        }.sorted { $0.0 > $1.0 }
    for (_, file) in files {
        var info = stat()
        guard lstat(home + "/" + file, &info) == 0, info.st_mode & S_IFMT == S_IFREG else { throw Fallback.original }
        var database: OpaquePointer?
        defer { sqlite3_close(database) }
        guard sqlite3_open_v2(home + "/" + file, &database, SQLITE_OPEN_READONLY, nil) == SQLITE_OK else {
            throw Fallback.original
        }
        for title in ["COALESCE(NULLIF(name, ''), title)", "title"] {
            var stmt: OpaquePointer?
            defer { sqlite3_finalize(stmt) }
            let sql = "SELECT " + title + ", cwd FROM threads WHERE id=? LIMIT 1"
            if sqlite3_prepare_v2(database, sql, -1, &stmt, nil) != SQLITE_OK {
                if title == "title" { throw Fallback.original }
                continue
            }
            let copy = unsafeBitCast(-1, to: sqlite3_destructor_type.self) // SQLITE_TRANSIENT
            guard sqlite3_bind_text(stmt, 1, id, -1, copy) == SQLITE_OK else { throw Fallback.original }
            let status = sqlite3_step(stmt)
            if status == SQLITE_DONE { break }
            guard status == SQLITE_ROW else { throw Fallback.original }
            func column(_ i: Int32) throws -> String {
                if sqlite3_column_type(stmt, i) == SQLITE_NULL { return "" }
                guard sqlite3_column_type(stmt, i) == SQLITE_TEXT, let value = sqlite3_column_text(stmt, i),
                      sqlite3_column_bytes(stmt, i) <= 16000 else { throw Fallback.original }
                let bytes = UnsafeBufferPointer(start: value, count: Int(sqlite3_column_bytes(stmt, i)))
                guard let text = String(bytes: bytes, encoding: .utf8), !text.utf8.contains(0) else { throw Fallback.original }
                return text
            }
            return try (column(0), column(1))
        }
    }
    return ("", "")
}

private func notice(_ data: Data, _ token: String) -> Data? {
    let agent = arguments[4], event = arguments[6]
    do {
        guard !data.contains(0), !data.starts(with: [0xEF, 0xBB, 0xBF]),
              let input = try JSONSerialization.jsonObject(with: data) as? Object else { return nil }
        let nativeEvent = event == "stop" ? "Stop" : "Notification"
        for key in ["hook_event_name", "hookEventName"] where input[key] != nil {
            guard input[key] as? String == nativeEvent else { return nil }
        }
        var session = try string(input, "session_id", "thread_id")
        var title = try string(input, "conversation_title", "session_title", "thread_title", "session_name")
        if agent == "workbuddy" {
            if session.isEmpty { session = try string(input, "sessionId") }
            if title.isEmpty { title = try string(input, "conversationTitle", "sessionTitle") }
        }
        guard session.utf8.count <= 128, session.utf8.allSatisfy({
            (48...57).contains($0) || (65...90).contains($0) || (97...122).contains($0) || [45, 46, 58, 95].contains($0)
        }) else { return nil }
        var cwd = try string(input, "cwd")
        if agent == "codex" && (title.isEmpty || cwd.isEmpty) {
            let (threadTitle, directory) = try codexThread(session)
            if title.isEmpty { title = threadTitle }
            if cwd.isEmpty { cwd = directory }
        }
        if title.isEmpty { title = try transcriptTitle(string(input, "transcript_path"), session) }
        if cwd.isEmpty { cwd = FileManager.default.currentDirectoryPath }
        let project = cwd.utf8.split(separator: 47).last.map { String(decoding: $0, as: UTF8.self) } ?? ""
        guard project.utf16.count <= 255 else { return nil }
        var frame: Object = ["v": 1, "token": token, "agent": agent, "event": event, "sessionId": session,
                             "name": try displayName(title), "project": project, "preview": ""]
        if let lang = env["AGENTREMINDER_LANG"], ["zh", "en"].contains(lang) { frame["lang"] = lang }
        if event == "stop" {
            if let raw = input["stop_hook_active"], !(raw is NSNull) {
                guard let active = raw as? Bool else { return nil }
                frame["active"] = active
            }
            if frame["active"] as? Bool != true {
                frame["preview"] = try clip(string(input, "last_assistant_message"), 400)
            }
        } else {
            let type = try string(input, "notification_type", "matcher")
            guard ["idle_prompt", "agent_needs_input", "elicitation_dialog", "elicitation_url_dialog",
                   "auth_storage_failure", "quota_auto_resume_disabled", "permission_prompt"].contains(type) else { return nil }
            frame["type"] = type
            let heading = try string(input, "title")
            guard heading.utf16.count <= 256 else { return nil }
            frame["title"] = ["permission_prompt", "idle_prompt"].contains(type) ? "" : heading
            if !["permission_prompt", "elicitation_url_dialog"].contains(type) {
                frame["preview"] = try clip(string(input, "message"), 400)
            }
        }
        var bytes = try JSONSerialization.data(withJSONObject: frame)
        guard bytes.count < 4096 else { return nil }
        bytes.append(10)
        return bytes
    } catch { return nil }
}

// A paused integration must not read a transcript or open a database. Return
// control to the original command before touching stdin so that the independent
// Codex desktop setting is evaluated there. The service rechecks at delivery.
private func canReadSession(_ agent: String) -> Bool {
    guard let home = env["AGENTREMINDER_HOME"] ?? env["HOME"].map({ $0 + "/.agentreminder" }) else { return false }
    let path = home + "/config.json"
    if !FileManager.default.fileExists(atPath: path) { return true }
    guard let (file, length) = try? localFile(path), length > 0, length <= 1_048_576,
          let data = try? file.read(upToCount: length), data.count == length,
          let cfg = try? JSONSerialization.jsonObject(with: data) as? Object else { return false }
    return (cfg["agentIntegrations"] as? Object)?[agent] as? Bool != false
}

@main
enum AgentNotices {
    static func main() {
        if arguments == ["--check"] { exit(0) }
        guard arguments.count == 7, arguments[2] == "hook", arguments[3] == "--agent", arguments[5] == "--event" else { exit(2) }
        let agent = arguments[4], event = arguments[6]
        guard (event == "stop" && ["codex", "claude", "dsh", "workbuddy"].contains(agent)) ||
              (event == "notification" && ["claude", "dsh"].contains(agent)) else { replaceWithOriginal() }
        launch(directory: "agent-notices", prefix: "sr-msg-", socketName: "notice.sock", audit: "notice",
               matches: { descriptor in
                   // A Mac rename requires the exact current host used by the original command.
                   guard let host = SCDynamicStoreCopyLocalHostName(nil) as String? else { return false }
                   return descriptor["localHost"] as? String == host && canReadSession(agent)
               }, classify: notice)
    }
}
