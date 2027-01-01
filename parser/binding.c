// What src/frontend/tree-sitter.js calls in WebAssembly. Each language is a module of
// its own, with all of Tree-sitter in it, and an instance of one has one text, its
// tree, and one query. So there is nothing to link when it is loaded, and nothing for
// it to import.
//
// Places are in bytes here, two to each of JavaScript's characters, and in characters
// there.

#include <stdlib.h>
#include <string.h>
#include <tree_sitter/api.h>

#define EXPORT(name) __attribute__((export_name(#name))) name

const TSLanguage *LANGUAGE(void);

// Memory

// Sizes are powers of two, and what is freed is kept to be used again for the same
// size, as Tree-sitter asks for many of a few sizes. Each has its size before it.
#define PAGE 0x10000
#define MIN_SHIFT 4
#define MAX_SHIFT 31

typedef union Block {
  uint32_t shift;
  union Block *next;
  uint64_t align;
} Block;

extern unsigned char __heap_base;

static Block *freed[MAX_SHIFT + 1];
static uintptr_t used = 0;

void *malloc(size_t size) {
  if (size > ((size_t)1 << MAX_SHIFT) - sizeof(Block)) return NULL;

  uint32_t shift = MIN_SHIFT;
  while (((size_t)1 << shift) < size + sizeof(Block)) shift++;

  Block *block = freed[shift];

  if (block) {
    freed[shift] = block[1].next;
  } else {
    if (!used) used = ((uintptr_t)&__heap_base + 7) & ~(uintptr_t)7;

    uint64_t end = (uint64_t)used + ((uint64_t)1 << shift);
    uint64_t pages = __builtin_wasm_memory_size(0);

    if (end > pages * PAGE) {
      // Some more than is needed, as it is slow to grow.
      uint64_t wanted = (end + PAGE - 1) / PAGE - pages;
      uint64_t extra = pages / 4;

      if (__builtin_wasm_memory_grow(0, wanted + extra) == SIZE_MAX
        && __builtin_wasm_memory_grow(0, wanted) == SIZE_MAX) return NULL;
    }

    block = (Block *)used;
    used = (uintptr_t)end;
  }

  block->shift = shift;

  return block + 1;
}

void free(void *memory) {
  if (!memory) return;

  Block *block = (Block *)memory - 1;
  uint32_t shift = block->shift;
  block[1].next = freed[shift];
  freed[shift] = block;
}

void *calloc(size_t count, size_t size) {
  size_t total;
  if (__builtin_mul_overflow(count, size, &total)) return NULL;

  void *memory = malloc(total);
  if (memory) memset(memory, 0, total);

  return memory;
}

void *realloc(void *memory, size_t size) {
  if (!memory) return malloc(size);

  size_t had = ((size_t)1 << ((Block *)memory - 1)->shift) - sizeof(Block);
  if (size <= had) return memory;

  void *moved = malloc(size);
  if (!moved) return NULL;

  memcpy(moved, memory, had);
  free(memory);

  return moved;
}

void abort(void) {
  __builtin_trap();
}

void *EXPORT(allocate)(size_t size) {
  return malloc(size);
}

void EXPORT(release)(void *memory) {
  free(memory);
}

// The text

static TSParser *parser = NULL;
static TSTree *tree = NULL;

// Tells the tree of a change to the text, before the text is parsed again.
void EXPORT(edit)(
  uint32_t start, uint32_t start_row, uint32_t start_column,
  uint32_t old_end, uint32_t old_row, uint32_t old_column,
  uint32_t new_end, uint32_t new_row, uint32_t new_column
) {
  if (!tree) return;

  TSInputEdit change = {
    .start_byte = start * 2,
    .old_end_byte = old_end * 2,
    .new_end_byte = new_end * 2,
    .start_point = {start_row, start_column * 2},
    .old_end_point = {old_row, old_column * 2},
    .new_end_point = {new_row, new_column * 2},
  };
  ts_tree_edit(tree, &change);
}

// Forgets the text, so that the next is parsed from nothing.
void EXPORT(forget)(void) {
  if (tree) ts_tree_delete(tree);
  tree = NULL;
}

// Whether it could be parsed.
bool EXPORT(parse)(const char *text, uint32_t length) {
  if (!parser) {
    parser = ts_parser_new();
    if (!ts_parser_set_language(parser, LANGUAGE())) return false;
  }

  TSTree *old = tree;
  tree = ts_parser_parse_string_encoding(parser, old, text, length * 2, TSInputEncodingUTF16LE);
  if (old) ts_tree_delete(old);

  return tree != NULL;
}

// The query

static TSQuery *query = NULL;
static TSQueryCursor *cursor = NULL;

// What a function gives besides what it returns.
static uint32_t result[2];

const uint32_t *EXPORT(results)(void) {
  return result;
}

// Whether the query, in UTF-8, is right. If not, gives where it is wrong and how.
bool EXPORT(set_query)(const char *source, uint32_t length) {
  TSQueryError error;
  query = ts_query_new(LANGUAGE(), source, length, &result[0], &error);
  result[1] = error;

  return query != NULL;
}

uint32_t EXPORT(pattern_count)(void) {
  return ts_query_pattern_count(query);
}

uint32_t EXPORT(capture_count)(void) {
  return ts_query_capture_count(query);
}

uint32_t EXPORT(string_count)(void) {
  return ts_query_string_count(query);
}

// These give how long it is, too.
const char *EXPORT(capture_name)(uint32_t id) {
  return ts_query_capture_name_for_id(query, id, &result[0]);
}

const char *EXPORT(string_value)(uint32_t id) {
  return ts_query_string_value_for_id(query, id, &result[0]);
}

// Each step is two numbers: a TSQueryPredicateStepType, and an id.
const TSQueryPredicateStep *EXPORT(predicates)(uint32_t pattern) {
  return ts_query_predicates_for_pattern(query, pattern, &result[0]);
}

void EXPORT(disable_pattern)(uint32_t pattern) {
  ts_query_disable_pattern(query, pattern);
}

// The capture that is next, and whether there was no room for it.
static TSQueryMatch match;
static uint32_t capture_index;
static bool is_waiting = false;

// Starts to look for what the query captures between two places.
void EXPORT(start_captures)(uint32_t start, uint32_t end) {
  if (!cursor) cursor = ts_query_cursor_new();

  is_waiting = false;
  ts_query_cursor_set_byte_range(cursor, start * 2, end * 2);
  ts_query_cursor_exec(cursor, query, ts_tree_root_node(tree));
}

// Writes as many of the captures as there is room for, and gives how much that is, all
// in 32-bit numbers. If it is 0, that is the end, or there was no room even for one,
// and then this gives how much that needs. Each is the pattern, which of its match's
// captures it is, how many those are, and then the name, start and end of each.
uint32_t EXPORT(next_captures)(uint32_t *output, uint32_t room) {
  uint32_t written = 0;
  result[0] = 0;

  while (is_waiting || ts_query_cursor_next_capture(cursor, &match, &capture_index)) {
    uint32_t size = 3 + 3 * match.capture_count;
    is_waiting = written + size > room;

    if (is_waiting) {
      result[0] = size;
      break;
    }

    output[written++] = match.pattern_index;
    output[written++] = capture_index;
    output[written++] = match.capture_count;

    for (uint32_t i = 0; i < match.capture_count; i++) {
      TSNode node = match.captures[i].node;
      output[written++] = match.captures[i].index;
      output[written++] = ts_node_start_byte(node) / 2;
      output[written++] = ts_node_end_byte(node) / 2;
    }
  }

  return written;
}
