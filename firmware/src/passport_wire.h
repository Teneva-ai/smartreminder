#pragma once
#include <Wire.h>

// Only the UI task starts the bus, before polling the gauge or queuing
// audio. A transient failure can be retried on the next poll or cue.
inline bool passportWireReady() {
  static bool ready = false;
  if (!ready) ready = Wire.begin(10, 7, 100000);
  return ready;
}
