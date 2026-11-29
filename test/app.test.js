// The phone code end to end, through the fake phone and watch in phone.js: what the
// face shows and buzzes for as games are played.

var test = require('node:test');
var assert = require('node:assert');
var startPhone = require('./phone').startPhone;
var nhlGame = require('./phone').nhlGame;

var WHITE = 0xFFFFFF;
// The away look puts white where the main color goes.
function awayColors(face) { return face.ColorPrimary === WHITE; }

// Puts game g in period, with the clock running or in intermission.
function play(g, period, intermission) {
  g.gameState = 'LIVE';
  g.periodDescriptor = { number: period, periodType: 'REG', maxRegulationPeriods: 3 };
  g.clock = intermission ? { timeRemaining: '18:00', secondsRemaining: 1080, inIntermission: true }
                         : { timeRemaining: '12:00', secondsRemaining: 720, inIntermission: false };
}

function finish(g) {
  g.gameState = 'OFF';
  g.clock = null;
  g.gameOutcome = { lastPeriodType: 'REG' };
}

// The team's goal that brings the score to away-home.
function goal(g, team, scorer) {
  if (g.awayTeam.abbrev === team) g.awayTeam.score++; else g.homeTeam.score++;
  g.goals.push({ teamAbbrev: { default: team }, name: { default: scorer }, assists: [],
                 periodDescriptor: g.periodDescriptor, timeInPeriod: '08:00', strength: 'ev',
                 awayScore: g.awayTeam.score, homeScore: g.homeTeam.score });
}

test('the next game: opponent, where, and the team record', async function(t) {
  var phone = startPhone(t, { now: '2026-11-26T12:00:00-08:00', storage: { team: 'VGK' } });
  phone.nhl.games.push(nhlGame({ id: 1, start: '2026-11-27T19:00:00-08:00', away: 'VGK', home: 'SJS' }));
  phone.nhl.standings = { standings: [{ teamAbbrev: { default: 'VGK' }, wins: 14, losses: 6, otLosses: 3, points: 31,
                                        divisionName: 'Pacific', divisionSequence: 2, leagueSequence: 5 }] };
  await phone.ready();
  assert.strictEqual(phone.face.TeamAbbrev, 'VGK');
  assert.strictEqual(phone.face.GameState, 1);
  assert.strictEqual(phone.face.GameOpp, 'SJS');
  assert.strictEqual(phone.face.GameHome, 0);
  assert.strictEqual(phone.face.Record, '14-6-3');
  assert.strictEqual(phone.face.DivRank, '2nd');
  assert.strictEqual(phone.face.RefreshMins, 30);
  assert.ok(!awayColors(phone.face), 'home colors the day before an away game');
});

test('away colors on the day of an away game, unless turned off', async function(t) {
  var phone = startPhone(t, { now: '2026-11-27T12:00:00-08:00', storage: { team: 'VGK' } });
  phone.nhl.games.push(nhlGame({ id: 1, start: '2026-11-27T19:00:00-08:00', away: 'VGK', home: 'SJS' }));
  await phone.ready();
  assert.ok(awayColors(phone.face));
  await phone.settings({ ConfigTeam: 'VGK', ConfigAwayColors: false });
  assert.ok(!awayColors(phone.face));
});

test('a failed schedule fetch in an intermission keeps the away colors', async function(t) {
  var phone = startPhone(t, { now: '2026-11-27T19:45:00-08:00', storage: { team: 'VGK', team2: 'LAK' } });
  var vgk = nhlGame({ id: 1, start: '2026-11-27T19:00:00-08:00', away: 'VGK', home: 'SJS' });
  var lak = nhlGame({ id: 2, start: '2026-11-27T19:00:00-08:00', away: 'EDM', home: 'LAK' });
  play(vgk, 1, true);
  play(lak, 1, true);
  phone.nhl.games.push(vgk, lak);
  await phone.ready();
  assert.strictEqual(phone.face.TeamAbbrev, 'VGK');
  assert.ok(awayColors(phone.face));
  phone.nhl.down.push('/club-schedule-season/LAK/');
  await phone.wait(6);
  assert.strictEqual(phone.face.TeamAbbrev, 'VGK');
  assert.ok(awayColors(phone.face), 'still the away colors after the failed fetch');
});

test('two games at once: each final in turn, and the last to end stays up', async function(t) {
  var phone = startPhone(t, { now: '2026-11-27T19:05:00-08:00', storage: { team: 'VGK', team2: 'LAK' } });
  var vgk = nhlGame({ id: 1, start: '2026-11-27T19:00:00-08:00', away: 'VGK', home: 'SJS' });
  var lak = nhlGame({ id: 2, start: '2026-11-27T19:00:00-08:00', away: 'EDM', home: 'LAK' });
  play(vgk, 1);
  play(lak, 1);
  phone.nhl.games.push(vgk, lak);
  await phone.ready();
  assert.strictEqual(phone.face.TeamAbbrev, 'VGK', 'team 1 wins a shared puck drop');

  await phone.wait(140);
  finish(vgk);
  await phone.wait(1);
  assert.strictEqual(phone.face.TeamAbbrev, 'VGK');
  assert.strictEqual(phone.face.GameLine1, 'FINAL');

  await phone.wait(3);
  assert.strictEqual(phone.face.TeamAbbrev, 'LAK', 'on to the game still going');
  assert.strictEqual(phone.face.GameState, 2);

  await phone.wait(20);
  finish(lak);
  await phone.wait(1);
  assert.strictEqual(phone.face.TeamAbbrev, 'LAK');
  assert.strictEqual(phone.face.GameLine1, 'FINAL');

  await phone.wait(60);
  assert.strictEqual(phone.face.TeamAbbrev, 'LAK', 'the last final stays up after its hold');
  assert.strictEqual(phone.face.GameLine1, 'FINAL');
});

test('of two live games, the one that started first is shown', async function(t) {
  var phone = startPhone(t, { now: '2026-11-27T19:40:00-08:00', storage: { team: 'VGK', team2: 'LAK' } });
  var vgk = nhlGame({ id: 1, start: '2026-11-27T19:30:00-08:00', away: 'VGK', home: 'SJS' });
  var lak = nhlGame({ id: 2, start: '2026-11-27T19:00:00-08:00', away: 'EDM', home: 'LAK' });
  play(vgk, 1);
  play(lak, 1);
  phone.nhl.games.push(vgk, lak);
  await phone.ready();
  assert.strictEqual(phone.face.TeamAbbrev, 'LAK');
});

test('a live game beats another team\'s recent final', async function(t) {
  var phone = startPhone(t, { now: '2026-11-27T21:00:00-08:00', storage: { team: 'VGK', team2: 'LAK' } });
  var vgk = nhlGame({ id: 1, start: '2026-11-27T16:00:00-08:00', away: 'VGK', home: 'SJS' });
  var lak = nhlGame({ id: 2, start: '2026-11-27T19:30:00-08:00', away: 'EDM', home: 'LAK' });
  finish(vgk);
  play(lak, 2);
  phone.nhl.games.push(vgk, lak);
  await phone.ready();
  assert.strictEqual(phone.face.TeamAbbrev, 'LAK');
});

test('puck drop shows from the scoreboard before the schedule has it', async function(t) {
  var phone = startPhone(t, { now: '2026-11-27T18:50:00-08:00', storage: { team: 'VGK' } });
  var vgk = nhlGame({ id: 1, start: '2026-11-27T19:00:00-08:00', away: 'VGK', home: 'SJS' });
  phone.nhl.games.push(vgk);
  await phone.ready();
  assert.strictEqual(phone.face.GameState, 1);
  assert.strictEqual(phone.face.RefreshMins, 5);
  await phone.wait(10);
  play(vgk, 1);
  vgk.schedule = { gameState: 'FUT' };
  await phone.wait(1);
  assert.strictEqual(phone.face.GameState, 2);
  assert.strictEqual(phone.face.GameLine1, 'LIVE  1st 12:00');
});

test('a goal buzzes and shows its banner; the other team\'s buzzes when asked to', async function(t) {
  var phone = startPhone(t, { now: '2026-11-27T19:20:00-08:00',
                              storage: { team: 'VGK', goalVibe: 'both', goalAlert: 'banner' } });
  var vgk = nhlGame({ id: 1, start: '2026-11-27T19:00:00-08:00', away: 'VGK', home: 'SJS' });
  play(vgk, 1);
  phone.nhl.games.push(vgk);
  await phone.ready();
  assert.strictEqual(phone.buzzes().length, 0, 'joining mid-game doesn\'t buzz');

  goal(vgk, 'VGK', 'J. Eichel');
  await phone.wait(1);
  var mine = phone.buzzes()[0];
  assert.strictEqual(mine.GoalScored, 1);
  assert.strictEqual(mine.GoalScorer, 'J. Eichel');
  assert.strictEqual(mine.GoalScore, 'VGK 1  @  SJS 0');
  assert.strictEqual(phone.face.GameLine2, 'VGK 1  @  SJS 0');

  await phone.wait(2);
  goal(vgk, 'SJS', 'M. Celebrini');
  await phone.wait(1);
  assert.strictEqual(phone.buzzes()[1].GoalScored, 2);
});

test('period and final buzzes, when turned on', async function(t) {
  var phone = startPhone(t, { now: '2026-11-27T19:20:00-08:00',
                              storage: { team: 'VGK', vibeOnPeriod: '1', vibeOnFinal: '1' } });
  var vgk = nhlGame({ id: 1, start: '2026-11-27T19:00:00-08:00', away: 'VGK', home: 'SJS' });
  play(vgk, 1);
  phone.nhl.games.push(vgk);
  await phone.ready();
  play(vgk, 1, true);
  await phone.wait(1);
  assert.deepStrictEqual(phone.buzzes().map(function(m) { return m.GameBuzz; }), [1]);
  assert.strictEqual(phone.face.GameLine1, 'LIVE  1st INT');
  play(vgk, 3);
  await phone.wait(20);
  finish(vgk);
  await phone.wait(1);
  var buzzes = phone.buzzes().map(function(m) { return m.GameBuzz; });
  assert.strictEqual(buzzes[buzzes.length - 1], 2);
  assert.strictEqual(phone.face.GameLine1, 'FINAL');
});

test('a final stays up 6 hours from puck drop, then the next game', async function(t) {
  var phone = startPhone(t, { now: '2026-11-27T22:00:00-08:00', storage: { team: 'VGK' } });
  var vgk = nhlGame({ id: 1, start: '2026-11-27T19:00:00-08:00', away: 'VGK', home: 'SJS' });
  finish(vgk);
  phone.nhl.games.push(vgk, nhlGame({ id: 2, start: '2026-11-29T19:00:00-08:00', away: 'COL', home: 'VGK' }));
  await phone.ready();
  assert.strictEqual(phone.face.GameLine1, 'FINAL');
  await phone.wait(185);
  assert.strictEqual(phone.face.GameState, 1);
  assert.strictEqual(phone.face.GameOpp, 'COL');
  assert.strictEqual(phone.face.GameHome, 1);
});

test('picking a new team on the settings page shows it', async function(t) {
  var phone = startPhone(t, { now: '2026-11-27T12:00:00-08:00', storage: { team: 'VGK' } });
  await phone.ready();
  assert.strictEqual(phone.face.TeamName, 'GOLDEN KNIGHTS');
  await phone.settings({ ConfigTeam: 'LAK', ConfigAwayColors: true });
  assert.strictEqual(phone.face.TeamAbbrev, 'LAK');
  assert.strictEqual(phone.face.TeamName, 'KINGS');
});

test('with the Pebble app\'s own timeline, pins go straight to it, not to Rebble', async function(t) {
  var phone = startPhone(t, { now: '2026-11-27T18:00:00-08:00', storage: { team: 'VGK' }, localPins: true });
  var vgk = nhlGame({ id: 1, start: '2026-11-27T19:00:00-08:00', away: 'VGK', home: 'SJS' });
  phone.nhl.games.push(vgk);
  await phone.ready();
  assert.deepStrictEqual(Object.keys(phone.pins), ['nhl-game-1']);
  assert.strictEqual(phone.pins['nhl-game-1'].layout.title, 'VGK @ SJS');

  play(vgk, 3);
  await phone.wait(60);
  goal(vgk, 'VGK', 'J. Eichel');
  finish(vgk);
  await phone.wait(5);
  assert.deepStrictEqual(Object.keys(phone.pins), ['nhl-final-1'], 'the final pin replaces the upcoming pin');
  assert.strictEqual(phone.pins['nhl-final-1'].layout.scoreAway, '1');
  assert.deepStrictEqual(phone.requests.filter(function(r) { return /timeline-api/.test(r); }), []);
});

test('without its own timeline, pins go to Rebble\'s', async function(t) {
  var phone = startPhone(t, { now: '2026-11-27T18:00:00-08:00', storage: { team: 'VGK' }, timelineToken: 'token' });
  phone.nhl.games.push(nhlGame({ id: 1, start: '2026-11-27T19:00:00-08:00', away: 'VGK', home: 'SJS' }));
  await phone.ready();
  assert.deepStrictEqual(phone.requests.filter(function(r) { return /timeline-api/.test(r); }),
                         ['PUT https://timeline-api.rebble.io/v1/user/pins/nhl-game-1']);
});

test('in the playoffs, the series stands in for the stats', async function(t) {
  var phone = startPhone(t, { now: '2027-04-22T12:00:00-07:00', storage: { team: 'VGK' } });
  phone.nhl.games.push(
    nhlGame({ id: 1, start: '2027-04-10T19:00:00-07:00', away: 'VGK', home: 'SJS', gameState: 'OFF' }),
    nhlGame({ id: 2, start: '2027-04-22T19:00:00-07:00', away: 'SJS', home: 'VGK', gameType: 3,
              seriesStatus: { gameNumberOfSeries: 3 } }));
  phone.nhl.bracket = { rounds: [{ series: [{ roundNumber: 1, neededToWin: 4,
    topSeed: { abbrev: 'VGK', wins: 2 }, bottomSeed: { abbrev: 'SJS', wins: 0 } }] }] };
  await phone.ready();
  assert.strictEqual(phone.face.RecordLabel, 'ROUND 1');
  assert.strictEqual(phone.face.Record, 'LEAD 2-0');
  assert.strictEqual(phone.face.Points, '3');
  assert.strictEqual(phone.face.GameOpp, 'SJS');
});

test('a failed standings fetch still shows the game, leaving the stats as they were', async function(t) {
  var phone = startPhone(t, { now: '2026-11-27T12:00:00-08:00', storage: { team: 'VGK' } });
  phone.nhl.games.push(nhlGame({ id: 1, start: '2026-11-27T19:00:00-08:00', away: 'VGK', home: 'SJS' }));
  phone.nhl.down.push('/standings/');
  await phone.ready();
  assert.strictEqual(phone.face.GameState, 1);
  assert.strictEqual(phone.face.GameOpp, 'SJS');
  assert.strictEqual(phone.face.Record, '', 'still a new watch\'s empty record');
});

test('two quick goals listed late: the watch shows each scorer in turn, holding the score until then', async function(t) {
  var phone = startPhone(t, { now: '2026-11-27T19:20:00-08:00',
                              storage: { team: 'VGK', goalVibe: 'mine', goalAlert: 'banner' } });
  var vgk = nhlGame({ id: 1, start: '2026-11-27T19:00:00-08:00', away: 'VGK', home: 'SJS' });
  play(vgk, 1);
  phone.nhl.games.push(vgk);
  await phone.ready();
  vgk.awayTeam.score = 2;
  await phone.wait(1);
  assert.strictEqual(phone.face.GameLine2, 'VGK 0  @  SJS 0', 'no sign of the goals yet');
  assert.strictEqual(phone.buzzes().length, 0);
  ['J. Eichel', 'M. Stone'].forEach(function(scorer, i) {
    vgk.goals.push({ teamAbbrev: { default: 'VGK' }, name: { default: scorer }, assists: [],
                     periodDescriptor: vgk.periodDescriptor, timeInPeriod: '08:00', strength: 'ev',
                     awayScore: i + 1, homeScore: 0 });
  });
  await phone.wait(25 / 60);
  assert.strictEqual(phone.buzzes().length, 1);
  assert.strictEqual(phone.face.GoalScorer, 'J. Eichel');
  assert.strictEqual(phone.face.GameLine2, 'VGK 1  @  SJS 0');
  await phone.wait(40 / 60);
  var buzzes = phone.buzzes();
  assert.strictEqual(buzzes.length, 2);
  assert.strictEqual(buzzes[1].effects.buzz, 'goal');
  assert.strictEqual(phone.face.GoalScorer, 'M. Stone');
  assert.strictEqual(phone.face.GameLine2, 'VGK 2  @  SJS 0');
});

// Standings rows for teams, as { team: wins }.
function standingsFor(wins) {
  return { standings: Object.keys(wins).map(function(team, i) {
    return { teamAbbrev: { default: team }, wins: wins[team], losses: 5, otLosses: 2, points: wins[team] * 2 + 2,
             divisionName: 'Pacific', divisionSequence: i + 1, leagueSequence: i + 3 };
  }) };
}

test('moving to another team while the standings fetch fails shows that team\'s last known stats', async function(t) {
  var phone = startPhone(t, { now: '2026-11-27T21:25:00-08:00', storage: { team: 'VGK', team2: 'LAK' } });
  var vgk = nhlGame({ id: 1, start: '2026-11-27T19:00:00-08:00', away: 'VGK', home: 'SJS' });
  var lak = nhlGame({ id: 2, start: '2026-11-27T19:30:00-08:00', away: 'EDM', home: 'LAK' });
  play(vgk, 3);
  play(lak, 3);
  phone.nhl.games.push(vgk, lak);
  phone.nhl.standings = standingsFor({ VGK: 14, LAK: 11 });
  await phone.ready();
  assert.strictEqual(phone.face.TeamAbbrev, 'VGK');
  assert.strictEqual(phone.face.Record, '14-5-2');
  phone.nhl.down.push('/standings/');
  finish(vgk);
  await phone.wait(5);
  assert.strictEqual(phone.face.TeamAbbrev, 'LAK');
  assert.strictEqual(phone.face.Record, '11-5-2', 'the Kings\' record, not the Golden Knights\'');
  assert.strictEqual(phone.face.DivRank, '2nd');
});

test('in the playoffs, a failed bracket fetch keeps the series stats', async function(t) {
  var phone = startPhone(t, { now: '2027-04-22T12:00:00-07:00', storage: { team: 'VGK' } });
  phone.nhl.games.push(
    nhlGame({ id: 1, start: '2027-04-10T19:00:00-07:00', away: 'VGK', home: 'SJS', gameState: 'OFF' }),
    nhlGame({ id: 2, start: '2027-04-22T19:00:00-07:00', away: 'SJS', home: 'VGK', gameType: 3,
              seriesStatus: { gameNumberOfSeries: 3 } }));
  phone.nhl.bracket = { rounds: [{ series: [{ roundNumber: 1, neededToWin: 4,
    topSeed: { abbrev: 'VGK', wins: 2 }, bottomSeed: { abbrev: 'SJS', wins: 0 } }] }] };
  await phone.ready();
  assert.strictEqual(phone.face.RecordLabel, 'ROUND 1');
  phone.nhl.down.push('/playoff-series/');
  await phone.wait(31);
  assert.strictEqual(phone.face.RecordLabel, 'ROUND 1');
  assert.strictEqual(phone.face.Record, 'LEAD 2-0');
});

test('a game state the app doesn\'t know leaves the face as it was', async function(t) {
  var phone = startPhone(t, { now: '2026-11-28T15:30:00-08:00', storage: { team: 'VGK' } });
  var g = nhlGame({ id: 1, start: '2026-11-28T13:00:00-08:00', away: 'MTL', home: 'VGK' });
  play(g, 3);
  phone.nhl.games.push(g, nhlGame({ id: 2, start: '2026-11-30T19:00:00-08:00', away: 'VGK', home: 'SEA' }));
  await phone.ready();
  assert.strictEqual(phone.face.GameLine1, 'LIVE  3rd 12:00');
  g.gameState = 'OVER';
  await phone.wait(3);
  assert.strictEqual(phone.face.GameState, 2, 'not the next game');
  assert.strictEqual(phone.face.GameLine1, 'LIVE  3rd 12:00');
  finish(g);
  await phone.wait(1);
  assert.strictEqual(phone.face.GameLine1, 'FINAL');
});

test('while the shown game\'s state is unknown, the face doesn\'t move to another team', async function(t) {
  var phone = startPhone(t, { now: '2026-11-28T15:30:00-08:00', storage: { team: 'VGK', team2: 'LAK' } });
  var vgk = nhlGame({ id: 1, start: '2026-11-28T13:00:00-08:00', away: 'MTL', home: 'VGK' });
  var lak = nhlGame({ id: 2, start: '2026-11-28T14:00:00-08:00', away: 'ANA', home: 'LAK' });
  play(vgk, 3);
  play(lak, 2);
  phone.nhl.games.push(vgk, lak);
  await phone.ready();
  assert.strictEqual(phone.face.TeamAbbrev, 'VGK');
  vgk.gameState = 'OVER';
  await phone.wait(5);
  assert.strictEqual(phone.face.TeamAbbrev, 'VGK');
  assert.strictEqual(phone.face.GameLine1, 'LIVE  3rd 12:00');
  finish(vgk);
  await phone.wait(1);
  assert.strictEqual(phone.face.GameLine1, 'FINAL');
  await phone.wait(3);
  assert.strictEqual(phone.face.TeamAbbrev, 'LAK', 'on to the Kings once the final hold ends');
});
