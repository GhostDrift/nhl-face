var Clay = require('pebble-clay');
var clayConfig = require('./config');
var settings = require('./settings');
var timeline = require('./timeline');
var pins = timeline.createPins({ timeline: timeline.phoneTimeline(Pebble), localStorage: localStorage });
var shownTeam = require('./shown-team').createShownTeam({ localStorage: localStorage });
var getPlayoffSeasonId = require('./schedule').getPlayoffSeasonId;
var faceMessage = require('./face-message').faceMessage;
var shownGame = require('./schedule').shownGame;
var nhlFeed = require('./nhl-feed');

// Runs in the settings page: shows only the picked teams' Classic colors options.
function clayCustom() {
  var clay = this;
  var pickers = ['ConfigTeam', 'ConfigTeam2', 'ConfigTeam3'];
  function sync() {
    var shown = pickers.map(function(key) {
      return 'ConfigClassic' + clay.getItemByMessageKey(key).get();
    });
    clay.getAllItems().forEach(function(item) {
      if (!/^ConfigClassic/.test(item.messageKey || '')) return;
      if (shown.indexOf(item.messageKey) >= 0) item.show(); else item.hide();
    });
  }
  clay.on(clay.EVENTS.AFTER_BUILD, function() {
    pickers.forEach(function(key) {
      clay.getItemByMessageKey(key).on('change', sync);
    });
    sync();
  });
}

var clay = new Clay(clayConfig, clayCustom, { autoHandleEvents: false });

var feed = nhlFeed.rememberingFeed(nhlFeed.xhrFeed(), localStorage);
var gameWatch = require('./game-watch').createGameWatch({ feed: feed, localStorage: localStorage, send: sendToWatch });

// Everything picked on the settings page.
function getSettings() {
  return settings.read(localStorage);
}

// Calls back with the scoreboard entry for game, or null.
function getScoreboardGame(game, callback) {
  feed.scoreboard(game.gameDate, function(err, data) {
    if (err) console.log(err.message);
    callback(err ? null : nhlFeed.findGame(data, game.id));
  });
}

// Starts the final hold for the shown game that just ended, with an update now to show
// its final and another when the hold ends to move on.
function gameEnded(game) {
  var until = shownTeam.gameEnded(game, Date.now());
  setTimeout(update, until - Date.now() + 1000);
  update();
}

function sendToWatch(msg) {
  Pebble.sendAppMessage(msg, function() {
    console.log('Sent update to watch');
  }, function(e) {
    console.log('Failed to send update: ' + JSON.stringify(e));
  });
}

// Every team's W-L-OTL record from the standings, by abbreviation. Empty without them.
function teamRecords(standings) {
  var records = {};
  (standings ? standings.standings : []).forEach(function(s) {
    records[s.teamAbbrev.default] = s.wins + '-' + s.losses + '-' + s.otLosses;
  });
  return records;
}

// The watch model, such as 'emery'.
function platform() {
  var info = Pebble.getActiveWatchInfo && Pebble.getActiveWatchInfo();
  return info ? info.platform : null;
}

// Sends the watch everything for the shown team, from choice, what shownTeam.choose
// picked. Without its schedule the game stays as it is.
function showTeam(choice, standings) {
  var team = choice.team;
  var input = { team: team, games: choice.games, scoreboard: null, standings: standings, bracket: null,
                settings: getSettings(), platform: platform(), others: choice.others,
                awayToday: choice.away, now: Date.now() };
  if (!choice.schedule) {
    sendToWatch(faceMessage(input));
    return;
  }

  // Adds the game, and the playoff stats from bracket if given, and sends it all.
  function showGame(bracket) {
    input.bracket = bracket;
    input.now = Date.now();
    function finish(scoreboard) {
      input.scoreboard = scoreboard;
      var msg = faceMessage(input);
      var events = gameWatch.check(team, shownGame(input.games, scoreboard)).fields;
      for (var k in events) msg[k] = events[k];
      sendToWatch(msg);
    }
    var game = choice.pollGame;
    if (!game) {
      gameWatch.stop();
      finish(null);
      return;
    }
    gameWatch.watch(team, game, gameEnded);
    // The schedule lacks the period clock and lags at puck drop, so check the
    // daily scoreboard too.
    getScoreboardGame(game, finish);
  }

  var season = getPlayoffSeasonId(choice.schedule);
  if (!season) {
    showGame(null);
    return;
  }
  feed.bracket(season, function(err, data) {
    if (err) console.log(err.message);
    showGame(err ? null : data);
  });
}

// Fetches every followed team's schedule, keeps the pins, and shows the team
// shownTeam picks.
function update() {
  var followed = getSettings().followedTeams;
  var standings = null, schedules = {};
  var pending = followed.length + 1;
  function done() {
    if (--pending > 0) return;
    var now = Date.now();
    var choice = shownTeam.choose(followed, schedules, now);
    if (choice.schedule) pins.sync(schedules, teamRecords(standings), getSettings().pinsOn, now);
    showTeam(choice, standings);
  }

  feed.standings(function(err, data) {
    if (err) console.log(err.message); else standings = data;
    done();
  });
  followed.forEach(function(team) {
    feed.schedule(team, function(err, data) {
      if (err) console.log(err.message); else schedules[team] = data;
      done();
    });
  });
}

Pebble.addEventListener('ready', function() {
  update();
});

Pebble.addEventListener('appmessage', function(e) {
  if (e.payload.RequestUpdate !== undefined) update();
});

Pebble.addEventListener('showConfiguration', function() {
  Pebble.openURL(clay.generateUrl());
});

Pebble.addEventListener('webviewclosed', function(e) {
  if (!e || !e.response) return;
  settings.saveFromConfig(localStorage, clay.getSettings(e.response));
  update();
});
