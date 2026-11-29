// Choosing the shown team, from the followed teams' schedules, and remembering what the
// choice depends on between updates: the final hold, the last final, whether the shown
// team is away today, and the shown team itself. See GLOSSARY.md.
//
// Kept in localStorage, the phone's or a stand-in's:
//   finalHold: { id, until }, the last game seen to end and when its final hold ends.
//     Its id stays as the last final after the hold.
//   awayToday: { team, day, away }, the last answer for a team, for the day.
//   shownTeam: the last shown team.

var schedule = require('./schedule');
var teamGames = schedule.teamGames, nextOrDelayed = schedule.nextOrDelayed, awayToday = schedule.awayToday;

// How long the final hold lasts.
var FINAL_HOLD_MS = 2 * 60 * 1000;
// A game this close to puck drop, or past it and not started, is about to start: it
// beats a recent final, and its scoreboard is watched for puck drop.
var PUCK_DROP_WATCH_MS = 15 * 60 * 1000;

function startOf(game) {
  return Date.parse(game.startTimeUTC);
}

// The entry whose game, from gameOf, starts earliest, or with latest set, last. Ties
// go to the entry listed first, so team 1 wins a shared start time.
function byStart(entries, gameOf, latest) {
  var best = null;
  entries.forEach(function(e) {
    var game = gameOf(e);
    if (!game) return;
    var diff = best ? startOf(game) - startOf(gameOf(best)) : 0;
    if (!best || (latest ? diff > 0 : diff < 0)) best = e;
  });
  return best;
}

// A suspended game stays up like a recent final.
function ended(e) {
  return e.games.recentFinal || e.games.suspended;
}

// The entry whose ended game has the given id, if any.
function endedWith(entries, id) {
  return id && entries.filter(function(e) { return ended(e) && ended(e).id === id; })[0];
}

// The shown team module. choose and gameEnded are its interface.
function createShownTeam(deps) {
  var localStorage = deps.localStorage;

  function load(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
  }

  function aboutToStart(game, now) {
    return !!game && startOf(game) - now < PUCK_DROP_WATCH_MS;
  }

  // Whether team plays away today, from its schedule, remembered for the day. Without
  // the schedule, the last answer for the team today, else false.
  function awayFor(team, sched, now) {
    var day = new Date(now).toDateString();
    if (sched) {
      var away = awayToday(team, sched, now);
      localStorage.setItem('awayToday', JSON.stringify({ team: team, day: day, away: away }));
      return away;
    }
    var saved = load('awayToday');
    return !!saved && saved.team === team && saved.day === day && saved.away;
  }

  // Picks from entries, in the user's team order. While any followed team's game is in
  // a state the app doesn't know, the team already shown, so the face stays as it was.
  // Else the game in its final hold comes first. Then a live game, the one that
  // started first so an overlapping game waits its turn. Then a game about to start,
  // then the last final, else the final that started last. Then the delayed or next
  // game. With nothing at all to show, team 1.
  function pick(entries, now) {
    var last = localStorage.getItem('shownTeam');
    var unknown = entries.some(function(e) { return e.games.unknown; });
    if (unknown && entries.some(function(e) { return e.team === last; })) return last;
    var hold = load('finalHold');
    var held = hold && now < hold.until ? hold.id : null;
    return (endedWith(entries, held) ||
            byStart(entries, function(e) { return e.games.live; }) ||
            byStart(entries, function(e) { var g = nextOrDelayed(e.games); return aboutToStart(g, now) && g; }) ||
            endedWith(entries, hold && hold.id) ||
            byStart(entries, ended, true) ||
            byStart(entries, function(e) { return nextOrDelayed(e.games); }) ||
            entries[0]).team;
  }

  // The shown team now, from followed, the followed teams in order, and schedules,
  // their season schedules by abbreviation, missing any that couldn't be fetched.
  // Returns:
  //   team: the shown team. With any schedule missing, the team already shown, if
  //     still followed, else team 1, so the face doesn't switch on partial news.
  //   schedule, games: its schedule and teamGames' pick from it, or both null when
  //     any schedule is missing.
  //   away: whether it plays away today.
  //   others: the other followed teams, each { team, games }, empty when any
  //     schedule is missing.
  //   pollGame: the game whose scoreboard to watch: live, in a state the app doesn't
  //     know, or about to start. Null when there's none, or when any schedule is
  //     missing.
  function choose(followed, schedules, now) {
    var complete = followed.every(function(team) { return schedules[team]; });
    if (!complete) {
      var last = localStorage.getItem('shownTeam');
      var stay = followed.indexOf(last) >= 0 ? last : followed[0];
      return { team: stay, schedule: null, games: null, away: awayFor(stay, null, now), others: [], pollGame: null };
    }
    var entries = followed.map(function(team) {
      return { team: team, games: teamGames(schedules[team], now) };
    });
    var team = pick(entries, now);
    localStorage.setItem('shownTeam', team);
    var games = entries.filter(function(e) { return e.team === team; })[0].games;
    var upcoming = nextOrDelayed(games);
    return {
      team: team,
      schedule: schedules[team],
      games: games,
      away: awayFor(team, schedules[team], now),
      others: entries.filter(function(e) { return e.team !== team; }),
      pollGame: games.live || games.unknown || (aboutToStart(upcoming, now) ? upcoming : null)
    };
  }

  // Records that game, the shown game, just ended, starting its final hold. Returns
  // when the hold ends, for an update then.
  function gameEnded(game, now) {
    var until = now + FINAL_HOLD_MS;
    localStorage.setItem('finalHold', JSON.stringify({ id: game.id, until: until }));
    return until;
  }

  return { choose: choose, gameEnded: gameEnded };
}

module.exports = { createShownTeam: createShownTeam };
