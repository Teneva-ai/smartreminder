#include <initializer_list>
#include "../src/voice_controls.h"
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
  uiEnglish() = true;
  check(M::idle, K::middle, A::enter, "Reply");
  check(M::prepare, K::top, A::cancel, "Cancel");
}
