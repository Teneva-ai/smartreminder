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
}
