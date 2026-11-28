// What the watch should buzz for and show as a game goes on: goals, the goal banner,
// periods starting and ending, and the final horn. Each check compares a game with
// lastSeen, what was seen at the last check, so only changes count, and joining a game
// partway doesn't buzz for what already happened.
//
// With the goal banner on, the team's goals are shown one at a time, each once its
// scorer can be: the buzz, the banner and the new score go together, and until then
// the face's score leaves the goal out. A goal waits for the banner before it to go
// away, and one the scoreboard never lists is shown without a banner after
// GIVE_UP_MS. The other team's goals show at once.
//
// lastSeen is null before the first check, then what check returns:
//   score: { id, score, opp }, the game and both teams' scores, mine first.
//   shown: { id, mine, since }, how many of the team's goals the face shows, and when
//     the next one started waiting to be shown.
//   stage: { id, stage }, the game and how far along it is, as STAGE_* or a period.
//   banner: { id, score, until }, the goal banner showing, its score line, and when it
//     goes away.
// The caller keeps lastSeen between checks.

// Game stages, in order: before puck drop, then each period in play (odd) and the
// intermission after it (even), then final.
var STAGE_PREGAME = 0, STAGE_FINAL = 99;
// While a goal waits to be shown, check again this often for its scorer.
var RETRY_MS = 20 * 1000;
// A goal whose scorer isn't listed by now is shown without its banner.
var GIVE_UP_MS = 3 * 60 * 1000;

function ordinal(n) {
  return n + (['th', 'st', 'nd', 'rd'][n] || 'th');
}

// A period as the watch shows it: 1st, 2nd, 3rd, OT, 2OT, SO.
function periodLabel(desc) {
  if (!desc) return '';
  if (desc.periodType === 'SO') return 'SO';
  if (desc.periodType === 'OT') {
    var ot = desc.number - (desc.maxRegulationPeriods || 3);
    return ot > 1 ? ot + 'OT' : 'OT';
  }
  return ordinal(desc.number);
}

function scoreLine(game, away, home) {
  if (away === undefined) away = game.awayTeam.score || 0;
  if (home === undefined) home = game.homeTeam.score || 0;
  return game.awayTeam.abbrev + ' ' + away + '  @  ' + game.homeTeam.abbrev + ' ' + home;
}

function abbrevOf(team) {
  return typeof team === 'string' ? team : team && team['default'];
}

function copy(lastSeen) {
  var seen = { score: null, shown: null, stage: null, banner: null };
  for (var k in lastSeen || {}) seen[k] = lastSeen[k];
  return seen;
}

// How many goals the team (mine) and its opponent (opp) scored in game since seen,
// and the team's score now. Records the scores in seen.
function goalsScored(seen, team, game) {
  var none = { mine: 0, opp: 0, score: 0 };
  if (!game) return none;
  var home = game.homeTeam.abbrev === team;
  var mine = (home ? game.homeTeam : game.awayTeam).score || 0;
  var opp = (home ? game.awayTeam : game.homeTeam).score || 0;
  var last = seen.score;
  seen.score = { id: game.id, score: mine, opp: opp };
  if (!last || last.id !== game.id) return none;
  return { mine: Math.max(mine - last.score, 0), opp: Math.max(opp - last.opp, 0), score: mine };
}

// The team's goal that brought its score to score, from the scoreboard's goal list,
// or null if the list doesn't have it yet. The score can update before the list does.
function teamGoal(team, scoreboard, score) {
  var home = scoreboard.homeTeam.abbrev === team;
  return (scoreboard.goals || []).filter(function(g) {
    return abbrevOf(g.teamAbbrev) === team && (home ? g.homeScore : g.awayScore) === score;
  })[0] || null;
}

// The banner for goal, from the scoreboard's goal list, with line the face's score
// line, recorded in seen.
function goalBanner(seen, goal, gameId, line, settings, now) {
  var tags = [];
  if (goal.strength === 'pp') tags.push('PP');
  if (goal.strength === 'sh') tags.push('SH');
  // Including goals awarded because the net was empty when a scoring chance was fouled.
  if (/empty-net$/.test(goal.goalModifier || '')) tags.push('EN');
  var assists = (goal.assists || []).map(function(a) { return a.name['default']; });
  var banner = {
    scorer: goal.name['default'],
    assists: assists.length ? assists.join(', ') : 'Unassisted',
    time: periodLabel(goal.periodDescriptor) + ' ' + goal.timeInPeriod + (tags.length ? ' ' + tags.join(' ') : ''),
    score: line,
    secs: settings.bannerSecs
  };
  seen.banner = { id: gameId, score: line, until: now + banner.secs * 1000 };
  return banner;
}

function bannerUp(seen, game, now) {
  return !!seen.banner && seen.banner.id === game.id && now < seen.banner.until;
}

// The face's score line if it changed while its goal banner is up, such as the other
// team scoring right after, recorded in seen. Else null.
function bannerRescore(seen, game, line, now) {
  if (!bannerUp(seen, game, now) || line === seen.banner.score) return null;
  seen.banner = { id: seen.banner.id, score: line, until: seen.banner.until };
  return line;
}

// The team's score now, in game.
function mineIn(team, game) {
  return (game.homeTeam.abbrev === team ? game.homeTeam : game.awayTeam).score || 0;
}

// game's score line with the team's score as mine.
function lineWith(team, game, mine) {
  var home = game.homeTeam.abbrev === team;
  return home ? scoreLine(game, undefined, mine) : scoreLine(game, mine, undefined);
}

// Shows the next of the team's goals waiting, if it can be now: its scorer is listed
// on scoreboard, or it has waited GIVE_UP_MS, and no banner is up. Records it in seen
// and returns { goal, banner }, banner null without the scorer. Else null.
function showNextGoal(seen, team, game, scoreboard, settings, now) {
  var shown = seen.shown;
  if (shown.mine >= mineIn(team, game) || bannerUp(seen, game, now)) return null;
  var goal = scoreboard && teamGoal(team, scoreboard, shown.mine + 1);
  if (!goal && now - shown.since < GIVE_UP_MS) return null;
  seen.shown = { id: game.id, mine: shown.mine + 1, since: now };
  var line = lineWith(team, game, seen.shown.mine);
  var banner = goal ? goalBanner(seen, goal, game.id, line, settings, now) : null;
  if (banner) seen.shown = { id: game.id, mine: seen.shown.mine, since: seen.banner.until };
  return { banner: banner };
}

// When to check again for a goal still waiting to be shown, or null if none is.
function nextCheck(seen, team, game, now) {
  if (seen.shown.mine >= mineIn(team, game)) return null;
  return bannerUp(seen, game, now) ? seen.banner.until : now + RETRY_MS;
}

// The shown game's current stage, or null when it can't be told this check: a live
// game needs its scoreboard for the period. A suspended game has none, so it never
// counts as ending.
function gameStage(shown) {
  var board = shown.scoreboard;
  if (shown.kind === 'live') {
    if (!board || !board.periodDescriptor) return null;
    var stage = board.periodDescriptor.number * 2 - 1;
    if (board.clock && board.clock.inIntermission) stage += 1;
    return { id: shown.game.id, stage: stage };
  }
  if (shown.kind === 'final') return { id: shown.game.id, stage: STAGE_FINAL };
  if (shown.kind === 'upcoming') return { id: shown.game.id, stage: STAGE_PREGAME };
  return null;
}

// 'period' or 'final' when a period started or ended, or the game ended, since seen,
// else null. Records the stage in seen. Only a final seen coming counts, so a game
// first seen over doesn't buzz.
function stageChange(seen, shown) {
  var cur = gameStage(shown);
  if (!cur) return null;
  var last = seen.stage;
  seen.stage = cur;
  if (!last || last.id !== cur.id || cur.stage <= last.stage) return null;
  if (cur.stage === STAGE_FINAL) return last.stage > STAGE_PREGAME ? 'final' : null;
  return 'period';
}

// Checks team's shown game, from schedule.shownGame, against lastSeen. Its scoreboard
// entry, if fetched, has the goal list for the banner. Returns:
//   goal: 'mine' or 'opp' for a goal to buzz for, by settings.goalVibe, else null.
//   stage: 'period' or 'final' to buzz for, by settings.vibeOnPeriod and vibeOnFinal,
//     else null.
//   banner: with settings.goalBanner, the banner for the goal being shown, { scorer,
//     assists, time, score, secs }, or { score } for a banner already showing whose
//     score changed. Else null.
//   line: with settings.goalBanner, the game's score line for the face, leaving out the
//     team's goals not shown yet. Else null.
//   nextCheck: when to check again for a goal still waiting to be shown, else null.
//   changed: whether anything happened at all, buzz or not, so the watch needs the
//     game again.
//   lastSeen: to keep for the next check.
function check(lastSeen, team, shown, settings, now) {
  var seen = copy(lastSeen);
  // Include the just-finished game so a game-ending goal still counts.
  var game = shown.kind === 'live' || shown.kind === 'final' ? shown.game : null;
  var before = seen.score;
  var goals = goalsScored(seen, team, game);
  var result = { goal: null, stage: null, banner: null, line: null, nextCheck: null, changed: false, lastSeen: seen };
  var showed = null, rescore = null;
  if (settings.goalBanner && game) {
    var mine = mineIn(team, game);
    if (!seen.shown || seen.shown.id !== game.id) {
      // Goals already seen count as shown, so joining a game partway shows its score.
      var seenMine = before && before.id === game.id ? before.score : mine;
      seen.shown = { id: game.id, mine: seenMine, since: now };
    }
    if (seen.shown.mine > mine) seen.shown = { id: game.id, mine: mine, since: now };
    // A goal that wasn't waiting at the last check starts waiting now.
    var wasWaiting = before && before.id === game.id && seen.shown.mine < before.score;
    if (!wasWaiting) seen.shown = { id: game.id, mine: seen.shown.mine, since: now };
    showed = showNextGoal(seen, team, game, shown.scoreboard, settings, now);
    result.line = lineWith(team, game, seen.shown.mine);
    if (showed) {
      if (settings.goalVibe !== 'off') result.goal = 'mine';
      result.banner = showed.banner;
    } else {
      rescore = bannerRescore(seen, game, result.line, now);
      if (rescore) result.banner = { score: rescore };
    }
    result.nextCheck = nextCheck(seen, team, game, now);
  } else if (goals.mine && settings.goalVibe !== 'off') {
    result.goal = 'mine';
  }
  if (!result.goal && goals.opp && settings.goalVibe === 'both') result.goal = 'opp';
  var stage = stageChange(seen, shown);
  if ((stage === 'period' && settings.vibeOnPeriod) || (stage === 'final' && settings.vibeOnFinal)) {
    result.stage = stage;
  }
  var mineShown = settings.goalBanner ? !!showed : goals.mine > 0;
  result.changed = mineShown || goals.opp > 0 || !!rescore || !!stage;
  return result;
}

module.exports = {
  check: check,
  periodLabel: periodLabel,
  scoreLine: scoreLine,
  ordinal: ordinal
};
