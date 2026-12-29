import AppKit
import SwiftUI
import ImageIO

// Parse image references only. Everything else, including code, remains plain
// selectable text. A remote notification must never cause a local file lookup.
enum InboxDetailPart: Equatable {
    case text(String)
    case image(String, String)

    private static let link = try! NSRegularExpression(
        pattern: #"!?\[([^\]\r\n]{0,300})\]\(([^()\r\n]*(?:\([^()\r\n]*\)[^()\r\n]*)*)\)"#)
    private static let extensions = ["png", "jpg", "jpeg", "gif", "heic", "heif", "webp", "tiff", "tif", "avif"]

    static func parse(_ body: String, local: Bool) -> [Self] {
        guard local, body.contains("](") else { return [.text(body)] }
        let source = body as NSString
        var result = [Self]()
        var start = 0, count = 0
        func text(until end: Int) {
            let s = source.substring(with: NSRange(location: start, length: end - start)).trimmingCharacters(in: .newlines)
            if !s.isEmpty { result.append(.text(s)) }
        }
        for match in link.matches(in: body, range: NSRange(location: 0, length: source.length)) {
            if count == 8 { break }
            var path = source.substring(with: match.range(at: 2)).trimmingCharacters(in: .whitespaces)
            if path.hasPrefix("<"), path.hasSuffix(">") { path = String(path.dropFirst().dropLast()) }
            if path.hasPrefix("file:///") { path.removeFirst(7) }
            if path.hasPrefix("~/") { path = NSHomeDirectory() + path.dropFirst() }
            guard path.hasPrefix("/"), !path.hasPrefix("//"), path.utf8.count <= 4096 else { continue }
            path = path.removingPercentEncoding ?? path
            guard extensions.contains((path as NSString).pathExtension.lowercased()),
                  !path.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) }),
                  !(path as NSString).pathComponents.contains("..") else { continue }
            let label = source.substring(with: match.range(at: 1))
            text(until: match.range.location)
            result.append(.image(label.isEmpty ? (path as NSString).lastPathComponent : label, path))
            start = NSMaxRange(match.range)
            count += 1
        }
        if count == 0 { return [.text(body)] }
        text(until: source.length)
        return result
    }

    static func thumbnail(_ path: String) -> CGImage? {
        // Avoid following links into private/system paths, devices or pipes.
        func canonical(_ value: String) -> String {
            value.hasPrefix("/tmp/") || value.hasPrefix("/var/folders/") ? "/private" + value : value
        }
        let file = canonical(path)
        guard [NSHomeDirectory() + "/", "/private/tmp/", canonical(NSTemporaryDirectory())].contains(where: { file.hasPrefix($0) }),
              !(file as NSString).pathComponents.contains(".."), !file.contains("\0") else { return nil }
        let fd = open(file, O_RDONLY | O_CLOEXEC | O_NONBLOCK | O_NOFOLLOW_ANY)
        guard fd >= 0 else { return nil }
        let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        defer { try? handle.close() }
        var st = stat()
        let limit = 32 * 1024 * 1024
        guard fstat(fd, &st) == 0, st.st_uid == getuid(), (st.st_mode & S_IFMT) == S_IFREG,
              st.st_size > 0, st.st_size <= limit, !Task.isCancelled,
              let bytes = try? handle.read(upToCount: limit + 1), bytes.count == st.st_size,
              let source = CGImageSourceCreateWithData(bytes as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
              let type = CGImageSourceGetType(source) as String?,
              ["public.png", "public.jpeg", "public.heic", "public.heif", "com.compuserve.gif",
               "org.webmproject.webp", "public.tiff", "public.avif"].contains(type),
              let info = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [String: Any],
              let width = info[kCGImagePropertyPixelWidth as String] as? Int,
              let height = info[kCGImagePropertyPixelHeight as String] as? Int,
              width > 0, height > 0, width <= 80_000_000 / height, !Task.isCancelled else { return nil }
        return CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 1600,
            kCGImageSourceShouldCacheImmediately: true
        ] as CFDictionary)
    }
}

struct InboxDetail: View {
    let text: String
    let local: Bool
    let english: Bool
    var size: CGFloat = 15

    var body: some View {
        let parts = InboxDetailPart.parse(text, local: local)
        VStack(alignment: .leading, spacing: 14) {
            ForEach(parts.indices, id: \.self) { index in
                switch parts[index] {
                case let .text(value):
                    Text(value).font(.system(size: size)).lineSpacing(5).textSelection(.enabled)
                        .fixedSize(horizontal: false, vertical: true)
                case let .image(caption, path):
                    InboxInlineImage(caption: caption, path: path, english: english).id(path)
                }
            }
        }
    }
}

private struct InboxInlineImage: View {
    let caption: String
    let path: String
    let english: Bool
    @State private var image: CGImage?
    @State private var loading = true
    @State private var enlarged = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let image {
                Button { enlarged = true } label: {
                    Image(decorative: image, scale: 1).resizable().scaledToFit()
                        .frame(maxWidth: min(CGFloat(image.width), 920), maxHeight: 380)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color.secondary.opacity(0.2)))
                }
                .buttonStyle(.plain)
                .help(english ? "Enlarge image" : "放大图片")
                .accessibilityLabel(caption)
                .sheet(isPresented: $enlarged) {
                    VStack(spacing: 14) {
                        HStack {
                            Text(caption).lineLimit(1).font(.headline)
                            Spacer()
                            Button(english ? "Done" : "完成") { enlarged = false }.keyboardShortcut(.cancelAction)
                        }
                        Image(decorative: image, scale: 1).resizable().scaledToFit()
                    }.padding(20).frame(width: min(1020, (NSScreen.main?.visibleFrame.width ?? 1080) * 0.82),
                                        height: min(780, (NSScreen.main?.visibleFrame.height ?? 700) * 0.78))
                }
                Text(caption).font(.callout).foregroundStyle(.secondary).textSelection(.enabled)
            } else if loading {
                ProgressView().controlSize(.small)
            } else {
                Label(caption + (english ? " · Preview unavailable" : " · 无法预览"), systemImage: "photo")
                    .foregroundStyle(.secondary)
                Text(path).font(.caption).foregroundStyle(.secondary).textSelection(.enabled)
            }
        }
        .task(id: path) {
            let file = path
            let task = Task.detached(priority: .userInitiated) { InboxDetailPart.thumbnail(file) }
            let result = await withTaskCancellationHandler(operation: { await task.value }, onCancel: { task.cancel() })
            if !Task.isCancelled {
                image = result
                loading = false
            }
        }
    }
}
