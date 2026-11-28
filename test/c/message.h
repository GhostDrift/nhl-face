#pragma once
// A phone message built in a test, read through FaceMessage as the watch reads its
// dictionary.

#include <stdbool.h>
#include <stdint.h>

#include "face_data.h"

#define TEST_MESSAGE_MAX 64

typedef struct {
  uint32_t key;
  bool is_string;
  int32_t int_value;
  char string_value[128];
} TestEntry;

typedef struct {
  int count;
  TestEntry entries[TEST_MESSAGE_MAX];
  FaceMessage face;
} TestMessage;

// Starts msg empty, readable as msg->face.
void test_message_init(TestMessage *msg);
void test_message_int(TestMessage *msg, uint32_t key, int32_t value);
void test_message_string(TestMessage *msg, uint32_t key, const char *value);
