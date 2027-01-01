// What some of the grammars' scanners use without including it, or that Tree-sitter's
// own part of C's library does not have.

#pragma once

#include <wchar.h>

#define static_assert _Static_assert

static inline int isdigit(int c) {
  return c >= '0' && c <= '9';
}
