import Foundation

@main
struct PortableKeyTest {
    static func main() throws {
        let key = String(repeating: "ab", count: 32)
        let id = "00112233ABCD"
        let pass = "home and office"
        // Interop vector generated independently with Node's pbkdf2Sync and
        // AES-256-GCM, a fixed 16-byte salt and a fixed 12-byte test nonce.
        let fixture = "0147474747474747474747474747474747343434343434343434343434d0d459f0aac4cfcebb091e1afd5180bd9932ca05d2f2d2806be9a5fdc671a1d859fefbf522a3aae4791a7c471b56b23b"
        let opened = try PortableKey.open(fixture, deviceID: id, passphrase: pass)
        precondition(opened == key)
        let a = try PortableKey.seal(key, deviceID: id, passphrase: pass)
        let b = try PortableKey.seal(key, deviceID: id, passphrase: pass)
        precondition(a.count == 154 && a.hasPrefix("01") && !a.contains(key))
        precondition(a.prefix(34) != b.prefix(34) && a != b)
        precondition((try? PortableKey.open(a, deviceID: id, passphrase: pass)) == key)
        precondition((try? PortableKey.open(a, deviceID: "00112233ABCE", passphrase: pass)) == nil)
        precondition((try? PortableKey.open(a, deviceID: id, passphrase: pass + "!")) == nil)
        for bad in ["", String(a.dropLast(2)), "02" + a.dropFirst(2), a + "00", a.uppercased(),
                    String(fixture.dropLast()) + "c", "01" + String(repeating: "ff", count: 76)] {
            precondition((try? PortableKey.open(bad, deviceID: id, passphrase: pass)) == nil)
        }
        let unicode = "在家办公的独立口令 Café"
        let normalized = try PortableKey.seal(key, deviceID: id, passphrase: unicode)
        precondition((try? PortableKey.open(normalized, deviceID: id,
                                            passphrase: unicode.decomposedStringWithCanonicalMapping)) == key)
        for bad in ["short", "  12345678901 ", pass + "\0", String(repeating: "龙", count: 171)] {
            precondition(!PortableKey.validPassphrase(bad))
            precondition((try? PortableKey.seal(key, deviceID: id, passphrase: bad)) == nil)
        }
        precondition((try? PortableKey.seal("bad", deviceID: id, passphrase: pass)) == nil)
        precondition((try? PortableKey.seal(key, deviceID: "x", passphrase: pass)) == nil)
        print("Portable Hub key round trip, independent vector, device binding and tamper checks passed")
    }
}
