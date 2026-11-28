// A pretend phone and watch for running the app's phone code, src/pkjs/index.js, the
// way it runs for real: the NHL feeds, the clock, localStorage and the watch are all
// fakes the tests control. Each message to the watch goes through the watch's own C
// code, src/c/face_data.c, built by test/c/run.sh as build/test-c/fake_watch, and the
// watch asks for an update every RefreshMins minutes, as it does for real.

var Module = require('module');
var path = require('path');
var fs = require('fs');
var os = require('os');
var childProcess = require('child_process');
var keys = require('message_keys');
var memoryFeed = require('./memory-feed');

// The phone's clock, for which day it is.
process.env.TZ = 'America/Los_Angeles';

var SRC = path.join(__dirname, '..', 'src', 'pkjs');
var CLAY = path.join(__dirname, 'clay-stub.js');
var resolve = Module._resolveFilename;
Module._resolveFilename = function(request) {
  if (request === 'pebble-clay') return CLAY;
  return resolve.apply(this, arguments);
};

var FAKE_WATCH = path.join(__dirname, '..', 'build', 'test-c', 'fake_watch');
var NAMES = {};
Object.keys(keys).forEach(function(name) { NAMES[keys[name]] = name; });

var API = 'https://api-web.nhle.com/v1';
var MIN = 60 * 1000;

// The NHL feed each web request asks for, from the in-memory feeds, or null.
function feedFor(nhl, url) {
  var view = memoryFeed.views(nhl), m;
  if (url === API + '/standings/now') return view.standings();
  if ((m = url.match(/\/club-schedule-season\/(\w+)\/now$/))) return view.schedule(m[1]);
  if ((m = url.match(/\/score\/([\d-]+)$/))) return view.scoreboard(m[1]);
  if ((m = url.match(/\/playoff-series\/carousel\/(\d+)\/$/))) return view.bracket(m[1]);
  return null;
}

// Starts the app's phone code fresh for test t, at now, with storage as the phone's
// localStorage. Returns the phone:
//   nhl: the feeds, as memory-feed.js keeps them, except that down lists URL parts
//     that fail.
//   face: what the watch's face holds, by message key name, from its C code.
//   received: each message the watch got, by name, with effects, what the watch's C
//     code made of it: { teamChanged, buzz, bannerSecs }.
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
  var nhl = memoryFeed.emptyFeeds();
  var listeners = {};
  var pending = 0;
  var phone = { nhl: nhl, face: {}, received: [], storage: storage, requests: [], pins: {} };
  var countdown = 30;
  // The watch: its saved face, and when its goal banner goes away.
  var watchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhl-face-watch-'));
  var watchState = path.join(watchDir, 'face');
  var bannerUntil = 0;

  // Runs msg, by message key number, through the watch's C code. Returns what it
  // prints: the face now, by key name, and what the message told the watch to do.
  function watchReceives(msg) {
    var lines = Object.keys(msg).map(function(key) {
      var value = msg[key];
      return key + '\t' + (typeof value === 'string' ? 's\t' : 'i\t') + (typeof value === 'boolean' ? Number(value) : value);
    });
    var run = childProcess.spawnSync(FAKE_WATCH, [watchState, Date.now() < bannerUntil ? '1' : '0'],
                                     { input: lines.join('\n') + '\n', encoding: 'utf8' });
    if (run.error || run.status !== 0) {
      throw new Error('The fake watch failed (run test/c/run.sh to build it): ' + (run.error || run.stderr));
    }
    return JSON.parse(run.stdout);
  }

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
      var result = watchReceives(msg);
      named.effects = result.effects;
      phone.received.push(named);
      phone.face = result.face;
      if (result.effects.bannerSecs) bannerUntil = Date.now() + result.effects.bannerSecs * 1000;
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
    fs.rmSync(watchDir, { recursive: true, force: true });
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
  // The messages the watch buzzed for, by what its C code made of them.
  phone.buzzes = function() {
    return phone.received.filter(function(m) { return m.effects.buzz !== 'none'; });
  };
  return phone;
}

module.exports = { startPhone: startPhone, nhlGame: memoryFeed.nhlGame };
