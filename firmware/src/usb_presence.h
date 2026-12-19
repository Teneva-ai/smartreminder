#pragma once
#include <stdint.h>
#include <string.h>

// Serial data queued during boot can contain several copies of the same
// discovery hello. Keep its pending challenge only until the first proof.
struct UsbDiscovery {
  char nonce[33]{};
  uint32_t since = 0;

  bool repeated(const char *probe, uint32_t now) {
    if (!probe || strlen(probe) != 32) {
      nonce[0] = 0;
      return false;
    }
    if (!strcmp(probe, nonce) && now - since < 6000) return true;
    memcpy(nonce, probe, sizeof(nonce));
    since = now;
    return false;
  }
};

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
