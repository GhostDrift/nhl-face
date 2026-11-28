var test = require('node:test');
var assert = require('node:assert');
var events = require('../src/pkjs/game-events');
var shownGame = require('../src/pkjs/schedule').shownGame;
var f = require('./fixtures');
var NOW = f.NOW;

var SETTINGS = { goalVibe: 'both', goalBanner: true, bannerSecs: 30, vibeOnPeriod: true, vibeOnFinal: true };

function settings(over) {
  var s = {};
  for (var k in SETTINGS) s[k] = SETTINGS[k];
  for (k in over || {}) s[k] = over[k];
  return s;
}

// A scoreboard entry for BOS @ TOR: period, scores, intermission, and goals listed.
function board(period, away, home, opts) {
  opts = opts || {};
  return {
    id: 7, gameDate: '2026-11-24', gameState: opts.state || 'LIVE',
    awayTeam: { abbrev: 'BOS', score: away }, homeTeam: { abbrev: 'TOR', score: home },
    periodDescriptor: { number: period, periodType: period > 3 ? 'OT' : 'REG' },
    clock: { inIntermission: !!opts.intermission },
    goals: opts.goals || []
  };
}

// The shown game for scoreboard entry b, live or over.
function live(b) {
  return shownGame(null, b);
}

// The shown game for b as the schedule's recent final, without the scoreboard.
function final(b) {
  return shownGame({ live: null, suspended: null, recentFinal: b, delayed: null, next: null }, null);
}

function goal(away, home, extra) {
  var g = { teamAbbrev: { default: 'BOS' }, awayScore: away, homeScore: home, name: { default: 'D. Pastrnak' },
            assists: [{ name: { default: 'B. Marchand' } }], periodDescriptor: { number: 2, periodType: 'REG' },
            timeInPeriod: '05:12', strength: 'ev' };
  for (var k in extra || {}) g[k] = extra[k];
  return g;
}

// Runs check over each scoreboard snapshot in turn, as BOS, returning each result.
function run(snapshots, s, games) {
  var seen = null;
  return snapshots.map(function(b) {
    var r = events.check(seen, 'BOS', (games || live)(b), s || SETTINGS, NOW);
    seen = r.lastSeen;
    return r;
  });
}

test('the first look at a game buzzes for nothing', function() {
  var r = run([board(2, 3, 1)])[0];
  assert.strictEqual(r.goal, null);
  assert.strictEqual(r.stage, null);
  assert.strictEqual(r.changed, false);
});

test('a goal for my team buzzes, and its banner shows once listed', function() {
  var r = run([board(2, 0, 0), board(2, 1, 0, { goals: [goal(1, 0)] })])[1];
  assert.strictEqual(r.goal, 'mine');
  assert.deepStrictEqual(r.banner, { scorer: 'D. Pastrnak', assists: 'B. Marchand', time: '2nd 05:12',
                                     score: 'BOS 1  @  TOR 0', secs: 30 });
  assert.strictEqual(r.line, 'BOS 1  @  TOR 0');
  assert.strictEqual(r.nextCheck, null);
  assert.strictEqual(r.changed, true);
});

test('goal tags: power play, short handed, empty net', function() {
  var r = run([board(3, 0, 0), board(3, 1, 0, { goals: [goal(1, 0, { strength: 'pp', goalModifier: 'awarded-empty-net', assists: [] })] })])[1];
  assert.strictEqual(r.banner.time, '2nd 05:12 PP EN');
  assert.strictEqual(r.banner.assists, 'Unassisted');
});

// Checks each scoreboard snapshot as BOS at its time, from [snapshot, ms after NOW].
function runAt(steps, s) {
  var seen = null;
  return steps.map(function(step) {
    var r = events.check(seen, 'BOS', live(step[0]), s || SETTINGS, NOW + step[1]);
    seen = r.lastSeen;
    return r;
  });
}

test('a goal not listed yet is held back, buzz and score, until its scorer is', function() {
  var rs = runAt([[board(2, 0, 0), 0], [board(2, 1, 0), 20000], [board(2, 1, 0, { goals: [goal(1, 0)] }), 40000]]);
  assert.strictEqual(rs[1].goal, null);
  assert.strictEqual(rs[1].banner, null);
  assert.strictEqual(rs[1].changed, false);
  assert.strictEqual(rs[1].line, 'BOS 0  @  TOR 0');
  assert.strictEqual(rs[1].nextCheck, NOW + 40000);
  assert.strictEqual(rs[2].goal, 'mine');
  assert.strictEqual(rs[2].banner.scorer, 'D. Pastrnak');
  assert.strictEqual(rs[2].line, 'BOS 1  @  TOR 0');
});

test('goals waiting are shown in order, each once the banner before goes away', function() {
  var both = board(2, 2, 0, { goals: [goal(1, 0), goal(2, 0, { name: { default: 'B. Marchand' } })] });
  var rs = runAt([[board(2, 0, 0), 0], [board(2, 2, 0), 20000], [both, 40000], [both, 60000], [both, 70000]]);
  assert.strictEqual(rs[2].banner.scorer, 'D. Pastrnak');
  assert.strictEqual(rs[2].line, 'BOS 1  @  TOR 0');
  assert.strictEqual(rs[2].nextCheck, NOW + 70000, 'when the banner goes away');
  assert.strictEqual(rs[3].goal, null, 'the banner is still up');
  assert.strictEqual(rs[4].goal, 'mine');
  assert.strictEqual(rs[4].banner.scorer, 'B. Marchand');
  assert.strictEqual(rs[4].line, 'BOS 2  @  TOR 0');
  assert.strictEqual(rs[4].nextCheck, null);
});

test('a goal never listed is shown without its banner after 3 minutes', function() {
  var rs = runAt([[board(2, 0, 0), 0], [board(2, 1, 0), 20000], [board(2, 1, 0), 199000], [board(2, 1, 0), 200000]]);
  assert.strictEqual(rs[2].goal, null);
  assert.strictEqual(rs[3].goal, 'mine');
  assert.strictEqual(rs[3].banner, null);
  assert.strictEqual(rs[3].line, 'BOS 1  @  TOR 0');
});

test('a goal taken back is no longer waiting', function() {
  var rs = runAt([[board(2, 0, 0), 0], [board(2, 1, 0), 20000], [board(2, 0, 0), 40000]]);
  assert.strictEqual(rs[2].nextCheck, null);
  assert.strictEqual(rs[2].line, 'BOS 0  @  TOR 0');
});

test('joining a game partway shows its score as it is', function() {
  var r = runAt([[board(2, 3, 1), 0]])[0];
  assert.strictEqual(r.line, 'BOS 3  @  TOR 1');
  assert.strictEqual(r.nextCheck, null);
});

test('the banner score updates when the other team scores while it shows', function() {
  var rs = run([board(2, 0, 0), board(2, 1, 0, { goals: [goal(1, 0)] }), board(2, 1, 1)]);
  assert.strictEqual(rs[2].goal, 'opp');
  assert.deepStrictEqual(rs[2].banner, { score: 'BOS 1  @  TOR 1' });
});

test('goal buzzes follow the goal vibe setting', function() {
  var snaps = [board(2, 0, 0), board(2, 0, 1), board(2, 1, 1, { goals: [goal(1, 1)] })];
  var mine = run(snaps, settings({ goalVibe: 'mine' }));
  assert.strictEqual(mine[1].goal, null);
  assert.strictEqual(mine[1].changed, true);
  assert.strictEqual(mine[2].goal, 'mine');
  var off = run(snaps, settings({ goalVibe: 'off', goalBanner: false }));
  assert.strictEqual(off[2].goal, null);
  assert.strictEqual(off[2].banner, null);
  assert.strictEqual(off[2].changed, true);
});

test('periods starting and ending buzz, if turned on', function() {
  var snaps = [board(1, 0, 0), board(1, 0, 0, { intermission: true }), board(2, 0, 0)];
  var on = run(snaps);
  assert.deepStrictEqual(on.map(function(r) { return r.stage; }), [null, 'period', 'period']);
  var off = run(snaps, settings({ vibeOnPeriod: false }));
  assert.deepStrictEqual(off.map(function(r) { return r.stage; }), [null, null, null]);
  assert.strictEqual(off[1].changed, true);
});

test('the final horn buzzes only for a game seen being played', function() {
  var seen = run([board(3, 2, 1)])[0].lastSeen;
  var r = events.check(seen, 'BOS', final(board(3, 2, 1, { state: 'OFF' })), SETTINGS, NOW);
  assert.strictEqual(r.stage, 'final');
  r = events.check(null, 'BOS', final(board(3, 2, 1, { state: 'OFF' })), SETTINGS, NOW);
  assert.strictEqual(r.stage, null);
});

test('a suspended game never counts as ending', function() {
  var seen = run([board(2, 1, 1)])[0].lastSeen;
  var b = board(2, 1, 1, { state: 'OFF' });
  var susp = shownGame({ live: null, suspended: b, recentFinal: null, delayed: null, next: null }, null);
  var r = events.check(seen, 'BOS', susp, SETTINGS, NOW);
  assert.strictEqual(r.stage, null);
  assert.strictEqual(r.changed, false);
  assert.deepStrictEqual(r.lastSeen.stage, seen.stage);
});

test('periodLabel names overtimes and the shootout', function() {
  assert.strictEqual(events.periodLabel({ number: 1, periodType: 'REG' }), '1st');
  assert.strictEqual(events.periodLabel({ number: 4, periodType: 'OT' }), 'OT');
  assert.strictEqual(events.periodLabel({ number: 6, periodType: 'OT' }), '3OT');
  assert.strictEqual(events.periodLabel({ number: 5, periodType: 'SO' }), 'SO');
});
