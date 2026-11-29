// The NHL's feeds, as the app reads them. Each read calls back with an error, or null
// and the feed's data:
//   schedule(team, callback): the team's season schedule, { games }.
//   scoreboard(date, callback): the day's scoreboard, { games }, with each game's
//     clock, shots and goal list. date is a game's gameDate, such as '2026-11-27'.
//   standings(callback): the league standings, { standings }.
//   bracket(season, callback): the season's playoff bracket, { rounds }. season is
//     the NHL's season id, such as 20252026.
//
// xhrFeed reads them from the NHL's web API, on the phone. Tests use a stand-in with
// the same reads. rememberingFeed wraps either, keeping the last standings and
// brackets for when a fetch fails. findGame picks one game off a scoreboard.

var API = 'https://api-web.nhle.com/v1';
// Remembered standings are used for this long. A team's record changes only when it
// plays, so a few hours' old copy is almost always right, but after a day it likely
// isn't.
var STANDINGS_KEEP_MS = 24 * 60 * 60 * 1000;

function getJSON(url, callback) {
  var xhr = new XMLHttpRequest();
  xhr.onload = function() {
    if (xhr.status !== 200) {
      callback(new Error('HTTP ' + xhr.status + ' for ' + url));
      return;
    }
    try {
      callback(null, JSON.parse(xhr.responseText));
    } catch (e) {
      callback(e);
    }
  };
  xhr.onerror = function() { callback(new Error('Network error for ' + url)); };
  xhr.ontimeout = xhr.onerror;
  xhr.open('GET', url);
  xhr.timeout = 15000;
  xhr.send();
}

function xhrFeed() {
  return {
    schedule: function(team, callback) { getJSON(API + '/club-schedule-season/' + team + '/now', callback); },
    scoreboard: function(date, callback) { getJSON(API + '/score/' + date, callback); },
    standings: function(callback) { getJSON(API + '/standings/now', callback); },
    bracket: function(season, callback) { getJSON(API + '/playoff-series/carousel/' + season + '/', callback); }
  };
}

// The standings with just what the face and pins use from each team's row.
function trimStandings(data) {
  return { standings: data.standings.map(function(s) {
    return { teamAbbrev: { default: s.teamAbbrev.default }, wins: s.wins, losses: s.losses, otLosses: s.otLosses,
             points: s.points, divisionName: s.divisionName, divisionSequence: s.divisionSequence,
             leagueSequence: s.leagueSequence, clinchIndicator: s.clinchIndicator };
  }) };
}

function trimSeed(seed) {
  return seed && { abbrev: seed.abbrev, wins: seed.wins };
}

// The bracket with just what the face uses from each series.
function trimBracket(data) {
  return { rounds: data.rounds.map(function(round) {
    return { series: round.series.map(function(s) {
      return { roundNumber: s.roundNumber, neededToWin: s.neededToWin,
               topSeed: trimSeed(s.topSeed), bottomSeed: trimSeed(s.bottomSeed) };
    }) };
  }) };
}

// feed, with the standings and playoff bracket remembered in localStorage, the
// phone's or a stand-in's, so a fetch that fails gives the last ones fetched:
// standings up to STANDINGS_KEEP_MS old, and a season's bracket however old, since a
// series stands until its next game is played. The schedule and scoreboard are read
// as they are. Kept:
//   lastStandings: { at, data }, the last standings fetched and when.
//   lastBracket: { season, data }, the last bracket fetched and its season.
function rememberingFeed(feed, localStorage) {
  function load(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
  }
  return {
    schedule: feed.schedule,
    scoreboard: feed.scoreboard,
    standings: function(callback) {
      feed.standings(function(err, data) {
        if (!err) {
          data = trimStandings(data);
          localStorage.setItem('lastStandings', JSON.stringify({ at: Date.now(), data: data }));
          callback(null, data);
          return;
        }
        var kept = load('lastStandings');
        if (kept && Date.now() - kept.at <= STANDINGS_KEEP_MS) {
          console.log(err.message + '; using the standings from ' + new Date(kept.at).toISOString());
          callback(null, kept.data);
        } else {
          callback(err);
        }
      });
    },
    bracket: function(season, callback) {
      feed.bracket(season, function(err, data) {
        if (!err) {
          data = trimBracket(data);
          localStorage.setItem('lastBracket', JSON.stringify({ season: season, data: data }));
          callback(null, data);
          return;
        }
        var kept = load('lastBracket');
        if (kept && kept.season === season) {
          console.log(err.message + '; using the last bracket fetched');
          callback(null, kept.data);
        } else {
          callback(err);
        }
      });
    }
  };
}

// The game with id on a day's scoreboard, from the scoreboard read, or null.
function findGame(scoreboard, id) {
  return scoreboard.games.filter(function(g) { return g.id === id; })[0] || null;
}

module.exports = { xhrFeed: xhrFeed, rememberingFeed: rememberingFeed, findGame: findGame };
