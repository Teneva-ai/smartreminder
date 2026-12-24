#include <initializer_list>
#include "../src/voice_controls.h"
#include "../src/wave_input.h"
#include <cassert>
#include <cstring>

int main() {
  assert(uiEnglish());
  uiEnglish() = false;
  using M = ReplyMode;
  using K = PassportKey;
  using A = VoiceAction;
  auto check = [](M mode, K key, A action, const char *label) {
    auto cue = voiceControl(mode, key, true);
    assert(cue.action == action && !strcmp(cue.caption, label));
  };
  for (auto key : {K::top, K::middle, K::bottom}) {
    const auto live = voiceControl(M::idle, key, true);
    const auto readOnly = voiceControl(M::idle, key, false);
    assert(!strcmp(live.caption, readOnly.caption));
    assert(readOnly.action == (key == K::middle ? A::explain : live.action));
  }
  check(M::idle, K::top, A::back, "返回");
  check(M::idle, K::middle, A::enter, "回复");
  check(M::idle, K::bottom, A::page, "下一页");
  check(M::prepare, K::bottom, A::record, "录音");
  check(M::recording, K::bottom, A::stop, "停止");
  check(M::review, K::bottom, A::redo, "重录");
  check(M::review, K::middle, A::send, "发送");
  check(M::result, K::top, A::back, "返回");
  for (auto mode : {M::prepare, M::recording, M::review})
    check(mode, K::top, A::cancel, "取消");
  for (auto mode : {M::prepare, M::recording, M::result})
    check(mode, K::middle, A::none, "");
  check(M::result, K::bottom, A::none, "");
  for (auto key : {K::top, K::middle, K::bottom})
    check(M::uploading, key, A::none, "");
  // The sent hint is still visible when the first deliberate tap arrives.
  const auto sent = voiceReceiptMode(true, true);
  assert(sent == M::idle);
  assert(voiceReceiptMode(false, true) == M::result);
  assert(voiceReceiptMode(true, false) == M::result);
  assert(voiceReceiptMode(false, false) == M::result);
  assert(voiceControl(sent, K::middle, false).action == A::explain);
  for (auto key : {K::top, K::middle, K::bottom}) {
    const auto expected = key == K::top ? A::back : key == K::middle ? A::enter : A::page;
    PassportKeys passport;
    passport.reset();
    assert(passport.poll(595, 0).key == K::released);
    assert(passport.poll(2500, 10).key == K::released);
    assert(passport.poll(2500, 130).key == K::released);
    int mv = key == K::top ? 0 : key == K::middle ? 300 : 595;
    passport.poll(mv, 150);
    passport.poll(mv, 200);
    passport.poll(2500, 240);
    const auto tap = passport.poll(2500, 360);
    assert(!tap.held && tap.talk == TalkGesture::none);
    assert(voiceControl(sent, tap.key, true).action == expected);
    WaveInput wave;
    wave.reset();
    wave.poll(false, 0, false, 0, false);
    wave.touch(WaveInput::center(key), 50, 150);
    wave.releaseTouch(220);
    const auto touch = wave.poll(false, 0, false, 220, false);
    assert(voiceControl(sent, touch.key, true).action == expected);
  }
  uiEnglish() = true;
  check(M::idle, K::middle, A::enter, "Reply");
  check(M::prepare, K::top, A::cancel, "Cancel");
}
