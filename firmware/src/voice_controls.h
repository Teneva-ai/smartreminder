#pragma once
#include "ui_language.h"
#include "passport_keys.h"

enum class ReplyMode { idle, prepare, recording, review, uploading, result };
// Only an acknowledged final block may unlock the normal detail controls.
// Errors and uncertain sends keep their dedicated message and Back action.
inline ReplyMode voiceReceiptMode(bool finalBlock, bool sent) {
  return finalBlock && sent ? ReplyMode::idle : ReplyMode::result;
}

enum class VoiceAction { none, enter, explain, page, back, record, stop, redo, send, cancel };

struct VoiceControl {
  VoiceAction action;
  const char *caption;
};

// Labels and button handling share the same mapping. A tap can advance only one step.
inline VoiceControl voiceControl(ReplyMode mode, PassportKey key, bool available) {
  using A = VoiceAction;
  if (key == PassportKey::top) {
    if (mode == ReplyMode::idle || mode == ReplyMode::result) return {A::back, uiText("Back", "返回")};
    if (mode != ReplyMode::uploading) return {A::cancel, uiText("Cancel", "取消")};
  } else if (key == PassportKey::middle) {
    if (mode == ReplyMode::idle) return {available ? A::enter : A::explain, uiText("Reply", "回复")};
    if (mode == ReplyMode::review) return {A::send, uiText("Send", "发送")};
  } else if (key == PassportKey::bottom) {
    switch (mode) {
      case ReplyMode::idle: return {A::page, uiText("Page", "下一页")};
      case ReplyMode::prepare: return {A::record, uiText("Record", "录音")};
      case ReplyMode::recording: return {A::stop, uiText("Stop", "停止")};
      case ReplyMode::review: return {A::redo, uiText("Retry", "重录")};
      default: break;
    }
  }
  return {A::none, ""};
}
