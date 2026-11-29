var test = require('node:test');
var assert = require('node:assert');
var rememberingFeed = require('../src/pkjs/nhl-feed').rememberingFeed;
var memory = require('./memory-feed');
var f = require('./fixtures');

var NOW = Date.parse('2026-11-27T19:00:00-08:00');
var H = 60 * 60 * 1000;

function row(team, wins) {
  return { teamAbbrev: { default: team }, teamName: { default: 'Long name' }, wins: wins, losses: 5, otLosses: 2,
           points: wins * 2 + 2, divisionName: 'Pacific', divisionSequence: 1, leagueSequence: 4,
           clinchIndicator: null, goalFor: 60, streakCode: 'W' };
}

function bracket(wins) {
  return { rounds: [{ roundNumber: 1, roundLabel: 'Round 1', series: [{ roundNumber: 1, neededToWin: 4, seriesLetter: 'A',
           topSeed: { abbrev: 'VGK', wins: wins, logo: 'https://example.com/vgk.svg' },
           bottomSeed: { abbrev: 'SJS', wins: 0, logo: 'https://example.com/sjs.svg' } }] }] };
}

// A remembering feed over the in-memory feeds, at NOW, and a way to read it.
function setup(t) {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  t.mock.method(console, 'log', function() {});
  var nhl = memory.emptyFeeds(), ls = f.fakeLocalStorage();
  var feed = rememberingFeed(memory.memoryFeed(nhl), ls);
  function read(name, arg) {
    return new Promise(function(resolve) {
      var done = function(err, data) { resolve({ err: err, data: data }); };
      if (arg === undefined) feed[name](done); else feed[name](arg, done);
    });
  }
  return { nhl: nhl, localStorage: ls, feed: feed, read: read };
}

test('standings that fail to come back are the last ones fetched', async function(t) {
  var s = setup(t);
  s.nhl.standings = { standings: [row('VGK', 14), row('LAK', 12)] };
  assert.strictEqual((await s.read('standings')).data.standings.length, 2);
  s.nhl.down.push('standings');
  var r = await s.read('standings');
  assert.strictEqual(r.err, null);
  assert.deepStrictEqual(r.data.standings.map(function(x) { return x.teamAbbrev.default; }), ['VGK', 'LAK']);
  assert.strictEqual(r.data.standings[1].wins, 12);
});

test('only the fields the face uses are kept', async function(t) {
  var s = setup(t);
  s.nhl.standings = { standings: [row('VGK', 14)] };
  await s.read('standings');
  s.nhl.down.push('standings');
  assert.deepStrictEqual((await s.read('standings')).data.standings[0], {
    teamAbbrev: { default: 'VGK' }, wins: 14, losses: 5, otLosses: 2, points: 30, divisionName: 'Pacific',
    divisionSequence: 1, leagueSequence: 4, clinchIndicator: null
  });
});

test('fresh standings replace the remembered ones', async function(t) {
  var s = setup(t);
  s.nhl.standings = { standings: [row('VGK', 14)] };
  await s.read('standings');
  s.nhl.standings = { standings: [row('VGK', 15)] };
  await s.read('standings');
  s.nhl.down.push('standings');
  assert.strictEqual((await s.read('standings')).data.standings[0].wins, 15);
});

test('standings over a day old aren\'t used, nor any never fetched', async function(t) {
  var s = setup(t);
  s.nhl.down.push('standings');
  assert.ok((await s.read('standings')).err, 'never fetched');
  s.nhl.down = [];
  s.nhl.standings = { standings: [row('VGK', 14)] };
  await s.read('standings');
  s.nhl.down.push('standings');
  t.mock.timers.setTime(NOW + 23 * H);
  assert.strictEqual((await s.read('standings')).err, null, 'under a day');
  t.mock.timers.setTime(NOW + 25 * H);
  assert.ok((await s.read('standings')).err, 'over a day');
});

test('a playoff bracket that fails to come back is the last one fetched for its season, however old', async function(t) {
  var s = setup(t);
  s.nhl.bracket = bracket(2);
  await s.read('bracket', 20262027);
  s.nhl.down.push('bracket');
  t.mock.timers.setTime(NOW + 5 * 24 * H);
  var r = await s.read('bracket', 20262027);
  assert.strictEqual(r.err, null);
  assert.deepStrictEqual(r.data, { rounds: [{ series: [{ roundNumber: 1, neededToWin: 4,
    topSeed: { abbrev: 'VGK', wins: 2 }, bottomSeed: { abbrev: 'SJS', wins: 0 } }] }] });
  assert.ok((await s.read('bracket', 20272028)).err, 'not for another season');
});

test('the schedule and scoreboard aren\'t remembered', async function(t) {
  var s = setup(t);
  s.nhl.games.push(memory.nhlGame({ id: 1, start: '2026-11-27T19:00:00-08:00', away: 'VGK', home: 'SJS' }));
  await s.read('schedule', 'VGK');
  await s.read('scoreboard', '2026-11-27');
  s.nhl.down.push('schedule', 'scoreboard');
  assert.ok((await s.read('schedule', 'VGK')).err);
  assert.ok((await s.read('scoreboard', '2026-11-27')).err);
});
