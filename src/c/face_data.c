#include "face_data.h"

#include <string.h>

#include "message_keys.auto.h"

static void prv_copy_string(char *dest, size_t size, const FaceMessage *msg, uint32_t key) {
  const char *value = msg->get_string(msg->context, key);
  if (value) {
    strncpy(dest, value, size - 1);
    dest[size - 1] = '\0';
  }
}

static void prv_copy_int(int32_t *dest, const FaceMessage *msg, uint32_t key) {
  msg->get_int(msg->context, key, dest);
}

void face_data_reset(FaceData *data) {
  memset(data, 0, sizeof(*data));
  data->version = DATA_VERSION;
  data->primary = 0x000000;
  data->secondary = 0xFFFFFF;
  data->tertiary = 0x000000;
  strncpy(data->team_name, "NHL", sizeof(data->team_name));
  data->text = 0xFFFFFF;
  data->text2 = 0x000000;
  data->label = 0x000000;
  strncpy(data->line1, "LOADING...", sizeof(data->line1));
}

// A goal buzz wins over a period or final one; the other team's goal has its own.
static FaceBuzz prv_buzz(const FaceMessage *msg) {
  int32_t goal, buzz;
  if (msg->get_int(msg->context, MESSAGE_KEY_GoalScored, &goal)) {
    return goal == GOAL_OPP ? FACE_BUZZ_OPP_GOAL : FACE_BUZZ_GOAL;
  }
  if (msg->get_int(msg->context, MESSAGE_KEY_GameBuzz, &buzz)) {
    if (buzz == BUZZ_FINAL) return FACE_BUZZ_FINAL;
    if (buzz == BUZZ_PERIOD) return FACE_BUZZ_PERIOD;
  }
  return FACE_BUZZ_NONE;
}

// Takes the goal banner from msg: a new goal starts it, and a score on its own updates
// the one up.
static void prv_banner(GoalBanner *banner, bool banner_up, const FaceMessage *msg, FaceEffects *effects) {
  const char *scorer = msg->get_string(msg->context, MESSAGE_KEY_GoalScorer);
  if (!scorer) {
    if (banner_up) prv_copy_string(banner->score, sizeof(banner->score), msg, MESSAGE_KEY_GoalScore);
    return;
  }
  prv_copy_string(banner->scorer, sizeof(banner->scorer), msg, MESSAGE_KEY_GoalScorer);
  prv_copy_string(banner->assists, sizeof(banner->assists), msg, MESSAGE_KEY_GoalAssists);
  prv_copy_string(banner->time, sizeof(banner->time), msg, MESSAGE_KEY_GoalTime);
  prv_copy_string(banner->score, sizeof(banner->score), msg, MESSAGE_KEY_GoalScore);
  int32_t secs = GOAL_BANNER_SECS;
  prv_copy_int(&secs, msg, MESSAGE_KEY_GoalBannerSecs);
  effects->banner_start = true;
  effects->banner_secs = secs > 0 ? secs : GOAL_BANNER_SECS;
}

FaceEffects face_data_merge(FaceData *data, GoalBanner *banner, bool banner_up, const FaceMessage *msg) {
  FaceEffects effects = { 0 };
  prv_copy_string(data->team_name, sizeof(data->team_name), msg, MESSAGE_KEY_TeamName);
  const char *abbrev = msg->get_string(msg->context, MESSAGE_KEY_TeamAbbrev);
  if (abbrev && strcmp(abbrev, data->team_abbrev) != 0) {
    prv_copy_string(data->team_abbrev, sizeof(data->team_abbrev), msg, MESSAGE_KEY_TeamAbbrev);
    effects.team_changed = true;
  }
  prv_copy_int(&data->primary, msg, MESSAGE_KEY_ColorPrimary);
  prv_copy_int(&data->secondary, msg, MESSAGE_KEY_ColorSecondary);
  prv_copy_int(&data->tertiary, msg, MESSAGE_KEY_ColorTertiary);
  prv_copy_int(&data->text, msg, MESSAGE_KEY_ColorText);
  prv_copy_int(&data->text2, msg, MESSAGE_KEY_ColorText2);
  prv_copy_int(&data->label, msg, MESSAGE_KEY_ColorLabel);
  prv_copy_string(data->record_label, sizeof(data->record_label), msg, MESSAGE_KEY_RecordLabel);
  prv_copy_string(data->points_label, sizeof(data->points_label), msg, MESSAGE_KEY_PointsLabel);
  prv_copy_string(data->league_label, sizeof(data->league_label), msg, MESSAGE_KEY_LeagueLabel);
  prv_copy_string(data->record, sizeof(data->record), msg, MESSAGE_KEY_Record);
  prv_copy_string(data->points, sizeof(data->points), msg, MESSAGE_KEY_Points);
  prv_copy_string(data->div_name, sizeof(data->div_name), msg, MESSAGE_KEY_DivName);
  prv_copy_string(data->div_rank, sizeof(data->div_rank), msg, MESSAGE_KEY_DivRank);
  prv_copy_string(data->league_rank, sizeof(data->league_rank), msg, MESSAGE_KEY_LeagueRank);
  prv_copy_int(&data->refresh_mins, msg, MESSAGE_KEY_RefreshMins);
  effects.buzz = prv_buzz(msg);
  prv_banner(banner, banner_up, msg, &effects);
  int32_t vibe;
  if (msg->get_int(msg->context, MESSAGE_KEY_VibeOnDisconnect, &vibe)) {
    effects.vibe_on_disconnect_set = true;
    effects.vibe_on_disconnect = vibe != 0;
  }

  int32_t state;
  if (msg->get_int(msg->context, MESSAGE_KEY_GameState, &state)) {
    data->game_state = state;
    data->line1[0] = '\0';
    data->line2[0] = '\0';
    data->away_shots[0] = '\0';
    data->home_shots[0] = '\0';
    prv_copy_int(&data->game_start, msg, MESSAGE_KEY_GameStart);
    prv_copy_string(data->opp, sizeof(data->opp), msg, MESSAGE_KEY_GameOpp);
    prv_copy_int(&data->home, msg, MESSAGE_KEY_GameHome);
    prv_copy_string(data->line1, sizeof(data->line1), msg, MESSAGE_KEY_GameLine1);
    prv_copy_string(data->line2, sizeof(data->line2), msg, MESSAGE_KEY_GameLine2);
    prv_copy_string(data->away_shots, sizeof(data->away_shots), msg, MESSAGE_KEY_GameAwayShots);
    prv_copy_string(data->home_shots, sizeof(data->home_shots), msg, MESSAGE_KEY_GameHomeShots);
  }
  return effects;
}
