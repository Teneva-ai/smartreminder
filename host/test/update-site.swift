// Consume an isolated Pages build with the menu's real manifest and repair code.
import Foundation

@main struct UpdateSiteTest {
    @MainActor static func main() async throws {
        let root = URL(fileURLWithPath: CommandLine.arguments[1])
        let key = try Data(contentsOf: root.appendingPathComponent("test-public-key"))
        let site = root.appendingPathComponent("v1")
        let installed = CommandLine.arguments.count > 3 ? CommandLine.arguments[3] : "0.5.46"
        let release = try await UpdateCheck.query(installed: installed, key: key) { repo, path, _ in
            precondition(repo.url(path).absoluteString == "https://updates.teneva.ai/v1/" + path)
            return try Data(contentsOf: site.appendingPathComponent(path))
        }
        precondition(release.version == "0.6.18" && release.chunks.count > 1)
        let source = URL(fileURLWithPath: CommandLine.arguments[2])
        let installer = try Data(contentsOf: source.appendingPathComponent("install.sh"))
        precondition(release.installer == installer)
        for board in FirmwareBoard.allCases {
            let path = "firmware/release/\(board.folder)/SHA256SUMS"
            let manifest = try Data(contentsOf: source.appendingPathComponent(path))
            let package = try FirmwarePackage(board: board, root: root.appendingPathComponent("repair"), manifest: manifest)
            try await package.restore { file in
                try Data(contentsOf: site.appendingPathComponent("releases/\(release.revision)/\(file)"))
            }
            precondition(package.ready)
        }
        print(release.arguments.joined(separator: " "))
    }
}
