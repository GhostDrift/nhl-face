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
// the same reads. findGame picks one game off a scoreboard.

var API = 'https://api-web.nhle.com/v1';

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

// The game with id on a day's scoreboard, from the scoreboard read, or null.
function findGame(scoreboard, id) {
  return scoreboard.games.filter(function(g) { return g.id === id; })[0] || null;
}

module.exports = { xhrFeed: xhrFeed, findGame: findGame };
