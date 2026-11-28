// A pretend phone and watch for running the app's phone code, src/pkjs/index.js, the
// way it runs for real: the NHL feeds, the clock, localStorage and the watch are all
// fakes the tests control. The watch keeps what each message sends, as the face does,
// and asks for an update every RefreshMins minutes.

var Module = require('module');
var path = require('path');
var keys = require('message_keys');

// The phone's clock, for which day it is.
process.env.TZ = 'America/Los_Angeles';

var SRC = path.join(__dirname, '..', 'src', 'pkjs');
var CLAY = path.join(__dirname, 'clay-stub.js');
var resolve = Module._resolveFilename;
Module._resolveFilename = function(request) {
  if (request === 'pebble-clay') return CLAY;
  return resolve.apply(this, arguments);
};

var NAMES = {};
Object.keys(keys).forEach(function(name) { NAMES[keys[name]] = name; });

var API = 'https://api-web.nhle.com/v1';
var MIN = 60 * 1000;

// A game on both the season schedule and the daily scoreboard. Tests change its fields
// as it's played. Fields in schedule override what the season schedule shows, since it
// lags the scoreboard.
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

function scheduleView(g) {
  var s = copy(g);
  delete s.schedule;
  for (var k in g.schedule) s[k] = g.schedule[k];
  return s;
}

function feedFor(nhl, url) {
  var m;
  if (url === API + '/standings/now') return nhl.standings;
  if ((m = url.match(/\/club-schedule-season\/(\w+)\/now$/))) {
    var team = m[1];
    return { games: nhl.games.filter(function(g) {
      return g.awayTeam.abbrev === team || g.homeTeam.abbrev === team;
    }).sort(function(a, b) { return Date.parse(a.startTimeUTC) - Date.parse(b.startTimeUTC); }).map(scheduleView) };
  }
  if ((m = url.match(/\/score\/([\d-]+)$/))) {
    var date = m[1];
    return { games: nhl.games.filter(function(g) { return g.gameDate === date; }).map(function(g) {
      var s = copy(g);
      delete s.schedule;
      return s;
    }) };
  }
  return null;
}

// Starts the app's phone code fresh for test t, at now, with storage as the phone's
// localStorage. Returns the phone:
//   nhl: the feeds. games, from nhlGame; standings; down, URL parts that fail.
//   face: everything the watch has been sent, by message key name.
//   received: each message the watch got, by name.
//   storage: the phone's localStorage.
//   requests: each web request the app made, as 'METHOD url'.
//   pins: with opts.localPins, the phone's own timeline: pins by id, as the new Pebble
//     app keeps them. Without it, the phone has only Rebble's timeline, signed in
//     when opts.timelineToken is given.
//   ready(), settings(values), wait(minutes): run the app and let it finish.
function startPhone(t, opts) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse(opts.now) });
  t.mock.method(console, 'log', function() {});
  var data = {};
  for (var k in opts.storage || {}) data[k] = String(opts.storage[k]);
  var storage = {
    data: data,
    getItem: function(key) { return key in data ? data[key] : null; },
    setItem: function(key, value) { data[key] = String(value); },
    removeItem: function(key) { delete data[key]; }
  };
  var nhl = { games: [], standings: { standings: [] }, down: [] };
  var listeners = {};
  var pending = 0;
  var phone = { nhl: nhl, face: {}, received: [], storage: storage, requests: [], pins: {} };
  var countdown = 30;

  function FakeXHR() {}
  FakeXHR.prototype.open = function(method, url) { this.method = method; this.url = url; };
  FakeXHR.prototype.setRequestHeader = function() {};
  FakeXHR.prototype.send = function() {
    var xhr = this;
    phone.requests.push(xhr.method + ' ' + xhr.url);
    pending++;
    setImmediate(function() {
      pending--;
      var down = nhl.down.some(function(part) { return xhr.url.indexOf(part) >= 0; });
      if (down) { xhr.onerror(); return; }
      if (xhr.url.indexOf('timeline-api.rebble.io') >= 0) {
        xhr.status = 200;
        xhr.responseText = '';
        xhr.onload();
        return;
      }
      var body = feedFor(nhl, xhr.url);
      xhr.status = body ? 200 : 404;
      xhr.responseText = JSON.stringify(body);
      xhr.onload();
    });
  };

  global.localStorage = storage;
  global.XMLHttpRequest = FakeXHR;
  global.Pebble = {
    addEventListener: function(name, fn) { listeners[name] = fn; },
    sendAppMessage: function(msg, ok) {
      var named = {};
      for (var key in msg) named[NAMES[key] || key] = msg[key];
      phone.received.push(named);
      for (var n in named) phone.face[n] = named[n];
      countdown = phone.face.RefreshMins > 0 ? phone.face.RefreshMins : 30;
      if (ok) ok();
    },
    getActiveWatchInfo: function() { return { platform: opts.platform || 'basalt' }; },
    openURL: function() {}
  };
  if (opts.localPins) {
    global.Pebble.insertTimelinePin = function(pin) {
      phone.pins[pin.id] = typeof pin === 'string' ? JSON.parse(pin) : pin;
    };
    global.Pebble.deleteTimelinePin = function(id) { delete phone.pins[id]; };
  }
  if (opts.timelineToken) {
    global.Pebble.getTimelineToken = function(ok) { ok(opts.timelineToken); };
  }
  t.after(function() {
    delete global.localStorage;
    delete global.XMLHttpRequest;
    delete global.Pebble;
  });

  Object.keys(require.cache).forEach(function(file) {
    if (file.indexOf(SRC) === 0) delete require.cache[file];
  });
  require(path.join(SRC, 'index.js'));

  // The watch's minute tick, asking for an update when its countdown runs out.
  function tick() {
    if (--countdown <= 0) {
      countdown = phone.face.RefreshMins > 0 ? phone.face.RefreshMins : 30;
      listeners.appmessage({ payload: { RequestUpdate: 1 } });
    }
    setTimeout(tick, MIN);
  }

  // Lets fetches and the callbacks after them run.
  async function settle() {
    for (var i = 0; i < 3 || pending > 0; i++) await new Promise(setImmediate);
  }

  phone.ready = async function() {
    listeners.ready();
    setTimeout(tick, MIN);
    await settle();
  };
  // Saves settings from the settings page, values by message key name.
  phone.settings = async function(values) {
    var byKey = {};
    for (var name in values) byKey[keys[name]] = values[name];
    listeners.webviewclosed({ response: JSON.stringify(byKey) });
    await settle();
  };
  phone.wait = async function(minutes) {
    for (var s = 0; s < minutes * 60; s += 5) {
      t.mock.timers.tick(5000);
      await settle();
    }
  };
  // The messages the watch got that buzz it.
  phone.buzzes = function() {
    return phone.received.filter(function(m) { return m.GoalScored || m.GameBuzz; });
  };
  return phone;
}

module.exports = { startPhone: startPhone, nhlGame: nhlGame };
