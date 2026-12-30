#pragma once
#include "lab_stream.h"

// Compiled in a staged test project. All real display writes still happen.
class LabDisplay : public BoardDisplay {
public:
  void setBrightness(uint8_t value) {
    BoardDisplay::setBrightness(value);
    LabStream::power(value != 0);
  }

  void draw(int x, int y, int w, int h, uint16_t *pixels) {
    BoardDisplay::draw(x, y, w, h, pixels);
    LabStream::draw(x, y, w, h, pixels, width(), height());
  }

#ifdef AGENTREMINDER_PASSPORT
  int readKeyMillivolts() const {
    int key;
    uint16_t x, y;
    if (!LabStream::sample(key, x, y)) return BoardDisplay::readKeyMillivolts();
    static constexpr int mv[] = {75, 280, 800};
    return key < 0 ? 2400 : mv[key];
  }
#else
  bool getTouch(uint16_t *x, uint16_t *y) {
    int key;
    if (!LabStream::sample(key, *x, *y)) return BoardDisplay::getTouch(x, y);
    return key >= 0;
  }
#endif
};
