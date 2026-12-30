import AVFoundation
import Speech
import SwiftUI

// The Mac microphone fills a draft. It never calls the reply API or changes
// voice consent for a paired board. Each capture belongs to one selection.
@MainActor
final class InboxDictation: ObservableObject {
    enum State { case idle, authorizing, listening, finishing }
    enum Issue {
        case permission, offline, microphone, noSpeech
        func message(english: Bool) -> String {
            switch self {
            case .permission:
                return english ? "Allow Microphone and Speech Recognition in Privacy & Security, or type a reply."
                               : "请在“隐私与安全性”中允许麦克风和语音识别，或直接输入文字。"
            case .offline:
                return english ? "On-device speech recognition is unavailable. Use macOS Dictation or type a reply."
                               : "本机语音识别不可用。可使用 macOS 听写或直接输入文字。"
            case .microphone:
                return english ? "Microphone unavailable. Check Sound settings." : "麦克风不可用，请检查声音设置。"
            case .noSpeech:
                return english ? "No speech detected. Try again or type a reply." : "未识别到语音。请重试或直接输入文字。"
            }
        }
    }

    @Published private(set) var state = State.idle
    @Published private(set) var issue: Issue?
    private var session: UUID?
    private var engine: AVAudioEngine?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var recognizer: SFSpeechRecognizer?
    private var task: SFSpeechRecognitionTask?
    private var timer: Task<Void, Never>?
    private var receivedText = false
    var active: Bool { state != .idle }

    static func draft(prefix: String, speech: String, english: Bool) -> String {
        guard !speech.isEmpty else { return prefix }
        let separator = english && prefix.last?.isWhitespace == false ? " " : ""
        return prefix + separator + speech
    }

    func start(english: Bool, prefix: String, update: @escaping (String) -> Void) {
        guard !active else { return }
        let id = UUID()
        session = id
        issue = nil
        receivedText = false
        state = .authorizing
        Task { [weak self] in
            guard let self, self.session == id else { return }
            let locale = Locale(identifier: english ? "en-US" : "zh-CN")
            guard let recognizer = SFSpeechRecognizer(locale: locale), recognizer.supportsOnDeviceRecognition
            else { return self.end(.offline) }
            let permitted = await AVCaptureDevice.requestAccess(for: .audio)
            guard self.session == id else { return }
            guard permitted else { return self.end(.permission) }
            let allowed = await withCheckedContinuation { continuation in
                SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0 == .authorized) }
            }
            guard self.session == id else { return }
            guard allowed else { return self.end(.permission) }
            guard recognizer.isAvailable else { return self.end(.offline) }
            let engine = AVAudioEngine()
            let input = engine.inputNode
            let format = input.outputFormat(forBus: 0)
            guard format.channelCount > 0, format.sampleRate > 0 else { return self.end(.microphone) }
            let request = SFSpeechAudioBufferRecognitionRequest()
            request.requiresOnDeviceRecognition = true
            request.shouldReportPartialResults = true
            request.addsPunctuation = true
            self.engine = engine
            self.request = request
            self.recognizer = recognizer
            Self.capture(input, format: format, request: request)
            self.task = recognizer.recognitionTask(with: request) { [weak self] result, error in
                let speech = result?.bestTranscription.formattedString ?? ""
                let done = result?.isFinal == true || error != nil
                Task { @MainActor in
                    guard let self, self.session == id else { return }
                    if !speech.isEmpty {
                        self.receivedText = true
                        update(Self.draft(prefix: prefix, speech: speech, english: english))
                    }
                    if done { self.end(self.receivedText ? nil : .noSpeech) }
                }
            }
            do {
                engine.prepare()
                try engine.start()
                state = .listening
                timer = Task { [weak self] in
                    try? await Task.sleep(nanoseconds: 55_000_000_000)
                    if !Task.isCancelled { self?.finish() }
                }
            } catch { self.end(.microphone) }
        }
    }

    // The input node invokes its tap on the audio thread.
    private nonisolated static func capture(_ input: AVAudioInputNode, format: AVAudioFormat,
                                            request: SFSpeechAudioBufferRecognitionRequest) {
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in request.append(buffer) }
    }

    private func stopInput() {
        timer?.cancel()
        timer = nil
        engine?.stop()
        engine?.inputNode.removeTap(onBus: 0)
        engine = nil
        request?.endAudio()
        request = nil
    }

    func finish() {
        guard state == .listening else { return cancel() }
        state = .finishing
        stopInput()
        timer = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            if !Task.isCancelled, let self { self.end(self.receivedText ? nil : .noSpeech) }
        }
    }

    func cancel() { if active || issue != nil { end(nil) } }

    private func end(_ problem: Issue?) {
        session = nil
        stopInput()
        task?.cancel()
        task = nil
        recognizer = nil
        state = .idle
        issue = problem
    }
}
