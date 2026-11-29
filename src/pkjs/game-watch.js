// Watching the shown game: polling the scoreboard between the watch's regular updates,
// and working out what the watch should buzz for and show as the game goes on, from
// game-events. Only the shown game is ever checked, so nothing else buzzes. See
// GLOSSARY.md.
//
// createGameWatch({ feed, localStorage, send }) takes the NHL feeds (nhl-feed.js),
// localStorage, the phone's or a stand-in's, and send(msg), which sends msg to the
// watch. It returns:
//   check(team, shown): the events for team's shown game (schedule.shownGame) since
//     the last check, as { fields, changed }: fields, the message keys to add to the
//     watch's update, over its game fields, and changed, whether anything happened.
//     With the goal banner on, the team's goals are shown one at a time, once each
//     scorer is listed (game-events.js): a goal still waiting is sent on its own when
//     it can be shown, even after the game, unless the face moves to another game.
//   watch(team, game, ended): polls the scoreboard for team's game, live or about to
//     start, sending the watch the game whenever something happens. Once the game is
//     over, or suspended, calls ended(game) once and stops. Watching the game already
//     watched carries on; another game replaces it.
//   stop(): stops polling.
//
// Messages sent while polling, or for a goal shown later, have just the game's fields
// and events, not the refresh interval, which the next full update sets.
//
// Kept in localStorage:
//   lastSeen: what game-events saw at the last check, for every check and team.

var keys = require('message_keys');
var schedule = require('./schedule');
var settings = require('./settings');
var gameEvents = require('./game-events');
var gameFields = require('./face-message').gameFields;
var findGame = require('./nhl-feed').findGame;
var shownGame = schedule.shownGame, isLive = schedule.isLive, isOver = schedule.isOver, isCalledOff = schedule.isCalledOff;

var wire = require('./watch-message');
// While a game is live, check the scoreboard this often between the regular
// once-a-minute updates. The NHL feed is cached for about this long, so faster
// polling would just fetch the same data again.
var LIVE_POLL_MS = 20 * 1000;
// During intermission, check this often until its last few minutes.
var INTERMISSION_POLL_MS = 2 * 60 * 1000;
var INTERMISSION_END_SECS = 150;
// Adds what game-events found to msg for the watch.
function addEvents(msg, events) {
  if (events.line) msg[keys.GameLine2] = events.line;
  if (events.goal) msg[keys.GoalScored] = events.goal === 'mine' ? wire.GOAL_MINE : wire.GOAL_OPP;
  var banner = events.banner;
  if (banner && banner.scorer !== undefined) {
    msg[keys.GoalScorer] = banner.scorer;
    msg[keys.GoalAssists] = banner.assists;
    msg[keys.GoalTime] = banner.time;
    msg[keys.GoalBannerSecs] = banner.secs;
  }
  if (banner) msg[keys.GoalScore] = banner.score;
  if (events.stage) msg[keys.GameBuzz] = events.stage === 'period' ? wire.BUZZ_PERIOD : wire.BUZZ_FINAL;
}

// How long until the next scoreboard check: less often through most of an
// intermission, since nothing happens until the next period starts.
function pollDelay(found) {
  var clock = found && isLive(found) && found.clock;
  if (clock && clock.inIntermission && clock.secondsRemaining > INTERMISSION_END_SECS) {
    return Math.min(INTERMISSION_POLL_MS, (clock.secondsRemaining - INTERMISSION_END_SECS) * 1000);
  }
  return LIVE_POLL_MS;
}

function createGameWatch(deps) {
  var feed = deps.feed, localStorage = deps.localStorage, send = deps.send;
  var poll = null;
  // The game the face shows, by id, and the timer for its goal waiting to be shown.
  var current = null, waiting = null;

  function loadLastSeen() {
    try { return JSON.parse(localStorage.getItem('lastSeen')); } catch (e) { return null; }
  }

  function saveLastSeen(lastSeen) {
    localStorage.setItem('lastSeen', JSON.stringify(lastSeen));
  }

  // Calls back with the scoreboard entry, including its goal list, for game, or null.
  function scoreboardGame(game, callback) {
    feed.scoreboard(game.gameDate, function(err, data) {
      if (err) console.log(err.message);
      callback(err ? null : findGame(data, game.id));
    });
  }

  // Sends team's game, from shown, with what check found, if anything happened.
  function sendIfChanged(team, shown) {
    var result = check(team, shown);
    if (!result.changed) return;
    var msg = gameFields(team, shown, settings.read(localStorage));
    for (var k in result.fields) msg[k] = result.fields[k];
    send(msg);
  }

  // Checks again at time at for game's goal waiting to be shown, unless the face has
  // moved on to another game by then.
  function checkLater(team, game, at) {
    if (waiting) clearTimeout(waiting);
    waiting = setTimeout(function() {
      waiting = null;
      scoreboardGame(game, function(found) {
        if (current !== game.id) return;
        var shown = shownGame(null, found);
        if (shown.kind === 'live' || shown.kind === 'final') sendIfChanged(team, shown);
        else checkLater(team, game, Date.now() + LIVE_POLL_MS);
      });
    }, Math.max(at - Date.now(), 0));
  }

  function check(team, shown) {
    if (shown.game) current = shown.game.id;
    var events = gameEvents.check(loadLastSeen(), team, shown, settings.read(localStorage), Date.now());
    saveLastSeen(events.lastSeen);
    var fields = {};
    addEvents(fields, events);
    if (events.nextCheck !== null) checkLater(team, shown.game, events.nextCheck);
    return { fields: fields, changed: events.changed };
  }

  function stop() {
    if (poll) clearTimeout(poll.timer);
    poll = null;
  }

  function watch(team, game, ended) {
    if (poll && poll.team === team && poll.id === game.id) return;
    stop();
    current = game.id;
    var mine = poll = { team: team, id: game.id, timer: null };
    function tick() {
      scoreboardGame(game, function(found) {
        if (poll !== mine) return;
        // A suspended game is over for now, though not finished, so it ends the
        // polling without any events.
        var over = found && (isOver(found) || isCalledOff(found));
        var shown = shownGame(null, found);
        if (shown.kind === 'live' || shown.kind === 'final') sendIfChanged(team, shown);
        if (over) {
          stop();
          ended(found);
        } else {
          mine.timer = setTimeout(tick, pollDelay(found));
        }
      });
    }
    mine.timer = setTimeout(tick, LIVE_POLL_MS);
  }

  return { check: check, watch: watch, stop: stop };
}

module.exports = { createGameWatch: createGameWatch };
