var test = require('node:test');
var assert = require('node:assert');
var fs = require('fs');
var path = require('path');
var wire = require('../src/pkjs/watch-message');

// The NAME = number pairs in face_data.h's enums.
function headerValues() {
  var header = fs.readFileSync(path.join(__dirname, '..', 'src', 'c', 'face_data.h'), 'utf8');
  var values = {}, m, re = /\b((?:STATE|BUZZ|GOAL)_[A-Z]+) = (\d+)/g;
  while ((m = re.exec(header))) values[m[1]] = Number(m[2]);
  return values;
}

test('the phone sends the values the watch reads', function() {
  assert.deepStrictEqual(headerValues(), wire);
});
