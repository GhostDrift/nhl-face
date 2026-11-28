// The watch's message handling, for test/phone.js: runs src/c/face_data.c on one
// message, as the watch would.
//
//   fake_watch STATE_FILE BANNER_UP < message
//
// STATE_FILE holds the face and goal banner between messages, as the watch keeps them;
// without it, the face starts as on a new watch. BANNER_UP is 1 while the goal banner
// is on screen, else 0. The message is one line per key: "KEY\ti\tNUMBER" or
// "KEY\ts\tTEXT". Prints the face and what the message said to do, as JSON.

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "face_data.h"
#include "message.h"

typedef struct {
  FaceData data;
  GoalBanner banner;
} State;

static void prv_json_string(const char *name, const char *value, int last) {
  printf("\"%s\":\"", name);
  for (const char *c = value; *c; c++) {
    if (*c == '"' || *c == '\\') putchar('\\');
    putchar(*c);
  }
  printf("\"%s", last ? "" : ",");
}

static void prv_json_int(const char *name, long value) {
  printf("\"%s\":%ld,", name, value);
}

static const char *const BUZZ_NAMES[] = { "none", "goal", "oppGoal", "period", "final" };

int main(int argc, char **argv) {
  if (argc != 3) {
    fprintf(stderr, "usage: fake_watch STATE_FILE BANNER_UP < message\n");
    return 2;
  }
  State state;
  FILE *f = fopen(argv[1], "rb");
  if (!f || fread(&state, sizeof(state), 1, f) != 1) {
    face_data_reset(&state.data);
    memset(&state.banner, 0, sizeof(state.banner));
  }
  if (f) fclose(f);

  static TestMessage msg;
  test_message_init(&msg);
  char line[256];
  while (fgets(line, sizeof(line), stdin)) {
    line[strcspn(line, "\n")] = '\0';
    char *type = strchr(line, '\t');
    if (!type) continue;
    *type++ = '\0';
    char *value = strchr(type, '\t');
    if (!value) continue;
    *value++ = '\0';
    uint32_t key = (uint32_t)strtoul(line, NULL, 10);
    if (*type == 's') test_message_string(&msg, key, value);
    else test_message_int(&msg, key, (int32_t)strtol(value, NULL, 10));
  }

  FaceEffects effects = face_data_merge(&state.data, &state.banner, strcmp(argv[2], "1") == 0, &msg.face);

  f = fopen(argv[1], "wb");
  if (!f || fwrite(&state, sizeof(state), 1, f) != 1) {
    fprintf(stderr, "can't save %s\n", argv[1]);
    return 1;
  }
  fclose(f);

  const FaceData *d = &state.data;
  printf("{\"face\":{");
  prv_json_string("TeamName", d->team_name, 0);
  prv_json_string("TeamAbbrev", d->team_abbrev, 0);
  prv_json_int("ColorPrimary", d->primary);
  prv_json_int("ColorSecondary", d->secondary);
  prv_json_int("ColorTertiary", d->tertiary);
  prv_json_int("ColorText", d->text);
  prv_json_int("ColorText2", d->text2);
  prv_json_int("ColorLabel", d->label);
  prv_json_string("RecordLabel", d->record_label, 0);
  prv_json_string("Record", d->record, 0);
  prv_json_string("PointsLabel", d->points_label, 0);
  prv_json_string("Points", d->points, 0);
  prv_json_string("DivName", d->div_name, 0);
  prv_json_string("DivRank", d->div_rank, 0);
  prv_json_string("LeagueLabel", d->league_label, 0);
  prv_json_string("LeagueRank", d->league_rank, 0);
  prv_json_int("GameState", d->game_state);
  prv_json_int("GameStart", d->game_start);
  prv_json_string("GameOpp", d->opp, 0);
  prv_json_int("GameHome", d->home);
  prv_json_string("GameLine1", d->line1, 0);
  prv_json_string("GameLine2", d->line2, 0);
  prv_json_string("GameAwayShots", d->away_shots, 0);
  prv_json_string("GameHomeShots", d->home_shots, 0);
  prv_json_int("RefreshMins", d->refresh_mins);
  prv_json_string("GoalScorer", state.banner.scorer, 0);
  prv_json_string("GoalScore", state.banner.score, 1);
  printf("},\"effects\":{\"teamChanged\":%s,\"buzz\":\"%s\",\"bannerSecs\":%d}}\n",
         effects.team_changed ? "true" : "false", BUZZ_NAMES[effects.buzz],
         effects.banner_start ? (int)effects.banner_secs : 0);
  return 0;
}
