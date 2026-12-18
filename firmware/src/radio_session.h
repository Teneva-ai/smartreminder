#pragma once
#include <stdint.h>
#include <stddef.h>

// v1 is unchanged on the wire. Only the first authenticated frame may select
// a remembered Mac. Both radios then use that slot's fixed directional keys.
class RadioSession {
  uint8_t host[16]{}, device[16]{}, tx[32]{}, rx[32]{};
  uint64_t sent = 0, received = 0;
  uint8_t channel = 0;
  bool derive(const uint8_t *key, const char *direction, uint8_t *out);
  bool decrypt(const uint8_t *bytes, size_t length, uint8_t *plain);
public:
  const uint8_t *begin(uint8_t transport, const uint8_t *nonce);
  bool open(const uint8_t *bytes, size_t size, uint8_t *plain);
  bool seal(const char *line, size_t length, uint8_t *bytes);
};
