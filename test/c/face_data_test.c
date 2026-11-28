// Tests for src/c/face_data.c, the watch's own code, built for the computer.

#include <stdio.h>
#include <string.h>

#include "face_data.h"
#include "message.h"
#include "message_keys.auto.h"

static int s_failures;
static const char *s_test;

#define CHECK(cond) do { \
    if (!(cond)) { \
      s_failures++; \
      fprintf(stderr, "FAIL %s: %s (line %d)\n", s_test, #cond, __LINE__); \
    } \
  } while (0)
#define CHECK_STR(actual, expected) do { \
    if (strcmp((actual), (expected)) != 0) { \
      s_failures++; \
      fprintf(stderr, "FAIL %s: %s is \"%s\", not \"%s\" (line %d)\n", s_test, #actual, (actual), (expected), __LINE__); \
    } \
  } while (0)

static FaceData s_data;
static GoalBanner s_banner;
static TestMessage s_msg;

static void prv_start(const char *name) {
  s_test = name;
  face_data_reset(&s_data);
  memset(&s_banner, 0, sizeof(s_banner));
  test_message_init(&s_msg);
}

// A full update for an upcoming game, as the phone sends one.
static void prv_next_game(TestMessage *msg) {
  test_message_init(msg);
  test_message_string(msg, MESSAGE_KEY_TeamName, "GOLDEN KNIGHTS");
  test_message_string(msg, MESSAGE_KEY_TeamAbbrev, "VGK");
  test_message_int(msg, MESSAGE_KEY_ColorPrimary, 0xAA9955);
  test_message_string(msg, MESSAGE_KEY_Record, "14-6-3");
  test_message_int(msg, MESSAGE_KEY_GameState, STATE_NEXT);
  test_message_int(msg, MESSAGE_KEY_GameStart, 1795834800);
  test_message_string(msg, MESSAGE_KEY_GameOpp, "SJS");
  test_message_int(msg, MESSAGE_KEY_GameHome, 0);
  test_message_int(msg, MESSAGE_KEY_RefreshMins, 30);
}

static void test_reset(void) {
  prv_start("the face before any message says it's loading");
  CHECK(s_data.version == DATA_VERSION);
  CHECK_STR(s_data.team_name, "NHL");
  CHECK_STR(s_data.line1, "LOADING...");
  CHECK(s_data.secondary == 0xFFFFFF);
}

static void test_keeps_missing_keys(void) {
  prv_start("a message keeps what it doesn't send");
  prv_next_game(&s_msg);
  face_data_merge(&s_data, &s_banner, false, &s_msg.face);
  test_message_init(&s_msg);
  test_message_int(&s_msg, MESSAGE_KEY_RefreshMins, 5);
  face_data_merge(&s_data, &s_banner, false, &s_msg.face);
  CHECK_STR(s_data.team_name, "GOLDEN KNIGHTS");
  CHECK_STR(s_data.record, "14-6-3");
  CHECK(s_data.primary == 0xAA9955);
  CHECK(s_data.game_state == STATE_NEXT);
  CHECK_STR(s_data.opp, "SJS");
  CHECK(s_data.refresh_mins == 5);
}

static void test_game_state_replaces_game(void) {
  prv_start("a new game state clears the lines and shots, but keeps the next game's fields");
  test_message_int(&s_msg, MESSAGE_KEY_GameState, STATE_LIVE);
  test_message_string(&s_msg, MESSAGE_KEY_GameLine1, "LIVE  2nd 12:00");
  test_message_string(&s_msg, MESSAGE_KEY_GameLine2, "VGK 1  @  SJS 0");
  test_message_string(&s_msg, MESSAGE_KEY_GameAwayShots, "20");
  test_message_string(&s_msg, MESSAGE_KEY_GameHomeShots, "15");
  face_data_merge(&s_data, &s_banner, false, &s_msg.face);
  CHECK_STR(s_data.away_shots, "20");
  test_message_init(&s_msg);
  test_message_int(&s_msg, MESSAGE_KEY_GameState, STATE_FINAL);
  test_message_string(&s_msg, MESSAGE_KEY_GameLine1, "FINAL");
  face_data_merge(&s_data, &s_banner, false, &s_msg.face);
  CHECK(s_data.game_state == STATE_FINAL);
  CHECK_STR(s_data.line1, "FINAL");
  CHECK_STR(s_data.line2, "");
  CHECK_STR(s_data.away_shots, "");
  CHECK_STR(s_data.home_shots, "");
}

static void test_long_strings_are_cut(void) {
  prv_start("a string longer than its field is cut to fit");
  test_message_string(&s_msg, MESSAGE_KEY_TeamName, "A TEAM NAME FAR TOO LONG FOR THE FACE");
  face_data_merge(&s_data, &s_banner, false, &s_msg.face);
  CHECK(strlen(s_data.team_name) == sizeof(s_data.team_name) - 1);
}

static void test_team_change(void) {
  prv_start("only a different team asks for a new logo");
  prv_next_game(&s_msg);
  CHECK(face_data_merge(&s_data, &s_banner, false, &s_msg.face).team_changed);
  CHECK(!face_data_merge(&s_data, &s_banner, false, &s_msg.face).team_changed);
  test_message_init(&s_msg);
  test_message_string(&s_msg, MESSAGE_KEY_TeamAbbrev, "LAK");
  CHECK(face_data_merge(&s_data, &s_banner, false, &s_msg.face).team_changed);
  CHECK_STR(s_data.team_abbrev, "LAK");
}

static FaceBuzz prv_buzz_for(int32_t goal, int32_t stage) {
  test_message_init(&s_msg);
  if (goal) test_message_int(&s_msg, MESSAGE_KEY_GoalScored, goal);
  if (stage) test_message_int(&s_msg, MESSAGE_KEY_GameBuzz, stage);
  return face_data_merge(&s_data, &s_banner, false, &s_msg.face).buzz;
}

static void test_buzzes(void) {
  prv_start("buzzes: either team's goal, then the final horn or a period");
  CHECK(prv_buzz_for(0, 0) == FACE_BUZZ_NONE);
  CHECK(prv_buzz_for(GOAL_MINE, 0) == FACE_BUZZ_GOAL);
  CHECK(prv_buzz_for(GOAL_OPP, 0) == FACE_BUZZ_OPP_GOAL);
  CHECK(prv_buzz_for(0, BUZZ_PERIOD) == FACE_BUZZ_PERIOD);
  CHECK(prv_buzz_for(0, BUZZ_FINAL) == FACE_BUZZ_FINAL);
  CHECK(prv_buzz_for(GOAL_MINE, BUZZ_FINAL) == FACE_BUZZ_GOAL);
}

static void test_banner(void) {
  prv_start("a new goal starts the banner, for the phone's time or 30 seconds");
  test_message_string(&s_msg, MESSAGE_KEY_GoalScorer, "J. Eichel");
  test_message_string(&s_msg, MESSAGE_KEY_GoalAssists, "M. Stone");
  test_message_string(&s_msg, MESSAGE_KEY_GoalTime, "2nd 08:00");
  test_message_string(&s_msg, MESSAGE_KEY_GoalScore, "VGK 1  @  SJS 0");
  test_message_int(&s_msg, MESSAGE_KEY_GoalBannerSecs, 45);
  FaceEffects effects = face_data_merge(&s_data, &s_banner, false, &s_msg.face);
  CHECK(effects.banner_start);
  CHECK(effects.banner_secs == 45);
  CHECK_STR(s_banner.scorer, "J. Eichel");
  CHECK_STR(s_banner.score, "VGK 1  @  SJS 0");
  test_message_init(&s_msg);
  test_message_string(&s_msg, MESSAGE_KEY_GoalScorer, "W. Karlsson");
  test_message_int(&s_msg, MESSAGE_KEY_GoalBannerSecs, 0);
  CHECK(face_data_merge(&s_data, &s_banner, true, &s_msg.face).banner_secs == GOAL_BANNER_SECS);
}

static void test_banner_rescore(void) {
  prv_start("a score on its own updates the banner only while it's up");
  test_message_string(&s_msg, MESSAGE_KEY_GoalScore, "VGK 1  @  SJS 1");
  FaceEffects effects = face_data_merge(&s_data, &s_banner, true, &s_msg.face);
  CHECK(!effects.banner_start);
  CHECK_STR(s_banner.score, "VGK 1  @  SJS 1");
  test_message_init(&s_msg);
  test_message_string(&s_msg, MESSAGE_KEY_GoalScore, "VGK 1  @  SJS 2");
  face_data_merge(&s_data, &s_banner, false, &s_msg.face);
  CHECK_STR(s_banner.score, "VGK 1  @  SJS 1");
}

static void test_vibe_on_disconnect(void) {
  prv_start("the disconnect buzz setting, only when sent");
  CHECK(!face_data_merge(&s_data, &s_banner, false, &s_msg.face).vibe_on_disconnect_set);
  test_message_int(&s_msg, MESSAGE_KEY_VibeOnDisconnect, 1);
  FaceEffects effects = face_data_merge(&s_data, &s_banner, false, &s_msg.face);
  CHECK(effects.vibe_on_disconnect_set);
  CHECK(effects.vibe_on_disconnect);
}

int main(void) {
  test_reset();
  test_keeps_missing_keys();
  test_game_state_replaces_game();
  test_long_strings_are_cut();
  test_team_change();
  test_buzzes();
  test_banner();
  test_banner_rescore();
  test_vibe_on_disconnect();
  if (s_failures) {
    fprintf(stderr, "face_data: %d failed\n", s_failures);
    return 1;
  }
  printf("face_data: all passed\n");
  return 0;
}
