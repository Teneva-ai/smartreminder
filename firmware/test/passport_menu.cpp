#include "../src/passport_menu.h"
#include "../src/wave_input.h"
#include <cassert>
#include <initializer_list>
#include <cstring>

int main() {
  assert(uiEnglish());
  uiEnglish() = false;
  using A = MenuAction;
  using K = PassportKey;
  using M = PassportMenu;
  using S = PassportSetting;
  const auto check = [](M menu, K key, A action, const char *caption, bool showDetails = true) {
    const auto control = menuControl(menu, key, 2, showDetails);
    assert(control.action == action && !strcmp(control.caption, caption));
  };
  check(M::home, K::top, A::none, "");
  check(M::home, K::middle, A::settings, "设置");
  check(M::home, K::bottom, A::notifications, "通知");
  const auto empty = menuControl(M::home, K::bottom, 0, true);
  assert(empty.action == A::none && !strcmp(empty.caption, "通知"));
  for (bool details : {true, false}) {
    check(M::cards, K::top, A::back, "返回", details);
    check(M::cards, K::middle, details ? A::detail : A::none, details ? "详情" : "", details);
    check(M::cards, K::bottom, A::cycle, "下一条", details);
    const auto single = menuControl(M::cards, K::bottom, 1, details);
    assert(single.action == A::none && !strcmp(single.caption, "下一条"));
  }
  assert(scrollHold(false).key == K::bottom && !strcmp(scrollHold(false).caption, "长按下键滚动"));
  assert(scrollHold(true).key == K::bottom && !strcmp(scrollHold(true).caption, "长按右键滚动"));
  assert(nextCard(0, 1) == 0 && nextCard(1, 3) == 2 && nextCard(2, 3) == 0);
  check(M::settings, K::top, A::back, "返回");
  check(M::settings, K::middle, A::adjust, "调整");
  check(M::settings, K::bottom, A::nextSetting, "下一条");
  assert(!strcmp(settingActionText(S::wifiSync, false), "同步"));
  assert(!*settingActionText(S::wifiJoin, false));
  assert(!strcmp(settingActionText(S::wifiJoin, true), "重试"));
  assert(!strcmp(settingActionText(S::bluetooth, false), "调整"));
  assert(!strcmp(settingActionText(S::scrollSpeed, false), "调整"));
  assert(!strcmp(settingActionText(S::mac, false), "切换"));
  assert(!strcmp(settingActionText(S::forget, false), "查看"));
  S selected = S::volume;
  for (auto next : {S::font, S::orientation, S::details, S::scrollSpeed, S::screenTimeout, S::language, S::wifiMode, S::wifiSync, S::wifiJoin, S::bluetooth, S::mac, S::forget, S::volume}) {
    selected = nextSetting(selected);
    assert(selected == next);
    assert(settingStart(selected) <= unsigned(selected) && unsigned(selected) < settingStart(selected) + 5);
    assert(settingStart(selected) + 5 <= settingCount);
  }
  uiEnglish() = true;
  assert(!strcmp(settingActionText(S::scrollSpeed, false), "Adjust"));
  assert(!strcmp(settingActionText(S::wifiSync, false), "Sync"));
  assert(!*settingActionText(S::wifiJoin, false));
  assert(!strcmp(settingActionText(S::wifiJoin, true), "Retry"));
  assert(!strcmp(settingActionText(S::wifiMode, false), "Adjust"));
  assert(!strcmp(settingActionText(S::mac, false), "Switch"));
  assert(!strcmp(settingActionText(S::forget, false), "Review"));
  check(M::home, K::middle, A::settings, "Settings");
  check(M::settings, K::middle, A::adjust, "Adjust");
  check(M::settings, K::bottom, A::nextSetting, "Next");
  check(M::questionPreview, K::middle, A::openOptions, "Details", false);
  check(M::picker, K::top, A::closeOptions, "Back");
  check(M::picker, K::middle, A::confirmChoice, "Confirm");
  check(M::picker, K::bottom, A::nextChoice, "Next");
  check(M::approval, K::middle, A::allow, "Allow");
  check(M::approval, K::bottom, A::handoff, "To Mac");
  uiEnglish() = false;
  assert(screenSeconds(0) == 30 && screenSeconds(255) == 30);
  assert(screenSeconds(15) == 15 && screenSeconds(30) == 30 && screenSeconds(60) == 60);
  assert(nextScreenSeconds(15) == 30 && nextScreenSeconds(30) == 60 && nextScreenSeconds(60) == 15);
  check(M::approval, K::middle, A::allow, "同意", false);
  check(M::approval, K::top, A::deny, "拒绝");
  check(M::approval, K::middle, A::allow, "同意");
  check(M::approval, K::bottom, A::handoff, "回电脑");
  check(M::questionPreview, K::top, A::handoff, "回电脑");
  check(M::questionPreview, K::middle, A::openOptions, "详情", false);
  check(M::questionPreview, K::bottom, A::page, "翻页");
  check(M::picker, K::top, A::closeOptions, "返回");
  assert(!strcmp(questionHint(true, false), "右键切换 中键确认"));
  assert(!strcmp(questionHint(false, false), "下键切换 中键确认"));
  assert(!strcmp(questionHint(false, true), "中键进入语音"));
  check(M::picker, K::middle, A::confirmChoice, "确认");
  check(M::picker, K::bottom, A::nextChoice, "下一条");
  assert(!strcmp(customAnswerText(), "自行撰写回复"));
  for (bool details : {false, true}) for (bool offered : {false, true}) for (bool stream : {false, true}) {
    const bool voice = questionVoiceAllowed(details, offered, stream);
    QuestionCursor q;
    check(q.screen(), K::middle, A::openOptions, "详情", details);
    q.inDetails = true;
    q.next(2, voice);
    assert(q.index == 1);
    q.next(2, voice);
    if (details && offered && stream) assert(q.custom(2, voice));
    else assert(q.index == 0 && !q.custom(2, voice));
  }
  for (unsigned count : {2U, 4U, 16U}) for (bool voice : {true, false}) {
    QuestionCursor cursor;
    assert(cursor.screen() == M::questionPreview);
    cursor.next(count, voice);
    assert(cursor.index == 0);
    cursor.inDetails = true;
    assert(cursor.screen() == M::picker);
    for (unsigned i = 0; i < count; ++i) {
      assert(cursor.index == i && !cursor.custom(count, voice));
      // Reopen every numbered answer, including the third option on a four-choice card.
      check(cursor.screen(), K::top, A::closeOptions, "返回");
      cursor.inDetails = false;
      check(cursor.screen(), K::bottom, A::page, "翻页");
      cursor.next(count, voice);  // Even a stray Next cannot change the preview's selection.
      check(cursor.screen(), K::middle, A::openOptions, "详情");
      cursor.inDetails = true;
      assert(cursor.index == i && !cursor.custom(count, voice));
      check(cursor.screen(), K::middle, A::confirmChoice, "确认");
      const QuestionCursor incoming;
      assert(incoming.index == 0 && incoming.screen() == M::questionPreview);
      cursor.next(count, voice);
    }
    if (voice) {
      assert(cursor.custom(count, true));
      cursor.inDetails = false;
      assert(!cursor.custom(count, true));
      check(cursor.screen(), K::middle, A::openOptions, "详情");
      cursor.inDetails = true;
      assert(cursor.custom(count, true));
      cursor.next(count, true);
    }
    assert(!cursor.index);
  }
  // A single middle tap opens Details. Its release must never confirm option 1.
  for (bool touch : {false, true}) {
    QuestionCursor cursor;
    PassportKeys keys;
    PickerInput input;
    WaveInput wave;
    unsigned opens = 0, confirmations = 0;
    for (unsigned t = 0; t < 950; t += 10) {
      const bool down = (t >= 180 && t < 280) || (t >= 700 && t < 800);
      PassportKey key;
      if (touch) {
        if (down) wave.touch(240, 50, t);
        else wave.releaseTouch(t);
        key = wave.poll(false, 0, false, t, false, true).key;
      } else {
        key = input.take(keys, down ? 300 : 2500, t).key;
      }
      const auto action = menuControl(cursor.screen(), key, 0, false).action;
      if (action == A::openOptions) {
        ++opens;
        cursor.inDetails = true;
        keys.reset();
        input.reset();
        wave.reset();
      } else if (action == A::confirmChoice) {
        assert(t >= 800);
        ++confirmations;
      } else assert(action == A::none);
    }
    assert(opens == 1 && confirmations == 1);
  }
  check(M::choices, K::top, A::deny, "第一项");
  check(M::choices, K::middle, A::allow, "第二项");
  check(M::choices, K::bottom, A::handoff, "回电脑");
  check(M::question, K::top, A::up, "向上");
  check(M::question, K::middle, A::down, "向下");
  check(M::question, K::bottom, A::handoff, "回电脑");
}
