#include <cassert>
#include "../src/passport_radio.h"
int main() {
  PassportRadio radio;
  assert(!radio.wifiNeeded(7999, false, false));
  assert(radio.wifiNeeded(8000, false, false));
  assert(radio.wifiNeeded(9000, true, true));
  assert(radio.wifiNeeded(10999, true, true));
  assert(!radio.wifiNeeded(11000, true, true));
  assert(!radio.wifiNeeded(15000, false, false));
  assert(!radio.wifiNeeded(19000, true, false));
  assert(!radio.wifiNeeded(0xfffffff0u, false, false));
  assert(!radio.wifiNeeded(7983, false, false));
  assert(radio.wifiNeeded(7984, false, false));
}
