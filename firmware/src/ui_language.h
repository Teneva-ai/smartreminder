#pragma once

// Shared by the renderer, incoming setup prompts and both button maps.
inline bool &uiEnglish() {
  static bool english = true;
  return english;
}

inline const char *uiText(const char *english, const char *chinese) {
  return uiEnglish() ? english : chinese;
}
