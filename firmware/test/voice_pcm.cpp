#include "../src/voice_pcm.h"
#include <cassert>
int main() {
  const int16_t right[] = {0, -200, 0, 200};
  const int16_t left[] = {400, 32767, -200, 32767};
  assert(voiceSlot(right, 2) == 1 && voiceSlot(left, 2) == 0);
  assert(voiceMeter(0) == 0 && voiceMeter(95) == 0);
  assert(voiceMeter(96) == 1 && voiceMeter(192) == 2 && voiceMeter(32768) == 9);
  assert(voiceMuLaw(0) == 255);
  assert(voiceMuLaw(1000) == 206);
  assert(voiceMuLaw(-1000) == 78);
  assert(voiceMuLaw(32767) == 128);
  assert(voiceMuLaw(-32768) == 0);
}
