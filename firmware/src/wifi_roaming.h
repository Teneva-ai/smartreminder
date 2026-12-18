#pragma once

#include <stdint.h>

// Persist one complete profile per slot. A failed write must never move the
// on-flash directory ahead of its contents, so derive order from each record.
struct WifiProfiles {
  static constexpr int limit = 4;
  uint32_t order[limit] = {};
  int count() const {
    int n = 0;
    for (auto value : order) if (value) ++n;
    return n;
  }
  int newest(unsigned exclude = 0) const {
    int best = -1;
    for (int i = 0; i < limit; ++i)
      if (order[i] && !(exclude & (1u << i)) && (best < 0 || order[i] > order[best])) best = i;
    return best;
  }
  int destination(int matching) const {
    if (matching >= 0) return matching;
    int oldest = 0;
    for (int i = 1; i < limit; ++i) if (order[i] < order[oldest]) oldest = i;
    return oldest;
  }
  uint32_t nextOrder() const {
    const int last = newest();
    return last < 0 ? 1 : order[last] + 1;
  }
};

// Keep an authenticated service link even if a more recent network appears.
// If the Mac sleeps, make one bounded pass and stay on the original LAN.
struct WifiRoaming {
  int current = -1;
  int preferred = -1;
  int anchor = -1;
  unsigned tried = 0;
  uint32_t since = 0;
  bool joined = false;
  bool resting = false;
  bool cooling = false;

  void restart(int first) {
    *this = WifiRoaming{};
    preferred = first;
  }

  int start(const WifiProfiles &profiles, uint32_t now) {
    if (cooling && now - since < 30000) return -1;
    cooling = false;
    current = preferred >= 0 && profiles.order[preferred] && !(tried & (1u << preferred))
      ? preferred : profiles.newest(tried);
    if (current >= 0) tried |= 1u << current;
    joined = false;
    since = now;
    return current;
  }

  bool advance(const WifiProfiles &profiles, uint32_t now, bool hasIp, bool service, bool enterprise) {
    if (current < 0) return false;
    if (hasIp) {
      if (!joined || service) since = now;
      joined = true;
      if (service) {
        preferred = current;
        anchor = -1;
        tried = 1u << current;
        resting = false;
        return false;
      }
      if (profiles.count() < 2 || now - since < (resting ? 300000u : 45000u)) return false;
      resting = false;
      if (anchor < 0) anchor = current;
    } else {
      if (joined) { since = now; joined = false; }
      if (now - since < (enterprise ? 20000u : 10000u)) return false;
      resting = false;
    }
    if (profiles.newest(tried) < 0) {
      tried = 0;
      if (anchor >= 0) {
        preferred = anchor;
        anchor = -1;
        resting = true;
        if (hasIp && preferred == current) {
          tried = 1u << current;
          since = now;
          return false;
        }
      } else {
        since = now;
        cooling = true;
      }
    }
    current = -1;
    return true;
  }
};

enum class WifiResult { pending, saved, deferred, busy, failed, storage };

// Never count an old association, a DHCP placeholder or an instant link flap.
// Older hosts wait 12 s for wifi-result. New ones advertise a longer budget.
struct WifiTrial {
  uint32_t started = 0;
  uint32_t connectedAt = 0;
  uint32_t budget = 0;
  uint32_t address = 0;

  void start(uint32_t now, bool extended) {
    started = now;
    budget = extended ? 20000 : 9500;
    address = 0;
  }
  WifiResult check(uint32_t now, uint32_t matchedAddress) {
    if (now - started >= budget) return WifiResult::failed;
    if (address != matchedAddress) connectedAt = now;
    address = matchedAddress;
    return address && now - connectedAt >= 1000 ? WifiResult::saved : WifiResult::pending;
  }
};
