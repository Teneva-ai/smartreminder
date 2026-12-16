#pragma once
#include <stdint.h>

// The C3 SOF detector can briefly report unplugged during a live serial session.
struct UsbPresence {
  bool missing = false;
  uint32_t since = 0;

  bool disconnected(bool plugged, uint32_t now) {
    if (plugged) missing = false;
    else if (!missing) {
      missing = true;
      since = now;
    }
    return missing && now - since >= 250;
  }
};
