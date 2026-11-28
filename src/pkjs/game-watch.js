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
//     watch's update, and changed, whether anything happened. A goal banner the
//     scoreboard doesn't list yet is sent on its own once it does.
//   watch(team, game, ended): polls the scoreboard for team's game, live or about to
//     start, sending the watch the game whenever something happens. Once the game is
//     over, or suspended, calls ended(game) once and stops. Watching the game already
//     watched carries on; another game replaces it.
//   stop(): stops polling.
//
// Messages sent while polling have just the game's fields and events, not the refresh
// interval, which the next full update sets.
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

// What the watch should buzz for, besides goals.
var BUZZ_PERIOD = 1, BUZZ_FINAL = 2;
// Which team a goal buzz is for.
var GOAL_MINE = 1, GOAL_OPP = 2;
// While a game is live, check the scoreboard this often between the regular
// once-a-minute updates. The NHL feed is cached for about this long, so faster
// polling would just fetch the same data again.
var LIVE_POLL_MS = 20 * 1000;
// During intermission, check this often until its last few minutes.
var INTERMISSION_POLL_MS = 2 * 60 * 1000;
var INTERMISSION_END_SECS = 150;
// How many times to check for a goal that's in the score but not the goal list yet,
// LIVE_POLL_MS apart.
var GOAL_BANNER_TRIES = 9;

// Adds what game-events found, from check or bannerFor, to msg for the watch.
function addEvents(msg, events) {
  if (events.goal) msg[keys.GoalScored] = events.goal === 'mine' ? GOAL_MINE : GOAL_OPP;
  var banner = events.banner;
  if (banner && banner.scorer !== undefined) {
    msg[keys.GoalScorer] = banner.scorer;
    msg[keys.GoalAssists] = banner.assists;
    msg[keys.GoalTime] = banner.time;
    msg[keys.GoalBannerSecs] = banner.secs;
  }
  if (banner) msg[keys.GoalScore] = banner.score;
  if (events.stage) msg[keys.GameBuzz] = events.stage === 'period' ? BUZZ_PERIOD : BUZZ_FINAL;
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

  // Sends the banner for team's goal that brought its score to score once the
  // scoreboard lists it, checking again a few times, unless the team scores again first.
  function sendBannerLater(team, game, score, tries) {
    setTimeout(function() {
      scoreboardGame(game, function(found) {
        var now = Date.now();
        var result = gameEvents.bannerFor(loadLastSeen(), team, game.id, found, score, settings.read(localStorage), now);
        if (result.outdated) return;
        if (result.banner) {
          saveLastSeen(result.lastSeen);
          var msg = {};
          addEvents(msg, result);
          send(msg);
        } else if (tries > 1) {
          sendBannerLater(team, game, score, tries - 1);
        }
      });
    }, LIVE_POLL_MS);
  }

  function check(team, shown) {
    var events = gameEvents.check(loadLastSeen(), team, shown, settings.read(localStorage), Date.now());
    saveLastSeen(events.lastSeen);
    var fields = {};
    addEvents(fields, events);
    if (events.bannerWaiting !== null) sendBannerLater(team, shown.game, events.bannerWaiting, GOAL_BANNER_TRIES);
    return { fields: fields, changed: events.changed };
  }

  function stop() {
    if (poll) clearTimeout(poll.timer);
    poll = null;
  }

  function watch(team, game, ended) {
    if (poll && poll.team === team && poll.id === game.id) return;
    stop();
    var mine = poll = { team: team, id: game.id, timer: null };
    function tick() {
      scoreboardGame(game, function(found) {
        if (poll !== mine) return;
        // A suspended game is over for now, though not finished, so it ends the
        // polling without any events.
        var over = found && (isOver(found) || isCalledOff(found));
        var shown = shownGame(null, found);
        if (shown.kind === 'live' || shown.kind === 'final') {
          var result = check(team, shown);
          if (result.changed) {
            var msg = gameFields(team, shown, settings.read(localStorage));
            for (var k in result.fields) msg[k] = result.fields[k];
            send(msg);
          }
        }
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
