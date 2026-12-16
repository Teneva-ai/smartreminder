#pragma once
#include "passport_keys.h"

enum class ReplyMode { idle, prepare, recording, review, uploading, result };
enum class VoiceAction { none, enter, explain, page, back, record, stop, redo, send, cancel };

struct VoiceControl {
  VoiceAction action;
  const char *caption;
};

// Labels and button handling share the same mapping. A tap can advance only one step.
inline VoiceControl voiceControl(ReplyMode mode, PassportKey key, bool available) {
  using A = VoiceAction;
  if (key == PassportKey::top) {
    if (mode == ReplyMode::idle || mode == ReplyMode::result) return {A::back, "返回"};
    if (mode != ReplyMode::uploading) return {A::cancel, "取消"};
  } else if (key == PassportKey::middle) {
    if (mode == ReplyMode::idle) return {available ? A::enter : A::explain, "回复"};
    if (mode == ReplyMode::review) return {A::send, "发送"};
  } else if (key == PassportKey::bottom) {
    switch (mode) {
      case ReplyMode::idle: return {A::page, "下一页"};
      case ReplyMode::prepare: return {A::record, "录音"};
      case ReplyMode::recording: return {A::stop, "停止"};
      case ReplyMode::review: return {A::redo, "重录"};
      default: break;
    }
  }
  return {A::none, ""};
}
