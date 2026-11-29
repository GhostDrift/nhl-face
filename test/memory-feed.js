// A stand-in for the NHL feeds, with the same reads as nhl-feed.js's xhrFeed, served
// from games kept in memory. Tests change a game's fields as it's played, and each read
// returns a copy of what the feed would show then.
//
// The feeds, from nhl:
//   games: each game, from nhlGame, on both the season schedule and the scoreboard.
//   standings: the standings, as the NHL sends them.
//   bracket: the playoff bracket, or null for none.
//   down: reads that fail, such as 'schedule LAK', 'scoreboard' or 'standings'.

// A game on both the season schedule and the daily scoreboard. Fields in schedule
// override what the season schedule shows, since it lags the scoreboard.
function nhlGame(opts) {
  var start = new Date(opts.start);
  var g = {
    id: opts.id,
    season: 20262027,
    gameType: 2,
    gameDate: start.toLocaleDateString('en-CA'),
    startTimeUTC: start.toISOString(),
    gameState: 'FUT',
    gameScheduleState: 'OK',
    awayTeam: { abbrev: opts.away, score: 0, sog: 0 },
    homeTeam: { abbrev: opts.home, score: 0, sog: 0 },
    goals: [],
    schedule: {}
  };
  for (var k in opts) if (k !== 'start' && k !== 'away' && k !== 'home') g[k] = opts[k];
  return g;
}

function copy(x) { return JSON.parse(JSON.stringify(x)); }

function scoreboardView(g) {
  var s = copy(g);
  delete s.schedule;
  return s;
}

function scheduleView(g) {
  var s = scoreboardView(g);
  for (var k in g.schedule) s[k] = g.schedule[k];
  return s;
}

// What each read returns from nhl now, or null for a feed with nothing to send.
function views(nhl) {
  return {
    schedule: function(team) {
      return { games: nhl.games.filter(function(g) {
        return g.awayTeam.abbrev === team || g.homeTeam.abbrev === team;
      }).sort(function(a, b) { return Date.parse(a.startTimeUTC) - Date.parse(b.startTimeUTC); }).map(scheduleView) };
    },
    scoreboard: function(date) {
      return { games: nhl.games.filter(function(g) { return g.gameDate === date; }).map(scoreboardView) };
    },
    standings: function() { return copy(nhl.standings); },
    bracket: function() { return nhl.bracket ? copy(nhl.bracket) : null; }
  };
}

// The feed: answers each read on a later turn, as the network would.
function memoryFeed(nhl) {
  var view = views(nhl);
  function read(name, arg, callback) {
    setImmediate(function() {
      var down = nhl.down.some(function(d) { return d === name || d === name + ' ' + arg; });
      var data = down ? null : view[name](arg);
      if (!data) callback(new Error(name + ' ' + (arg || '') + (down ? ' is down' : ' has nothing')));
      else callback(null, data);
    });
  }
  return {
    schedule: function(team, callback) { read('schedule', team, callback); },
    scoreboard: function(date, callback) { read('scoreboard', date, callback); },
    standings: function(callback) { read('standings', '', callback); },
    bracket: function(season, callback) { read('bracket', season, callback); }
  };
}

function emptyFeeds() {
  return { games: [], standings: { standings: [] }, bracket: null, down: [] };
}

module.exports = { nhlGame: nhlGame, memoryFeed: memoryFeed, views: views, emptyFeeds: emptyFeeds };
