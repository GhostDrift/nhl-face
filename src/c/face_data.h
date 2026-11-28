#pragma once
// What the face shows, kept from the phone's messages, and what each message tells
// the watch to do. Free of the Pebble SDK, so the tests build and run this same code
// on the computer (test/c/).

#include <stdbool.h>
#include <stdint.h>

// Values the phone sends, as src/pkjs/watch-message.js has them.
enum { STATE_NONE = 0, STATE_NEXT = 1, STATE_LIVE = 2, STATE_FINAL = 3 };
enum { BUZZ_PERIOD = 1, BUZZ_FINAL = 2 };
enum { GOAL_MINE = 1, GOAL_OPP = 2 };

// The saved FaceData's layout; a saved face of another version is reset.
#define DATA_VERSION 8
// How long the goal banner covers the NHL block, unless the phone says otherwise.
#define GOAL_BANNER_SECS 30

// Everything the phone sends us; persisted so the face draws instantly on launch.
typedef struct {
  uint8_t version;
  char team_name[20];
  char team_abbrev[4];
  int32_t primary;
  int32_t secondary;
  int32_t tertiary;
  int32_t text;
  int32_t text2;
  int32_t label;
  // The stat bubbles: labels and values.
  char record_label[12];
  char record[16];
  char points_label[8];
  char points[6];
  char div_name[10];
  char div_rank[8];
  char league_label[8];
  char league_rank[8];
  int32_t game_state;
  int32_t game_start;
  char opp[6];
  int32_t home;
  char line1[24];
  char line2[32];
  // Shots on goal during a live game.
  char away_shots[4];
  char home_shots[4];
  int32_t refresh_mins;
} FaceData;

// The team's latest goal, shown in a banner over the NHL block for a while.
typedef struct {
  char scorer[32];
  char assists[64];
  char time[24];
  char score[24];
} GoalBanner;

// A message from the phone, read by key: through the Pebble dictionary on the watch,
// or a test's message in test/c/.
typedef struct {
  void *context;
  // Sets *value to the int at key and returns true, or returns false without it.
  bool (*get_int)(void *context, uint32_t key, int32_t *value);
  // The string at key, or NULL without it.
  const char *(*get_string)(void *context, uint32_t key);
} FaceMessage;

typedef enum {
  FACE_BUZZ_NONE,
  FACE_BUZZ_GOAL,
  FACE_BUZZ_OPP_GOAL,
  FACE_BUZZ_PERIOD,
  FACE_BUZZ_FINAL
} FaceBuzz;

// What a message tells the watch to do, besides showing the face it leaves.
typedef struct {
  // A different team: load its logo.
  bool team_changed;
  // What to buzz for, unless it's quiet time.
  FaceBuzz buzz;
  // Show the goal banner, now holding the new goal, for banner_secs.
  bool banner_start;
  int32_t banner_secs;
  // Whether to buzz when the phone disconnects, when the message says.
  bool vibe_on_disconnect_set;
  bool vibe_on_disconnect;
} FaceEffects;

// The face before the phone's first message.
void face_data_reset(FaceData *data);

// Keeps what msg sends in data and banner, and says what else to do. A key the message
// doesn't have leaves its value as it was, except that a message with the game state
// replaces the whole game: its lines and shots are cleared unless sent. A goal score
// sent without a scorer updates the banner only while banner_up, it being on screen.
FaceEffects face_data_merge(FaceData *data, GoalBanner *banner, bool banner_up, const FaceMessage *msg);
