var test = require('node:test');
var assert = require('node:assert');
var createShownTeam = require('../src/pkjs/shown-team').createShownTeam;
var f = require('./fixtures');
var game = f.game, NOW = f.NOW, H = f.H;
var MIN = 60 * 1000;

function setup() {
  var ls = f.fakeLocalStorage();
  return { localStorage: ls, shown: createShownTeam({ localStorage: ls }) };
}

// A team's season schedule with the given games, playing away as BOS does in game().
function plays(team) {
  var games = [].slice.call(arguments, 1).map(function(g) {
    g.awayTeam = { abbrev: team, score: 0 };
    return g;
  });
  return f.schedule.apply(null, games);
}

test('a live game beats a recent final', function() {
  var s = setup();
  var choice = s.shown.choose(['BOS', 'TOR'], { BOS: plays('BOS', game(-4, { gameState: 'OFF' })),
                                                 TOR: plays('TOR', game(-1, { gameState: 'LIVE' })) }, NOW);
  assert.strictEqual(choice.team, 'TOR');
  assert.strictEqual(choice.pollGame, choice.games.live);
  assert.deepStrictEqual(choice.others.map(function(e) { return e.team; }), ['BOS']);
});

test('of two live games, the one that started first', function() {
  var s = setup();
  var choice = s.shown.choose(['BOS', 'TOR'], { BOS: plays('BOS', game(-0.5, { gameState: 'LIVE' })),
                                                 TOR: plays('TOR', game(-1, { gameState: 'LIVE' })) }, NOW);
  assert.strictEqual(choice.team, 'TOR');
});

test('a game within 15 minutes of puck drop, or delayed, beats a recent final and is watched', function() {
  var s = setup();
  var final = game(-3, { gameState: 'OFF' });
  var soon = game(14 / 60), later = game(16 / 60), delayed = game(-0.1, { gameState: 'PRE' });
  assert.strictEqual(s.shown.choose(['BOS', 'TOR'], { BOS: plays('BOS', final), TOR: plays('TOR', later) }, NOW).team, 'BOS');
  var choice = s.shown.choose(['BOS', 'TOR'], { BOS: plays('BOS', final), TOR: plays('TOR', soon) }, NOW);
  assert.strictEqual(choice.team, 'TOR');
  assert.strictEqual(choice.pollGame.id, soon.id);
  choice = s.shown.choose(['BOS', 'TOR'], { BOS: plays('BOS', final), TOR: plays('TOR', delayed) }, NOW);
  assert.strictEqual(choice.team, 'TOR');
  assert.strictEqual(choice.pollGame.id, delayed.id);
});

test('a game hours off isn\'t watched', function() {
  var s = setup();
  var choice = s.shown.choose(['BOS'], { BOS: plays('BOS', game(2)) }, NOW);
  assert.strictEqual(choice.team, 'BOS');
  assert.strictEqual(choice.pollGame, null);
});

test('the final hold keeps a just-ended game over a live one, then moves on', function() {
  var s = setup();
  var bos = game(-3, { gameState: 'OFF' });
  var schedules = { BOS: plays('BOS', bos), TOR: plays('TOR', game(-1, { gameState: 'LIVE' })) };
  var until = s.shown.gameEnded(bos, NOW);
  assert.strictEqual(until, NOW + 2 * MIN);
  assert.strictEqual(s.shown.choose(['BOS', 'TOR'], schedules, NOW + MIN).team, 'BOS');
  assert.strictEqual(s.shown.choose(['BOS', 'TOR'], schedules, until).team, 'TOR');
});

test('a held suspended game stays shown', function() {
  var s = setup();
  var susp = game(-2, { gameState: 'OFF', gameScheduleState: 'SUSP' });
  s.shown.gameEnded(susp, NOW);
  var choice = s.shown.choose(['BOS', 'TOR'], { BOS: plays('BOS', game(-1, { gameState: 'LIVE' })),
                                                 TOR: plays('TOR', susp) }, NOW);
  assert.strictEqual(choice.team, 'TOR');
});

test('of two finals with the same puck drop, the last final stays up after its hold', function() {
  var s = setup();
  var vgk = game(-3, { gameState: 'OFF' }), lak = game(-3, { gameState: 'OFF' });
  var schedules = { VGK: plays('VGK', vgk), LAK: plays('LAK', lak) };
  s.shown.gameEnded(vgk, NOW - 20 * MIN);
  s.shown.gameEnded(lak, NOW - 5 * MIN);
  assert.strictEqual(s.shown.choose(['VGK', 'LAK'], schedules, NOW).team, 'LAK');
});

test('without a last final, the final that started last stays up', function() {
  var s = setup();
  var schedules = { VGK: plays('VGK', game(-3, { gameState: 'OFF' })), LAK: plays('LAK', game(-2, { gameState: 'OFF' })) };
  assert.strictEqual(s.shown.choose(['VGK', 'LAK'], schedules, NOW).team, 'LAK');
});

test('with nothing to show, team 1', function() {
  var s = setup();
  assert.strictEqual(s.shown.choose(['BOS', 'TOR'], { BOS: f.schedule(), TOR: f.schedule() }, NOW).team, 'BOS');
});

test('away today, from the schedule', function() {
  var s = setup();
  var away = game(1);
  assert.strictEqual(s.shown.choose(['BOS'], { BOS: f.schedule(away) }, NOW).away, true);
  var home = game(1, { awayTeam: { abbrev: 'TOR' }, homeTeam: { abbrev: 'BOS' } });
  assert.strictEqual(s.shown.choose(['BOS'], { BOS: f.schedule(home) }, NOW).away, false);
});

test('a missing schedule stays on the shown team, keeping its away colors for the day', function() {
  var s = setup();
  var vgk = plays('VGK', game(-1, { gameState: 'LIVE' }));
  var lak = plays('LAK', game(-1.5, { gameState: 'LIVE' }));
  var first = s.shown.choose(['VGK', 'LAK'], { VGK: vgk, LAK: lak }, NOW);
  assert.strictEqual(first.team, 'LAK');
  assert.strictEqual(first.away, true);
  var missing = s.shown.choose(['VGK', 'LAK'], { VGK: vgk }, NOW + 5 * MIN);
  assert.strictEqual(missing.team, 'LAK');
  assert.strictEqual(missing.away, true);
  assert.strictEqual(missing.schedule, null);
  assert.strictEqual(missing.games, null);
  assert.strictEqual(missing.pollGame, null);
  assert.deepStrictEqual(missing.others, []);
});

test('a missing schedule doesn\'t carry the away colors to another team or day', function() {
  var s = setup();
  s.shown.choose(['VGK'], { VGK: plays('VGK', game(1)) }, NOW);
  assert.strictEqual(s.shown.choose(['VGK'], {}, NOW + 24 * H).away, false, 'next day');
  s.shown.choose(['VGK'], { VGK: plays('VGK', game(1)) }, NOW);
  var other = s.shown.choose(['LAK', 'VGK'], { VGK: plays('VGK', game(1)) }, NOW);
  assert.strictEqual(other.team, 'VGK', 'the shown team, still followed');
  var unfollowed = s.shown.choose(['LAK'], {}, NOW);
  assert.strictEqual(unfollowed.team, 'LAK', 'team 1 once the shown team is unfollowed');
  assert.strictEqual(unfollowed.away, false);
});

test('a followed team\'s game in a state the app doesn\'t know keeps the shown team, and is watched', function() {
  var s = setup();
  var over = game(-2.5, { gameState: 'OVER' });
  var schedules = { BOS: plays('BOS', game(-1, { gameState: 'LIVE' })), TOR: plays('TOR', over) };
  s.shown.choose(['TOR', 'BOS'], { BOS: schedules.BOS, TOR: plays('TOR', game(-2.5, { gameState: 'LIVE', id: over.id })) }, NOW);
  var choice = s.shown.choose(['TOR', 'BOS'], schedules, NOW);
  assert.strictEqual(choice.team, 'TOR', 'not moved to the live game');
  assert.strictEqual(choice.pollGame.id, over.id);
});
