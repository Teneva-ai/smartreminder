#include "../src/voice_stream.h"
#include <cassert>
#include <cmath>
#include <cstdio>
#include <vector>

int main(int argc, char **argv) {
  SpeechBuffer queue;
  SpeechEncoder encoder;
  const unsigned capacity = 8192;
  std::vector<uint8_t> ring(capacity), output;
  uint8_t low = 0;
  for (unsigned i = 0; i < 2 * speechLimit; ++i) {
    const int sample = int(12000 * std::sin(6.283185307179586 * (i % 8000) * 440 / 8000));
    const auto code = encoder.encode(sample);
    assert(code < 16 && encoder.index >= 0 && encoder.index < 89);
    if (!(i & 1)) { low = code; continue; }
    const unsigned count = (i + 1) / 2;
    assert(queue.room(count, capacity));
    ring[(count - 1) % capacity] = low | (code << 4);
    queue.produced = count;
    if (count - queue.consumed > speechChunk) {
      const auto start = ring.begin() + (queue.consumed % capacity);
      output.insert(output.end(), start, start + speechChunk);
      queue.consumed += speechChunk;
    }
  }
  const auto start = ring.begin() + (queue.consumed % capacity);
  output.insert(output.end(), start, start + (queue.produced - queue.consumed));
  assert(!queue.failed && output.size() == 120000);
  queue.reset();
  assert(queue.room(capacity, capacity) && !queue.room(capacity + 1, capacity) && queue.failed);
  if (argc == 2) {
    FILE *f = fopen(argv[1], "wb");
    assert(f && fwrite(output.data(), 1, output.size(), f) == output.size());
    fclose(f);
  }
}
