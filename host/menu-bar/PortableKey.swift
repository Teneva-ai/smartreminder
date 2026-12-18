import CommonCrypto
import CryptoKit
import Foundation

// A passphrase is independent of all USB pairings, the comparison code and
// the Hub. The new Mac decrypts the key locally and creates its own session.
enum PortableKey {
    enum Failure: Error { case input, derivation, invalid }

    static func validPassphrase(_ text: String) -> Bool {
        let normalized = text.precomposedStringWithCanonicalMapping
        return normalized.trimmingCharacters(in: .whitespacesAndNewlines).count >= 12 &&
            normalized.utf8.count <= 512 && !normalized.utf8.contains(0)
    }

    private static func derive(_ passphrase: String, salt: Data) throws -> SymmetricKey {
        guard validPassphrase(passphrase), salt.count == 16 else { throw Failure.input }
        let password = passphrase.precomposedStringWithCanonicalMapping
        var bytes = [UInt8](repeating: 0, count: 32)
        defer { _ = bytes.withUnsafeMutableBytes { $0.initializeMemory(as: UInt8.self, repeating: 0) } }
        let status = password.withCString { value in
            salt.withUnsafeBytes { raw in
                CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2), value, password.utf8.count,
                                      raw.bindMemory(to: UInt8.self).baseAddress!, salt.count,
                                      CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), 600_000, &bytes, 32)
            }
        }
        guard status == kCCSuccess else { throw Failure.derivation }
        return SymmetricKey(data: bytes)
    }

    private static func decode(_ hex: String, length: Int) throws -> Data {
        guard hex.utf8.count == length * 2, hex.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) })
        else { throw Failure.invalid }
        let digits = Array(hex.utf8)
        return Data(stride(from: 0, to: digits.count, by: 2).map {
            UInt8(String(decoding: digits[$0...($0 + 1)], as: UTF8.self), radix: 16)!
        })
    }

    private static func context(_ deviceID: String) throws -> Data {
        guard deviceID.utf8.count == 12, deviceID.allSatisfy(\.isHexDigit) else { throw Failure.invalid }
        return Data("smartreminder-hub-key-v1:\(deviceID)".utf8)
    }

    static func seal(_ key: String, deviceID: String, passphrase: String) throws -> String {
        let salt = SymmetricKey(size: .bits128).withUnsafeBytes { Data($0) }
        guard let box = try AES.GCM.seal(decode(key, length: 32), using: derive(passphrase, salt: salt),
                                         authenticating: context(deviceID)).combined else { throw Failure.invalid }
        return (Data([1]) + salt + box).map { String(format: "%02x", $0) }.joined()
    }

    static func open(_ value: String, deviceID: String, passphrase: String) throws -> String {
        let data = try decode(value, length: 77)
        guard data.first == 1 else { throw Failure.invalid }
        let box = try AES.GCM.SealedBox(combined: data.dropFirst(17))
        let key = try AES.GCM.open(box, using: derive(passphrase, salt: data[1..<17]),
                                   authenticating: context(deviceID))
        guard key.count == 32 else { throw Failure.invalid }
        return key.map { String(format: "%02x", $0) }.joined()
    }
}
