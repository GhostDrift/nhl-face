// Values the watch reads in the phone's messages, besides the keys themselves
// (package.json's messageKeys). src/c/face_data.h has the watch's copy, and
// test/watch-message.test.js checks the two match.

module.exports = {
  // GameState: what the game bubble shows.
  STATE_NONE: 0, STATE_NEXT: 1, STATE_LIVE: 2, STATE_FINAL: 3,
  // GameBuzz: what to buzz for, besides goals.
  BUZZ_PERIOD: 1, BUZZ_FINAL: 2,
  // GoalScored: which team a goal buzz is for.
  GOAL_MINE: 1, GOAL_OPP: 2
};
