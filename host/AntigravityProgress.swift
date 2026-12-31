import Foundation
import Darwin

// Classification only. The daemon applies every timer, language and policy rule.
func identifier(_ value: String, tool: Bool = false) -> Bool {
    !value.isEmpty && value.utf8.count <= (tool ? 256 : 128) && value.utf8.allSatisfy {
        (48...57).contains($0) || (65...90).contains($0) || (97...122).contains($0) ||
        $0 == 45 || $0 == 95 || (tool && ($0 == 46 || $0 == 58))
    }
}

func progress(_ data: Data, _ token: String) -> Data? {
    let events = ["PreInvocation": "beforemodel", "PostInvocation": "aftermodel",
                  "PreToolUse": "pretool", "PostToolUse": "posttool"]
    guard let input = try? JSONSerialization.jsonObject(with: data) as? Object,
          let event = input["hookEventName"] as? String, events[event] == arguments.last,
          let chat = input["conversationId"] as? String, identifier(chat),
          input["error"] == nil || input["error"] is NSNull || input["error"] as? String == "" else { return nil }
    guard input["cwd"] == nil || input["cwd"] is NSNull || input["cwd"] is String else { return nil }
    let cwd = input["cwd"] as? String ?? ""
    let workspace = cwd.isEmpty ? (input["workspacePaths"] as? [String])?.first ?? "" : cwd
    let project = workspace.split(separator: "/").last.map(String.init) ?? ""
    guard project.utf16.count <= 255, !project.utf8.contains(where: { $0 < 32 || $0 == 47 }) else { return nil }
    var frame: Object = ["v": 1, "token": token, "event": event, "sessionId": chat, "project": project]
    if let lang = env["AGENTREMINDER_LANG"], ["zh", "en"].contains(lang) { frame["lang"] = lang }
    if event.hasSuffix("ToolUse") {
        let tools = ["read_file", "write_file", "edit_file", "search_web", "manage_task",
                     "schedule", "read_url_content", "browser_subagent", "invoke_subagent"]
        guard let call = input["toolCall"] as? Object, let name = call["name"] as? String,
              tools.contains(name) || (event == "PostToolUse" && name == "run_command"),
              let id = call["id"] as? String, identifier(id, tool: true) else { return nil }
        frame["tool"] = name
        frame["toolId"] = id
    }
    guard var bytes = try? JSONSerialization.data(withJSONObject: frame), bytes.count < 4096 else { return nil }
    bytes.append(10)
    return bytes
}

@main
enum AntigravityProgress {
    static func main() {
        if arguments == ["--check"] { exit(0) }
        guard arguments.count == 7, Array(arguments[2...5]) == ["hook", "--agent", "antigravity", "--event"] else { exit(2) }
        launch(directory: "antigravity-progress", prefix: "sr-agy-", socketName: "progress.sock",
               audit: "progress", classify: progress)
    }
}
