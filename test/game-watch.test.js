var test = require('node:test');
var assert = require('node:assert');
var keys = require('message_keys');
var createGameWatch = require('../src/pkjs/game-watch').createGameWatch;
var memory = require('./memory-feed');
var f = require('./fixtures');

var NOW = Date.parse('2026-11-27T19:30:00-08:00');
var SEC = 1000;
var NAMES = {};
Object.keys(keys).forEach(function(name) { NAMES[keys[name]] = name; });

// A game watch on the in-memory feeds, at NOW, with the phone's settings from storage.
// reads logs each scoreboard read's time; sent, each message to the watch, by key name.
function setup(t, storage) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW });
  t.mock.method(console, 'log', function() {});
  var nhl = memory.emptyFeeds(), feed = memory.memoryFeed(nhl);
  var w = { nhl: nhl, reads: [], sent: [], ended: [] };
  w.watch = createGameWatch({
    feed: { scoreboard: function(date, callback) { w.reads.push(Date.now()); feed.scoreboard(date, callback); } },
    localStorage: f.fakeLocalStorage(storage || { goalVibe: 'both', goalAlert: 'banner', vibeOnPeriod: '1', vibeOnFinal: '1' }),
    send: function(msg) {
      var named = {};
      for (var k in msg) named[NAMES[k]] = msg[k];
      w.sent.push(named);
    }
  });
  w.start = function(team, game) { w.watch.watch(team, game, function(g) { w.ended.push(g.id); }); };
  return w;
}

// Lets time pass, a second at a time, with the feed's answers in between.
async function wait(t, ms) {
  for (var s = 0; s < ms; s += SEC) {
    t.mock.timers.tick(SEC);
    for (var i = 0; i < 3; i++) await new Promise(setImmediate);
  }
}

function liveGame(opts) {
  var g = memory.nhlGame({ id: 1, start: '2026-11-27T19:00:00-08:00', away: 'BOS', home: 'TOR' });
  g.gameState = 'LIVE';
  g.periodDescriptor = { number: 1, periodType: 'REG' };
  g.clock = { timeRemaining: '10:00', secondsRemaining: 600, inIntermission: false };
  for (var k in opts || {}) g[k] = opts[k];
  return g;
}

function score(g, team, scorer, listed) {
  if (g.awayTeam.abbrev === team) g.awayTeam.score++; else g.homeTeam.score++;
  if (listed === false) return;
  g.goals.push({ teamAbbrev: { default: team }, name: { default: scorer }, assists: [],
                 periodDescriptor: g.periodDescriptor, timeInPeriod: '08:00', strength: 'ev',
                 awayScore: g.awayTeam.score, homeScore: g.homeTeam.score });
}

test('a goal sends the game with its buzz and banner, without the refresh', async function(t) {
  var w = setup(t), g = liveGame();
  w.nhl.games.push(g);
  w.start('BOS', g);
  await wait(t, 20 * SEC);
  assert.deepStrictEqual(w.sent, [], 'the first look sends nothing');
  score(g, 'BOS', 'D. Pastrnak');
  await wait(t, 20 * SEC);
  assert.strictEqual(w.sent.length, 1);
  assert.strictEqual(w.sent[0].GoalScored, 1);
  assert.strictEqual(w.sent[0].GoalScorer, 'D. Pastrnak');
  assert.strictEqual(w.sent[0].GameLine2, 'BOS 1  @  TOR 0');
  assert.strictEqual(w.sent[0].RefreshMins, undefined);
});

// Lists team's goal that brought its score to n, by scorer, as the scoreboard does
// once it catches up.
function list(g, team, scorer, n) {
  var away = g.awayTeam.abbrev === team;
  g.goals.push({ teamAbbrev: { default: team }, name: { default: scorer }, assists: [],
                 periodDescriptor: g.periodDescriptor, timeInPeriod: '08:00', strength: 'ev',
                 awayScore: away ? n : g.awayTeam.score, homeScore: away ? g.homeTeam.score : n });
  g.goals.sort(function(x, y) { return (x.awayScore + x.homeScore) - (y.awayScore + y.homeScore); });
}

function goalBuzzes(w) {
  return w.sent.filter(function(m) { return m.GoalScored; });
}

test('a goal the scoreboard lists late shows nothing until its scorer can be shown', async function(t) {
  var w = setup(t), g = liveGame();
  w.nhl.games.push(g);
  w.start('BOS', g);
  await wait(t, 20 * SEC);
  score(g, 'BOS', 'D. Pastrnak', false);
  await wait(t, 60 * SEC);
  assert.deepStrictEqual(w.sent, [], 'no buzz and no new score before the scorer is listed');
  list(g, 'BOS', 'D. Pastrnak', 1);
  await wait(t, 20 * SEC);
  assert.strictEqual(w.sent.length, 1);
  assert.strictEqual(w.sent[0].GoalScored, 1);
  assert.strictEqual(w.sent[0].GoalScorer, 'D. Pastrnak');
  assert.strictEqual(w.sent[0].GameLine2, 'BOS 1  @  TOR 0');
  assert.strictEqual(w.sent[0].GoalScore, 'BOS 1  @  TOR 0');
});

test('two goals before the first is listed: each buzzes with its own banner, in order', async function(t) {
  var w = setup(t), g = liveGame();
  w.nhl.games.push(g);
  w.start('BOS', g);
  await wait(t, 20 * SEC);
  score(g, 'BOS', 'D. Pastrnak', false);
  await wait(t, 20 * SEC);
  score(g, 'BOS', 'B. Marchand', false);
  list(g, 'BOS', 'D. Pastrnak', 1);
  list(g, 'BOS', 'B. Marchand', 2);
  await wait(t, 20 * SEC);
  assert.strictEqual(goalBuzzes(w).length, 1);
  assert.strictEqual(w.sent[w.sent.length - 1].GoalScorer, 'D. Pastrnak');
  assert.strictEqual(w.sent[w.sent.length - 1].GameLine2, 'BOS 1  @  TOR 0', 'the second goal is held back');
  await wait(t, 25 * SEC);
  assert.strictEqual(goalBuzzes(w).length, 1, 'not while the first banner is up');
  await wait(t, 10 * SEC);
  var buzzes = goalBuzzes(w);
  assert.strictEqual(buzzes.length, 2, 'once the first banner goes away');
  assert.strictEqual(buzzes[1].GoalScorer, 'B. Marchand');
  assert.strictEqual(buzzes[1].GameLine2, 'BOS 2  @  TOR 0');
  await wait(t, 2 * 60 * SEC);
  assert.strictEqual(goalBuzzes(w).length, 2, 'no goal buzzes twice');
});

test('a goal while a banner is up waits for it to go away', async function(t) {
  var w = setup(t), g = liveGame();
  w.nhl.games.push(g);
  w.start('BOS', g);
  await wait(t, 20 * SEC);
  score(g, 'BOS', 'D. Pastrnak');
  await wait(t, 20 * SEC);
  assert.strictEqual(goalBuzzes(w).length, 1);
  var shownAt = Date.now();
  score(g, 'BOS', 'B. Marchand');
  await wait(t, 20 * SEC);
  assert.strictEqual(goalBuzzes(w).length, 1);
  await wait(t, 20 * SEC);
  var buzzes = goalBuzzes(w);
  assert.strictEqual(buzzes.length, 2);
  assert.strictEqual(buzzes[1].GoalScorer, 'B. Marchand');
  assert.ok(Date.now() - shownAt >= 30 * SEC);
});

test('a goal never listed is shown, without a banner, after about 3 minutes', async function(t) {
  var w = setup(t), g = liveGame();
  w.nhl.games.push(g);
  w.start('BOS', g);
  await wait(t, 20 * SEC);
  score(g, 'BOS', 'D. Pastrnak', false);
  await wait(t, 2 * 60 * SEC);
  assert.deepStrictEqual(w.sent, []);
  score(g, 'BOS', 'B. Marchand');
  await wait(t, 90 * SEC);
  var buzzes = goalBuzzes(w);
  assert.strictEqual(buzzes.length, 2);
  assert.strictEqual(buzzes[0].GoalScorer, undefined);
  assert.strictEqual(buzzes[0].GameLine2, 'BOS 1  @  TOR 0');
  assert.strictEqual(buzzes[1].GoalScorer, 'B. Marchand');
  assert.strictEqual(buzzes[1].GameLine2, 'BOS 2  @  TOR 0');
});

test('the other team\'s goal shows and buzzes at once, even with my goals held back', async function(t) {
  var w = setup(t), g = liveGame();
  w.nhl.games.push(g);
  w.start('BOS', g);
  await wait(t, 20 * SEC);
  score(g, 'BOS', 'D. Pastrnak');
  await wait(t, 20 * SEC);
  score(g, 'BOS', 'B. Marchand');
  await wait(t, 5 * SEC);
  score(g, 'TOR', 'A. Matthews');
  await wait(t, 15 * SEC);
  var last = w.sent[w.sent.length - 1];
  assert.strictEqual(last.GoalScored, 2);
  assert.strictEqual(last.GameLine2, 'BOS 1  @  TOR 1');
  assert.strictEqual(last.GoalScore, 'BOS 1  @  TOR 1', 'the banner up keeps in step');
  await wait(t, 20 * SEC);
  var mine = goalBuzzes(w).filter(function(m) { return m.GoalScored === 1; });
  assert.strictEqual(mine[1].GoalScorer, 'B. Marchand');
  assert.strictEqual(mine[1].GoalScore, 'BOS 2  @  TOR 1');
});

test('without the banner, a goal buzzes and shows at once', async function(t) {
  var w = setup(t, { goalVibe: 'mine', goalAlert: 'off' }), g = liveGame();
  w.nhl.games.push(g);
  w.start('BOS', g);
  await wait(t, 20 * SEC);
  score(g, 'BOS', 'D. Pastrnak', false);
  await wait(t, 20 * SEC);
  assert.strictEqual(w.sent.length, 1);
  assert.strictEqual(w.sent[0].GoalScored, 1);
  assert.strictEqual(w.sent[0].GameLine2, 'BOS 1  @  TOR 0');
});

test('held goals are still shown after the final horn', async function(t) {
  var w = setup(t), g = liveGame({ periodDescriptor: { number: 3, periodType: 'REG' } });
  w.nhl.games.push(g);
  w.start('BOS', g);
  await wait(t, 20 * SEC);
  score(g, 'BOS', 'D. Pastrnak', false);
  g.gameState = 'OFF';
  await wait(t, 20 * SEC);
  assert.deepStrictEqual(w.ended, [1]);
  assert.strictEqual(w.sent[w.sent.length - 1].GameLine2, 'BOS 0  @  TOR 0', 'the final waits on the goal too');
  list(g, 'BOS', 'D. Pastrnak', 1);
  await wait(t, 20 * SEC);
  var buzzes = goalBuzzes(w);
  assert.strictEqual(buzzes.length, 1);
  assert.strictEqual(buzzes[0].GoalScorer, 'D. Pastrnak');
  assert.strictEqual(buzzes[0].GameLine1, 'FINAL');
  assert.strictEqual(buzzes[0].GameLine2, 'BOS 1  @  TOR 0');
});

test('a full update shows the score held back too', function(t) {
  var w = setup(t), g = liveGame();
  var shown = { kind: 'live', game: g, scoreboard: g };
  w.watch.check('BOS', shown);
  score(g, 'BOS', 'D. Pastrnak', false);
  var result = w.watch.check('BOS', shown);
  assert.strictEqual(result.fields[keys.GoalScored], undefined);
  assert.strictEqual(result.fields[keys.GameLine2], 'BOS 0  @  TOR 0');
});

test('moving to another game drops the goals held back for the last one', async function(t) {
  var w = setup(t), bos = liveGame(), lak = liveGame({ id: 2, awayTeam: { abbrev: 'LAK', score: 0, sog: 0 },
                                                       homeTeam: { abbrev: 'EDM', score: 0, sog: 0 } });
  w.nhl.games.push(bos, lak);
  w.start('BOS', bos);
  await wait(t, 20 * SEC);
  score(bos, 'BOS', 'D. Pastrnak', false);
  await wait(t, 20 * SEC);
  w.start('LAK', lak);
  await wait(t, 20 * SEC);
  list(bos, 'BOS', 'D. Pastrnak', 1);
  await wait(t, 60 * SEC);
  assert.deepStrictEqual(w.sent, []);
});

test('the scoreboard is checked every 20 seconds, and less through an intermission', async function(t) {
  var w = setup(t), g = liveGame({ clock: { timeRemaining: '18:00', secondsRemaining: 1080, inIntermission: true } });
  w.nhl.games.push(g);
  w.start('BOS', g);
  await wait(t, 20 * SEC);
  await wait(t, 5 * 60 * SEC);
  var gaps = w.reads.slice(1).map(function(at, i) { return (at - w.reads[i]) / SEC; });
  assert.deepStrictEqual(gaps.slice(0, 2), [120, 120]);
  g.clock = { timeRemaining: '20:00', secondsRemaining: 1200, inIntermission: false };
  var before = w.reads.length;
  await wait(t, 3 * 60 * SEC);
  var after = w.reads.slice(before - 1);
  assert.ok(after.length >= 2);
  assert.strictEqual((after[after.length - 1] - after[after.length - 2]) / SEC, 20);
});

test('the final horn buzzes, calls ended once and stops polling', async function(t) {
  var w = setup(t), g = liveGame({ periodDescriptor: { number: 3, periodType: 'REG' } });
  w.nhl.games.push(g);
  w.start('BOS', g);
  await wait(t, 20 * SEC);
  g.gameState = 'OFF';
  await wait(t, 20 * SEC);
  assert.strictEqual(w.sent[w.sent.length - 1].GameBuzz, 2);
  assert.strictEqual(w.sent[w.sent.length - 1].GameLine1, 'FINAL');
  assert.deepStrictEqual(w.ended, [1]);
  var reads = w.reads.length;
  await wait(t, 2 * 60 * SEC);
  assert.strictEqual(w.reads.length, reads);
});

test('a suspended game ends the watching without sending anything', async function(t) {
  var w = setup(t), g = liveGame();
  w.nhl.games.push(g);
  w.start('BOS', g);
  await wait(t, 20 * SEC);
  g.gameState = 'OFF';
  g.gameScheduleState = 'SUSP';
  await wait(t, 20 * SEC);
  assert.deepStrictEqual(w.sent, []);
  assert.deepStrictEqual(w.ended, [1]);
});

test('watching the same game carries on; stop stops', async function(t) {
  var w = setup(t), g = liveGame();
  w.nhl.games.push(g);
  w.start('BOS', g);
  await wait(t, 10 * SEC);
  w.start('BOS', g);
  await wait(t, 10 * SEC);
  assert.strictEqual(w.reads.length, 1, 'the second watch didn\'t restart the 20 seconds');
  w.watch.stop();
  await wait(t, 60 * SEC);
  assert.strictEqual(w.reads.length, 1);
});

test('switching to another team\'s game partway doesn\'t buzz for what already happened', async function(t) {
  var w = setup(t), bos = liveGame(), lak = liveGame({ id: 2, awayTeam: { abbrev: 'LAK', score: 3, sog: 20 },
                                                       homeTeam: { abbrev: 'EDM', score: 1, sog: 15 } });
  w.nhl.games.push(bos, lak);
  w.start('BOS', bos);
  await wait(t, 20 * SEC);
  w.start('LAK', lak);
  await wait(t, 20 * SEC);
  assert.deepStrictEqual(w.sent, []);
});

test('check gives a full update the events since the last check', function(t) {
  var w = setup(t), g = liveGame();
  var shown = { kind: 'live', game: g, scoreboard: g };
  assert.strictEqual(w.watch.check('BOS', shown).changed, false);
  score(g, 'BOS', 'D. Pastrnak');
  var result = w.watch.check('BOS', shown);
  assert.strictEqual(result.changed, true);
  assert.strictEqual(result.fields[keys.GoalScored], 1);
  assert.strictEqual(result.fields[keys.GoalScorer], 'D. Pastrnak');
});
