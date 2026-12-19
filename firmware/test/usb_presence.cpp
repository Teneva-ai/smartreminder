#include "../src/usb_presence.h"
#include <cassert>

int main() {
  UsbPresence usb;
  assert(!usb.disconnected(false, 100));
  assert(!usb.disconnected(false, 349));
  assert(!usb.disconnected(true, 350));
  assert(!usb.disconnected(false, 351));
  assert(usb.disconnected(false, 601));
  assert(!usb.disconnected(true, 602));
  assert(!usb.disconnected(false, UINT32_MAX - 200));
  assert(!usb.disconnected(false, 48));
  assert(usb.disconnected(false, 49));

  const char *first = "0123456789abcdef0123456789abcdef";
  const char *second = "0123456789abcdef0123456789abcdee";
  UsbDiscovery discovery;
  assert(!discovery.repeated(first, 100));
  assert(discovery.repeated(first, 600));
  assert(discovery.repeated(first, 6099));
  assert(!discovery.repeated(first, 6100)); // Retries never extend the window.
  assert(!discovery.repeated(second, 6101));
  assert(!discovery.repeated(nullptr, 6102)); // A proof consumes the challenge.
  assert(!discovery.repeated(second, 6103));
  assert(!discovery.repeated("bad", 6104));
  assert(!discovery.repeated(second, 6105));
  discovery = {};
  assert(!discovery.repeated(second, UINT32_MAX - 400));
  assert(discovery.repeated(second, 99));
  assert(!discovery.repeated(second, 5599));
}
