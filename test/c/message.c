#include "message.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static TestEntry *prv_find(TestMessage *msg, uint32_t key) {
  for (int i = 0; i < msg->count; i++) {
    if (msg->entries[i].key == key) return &msg->entries[i];
  }
  return NULL;
}

static bool prv_get_int(void *context, uint32_t key, int32_t *value) {
  TestEntry *e = prv_find(context, key);
  if (!e || e->is_string) return false;
  *value = e->int_value;
  return true;
}

static const char *prv_get_string(void *context, uint32_t key) {
  TestEntry *e = prv_find(context, key);
  return e && e->is_string ? e->string_value : NULL;
}

void test_message_init(TestMessage *msg) {
  memset(msg, 0, sizeof(*msg));
  msg->face.context = msg;
  msg->face.get_int = prv_get_int;
  msg->face.get_string = prv_get_string;
}

static TestEntry *prv_add(TestMessage *msg, uint32_t key) {
  if (msg->count >= TEST_MESSAGE_MAX) {
    fprintf(stderr, "test message is full\n");
    exit(2);
  }
  TestEntry *e = &msg->entries[msg->count++];
  e->key = key;
  return e;
}

void test_message_int(TestMessage *msg, uint32_t key, int32_t value) {
  TestEntry *e = prv_add(msg, key);
  e->int_value = value;
}

void test_message_string(TestMessage *msg, uint32_t key, const char *value) {
  TestEntry *e = prv_add(msg, key);
  e->is_string = true;
  strncpy(e->string_value, value, sizeof(e->string_value) - 1);
}
