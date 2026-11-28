// Stands in for pebble-clay, which needs the phone's settings page. getSettings takes
// what the page would have sent back: JSON of the settings by message key.
function Clay() {}

Clay.prototype.on = function() {};
Clay.prototype.generateUrl = function() { return 'about:blank'; };
Clay.prototype.getSettings = function(response) { return JSON.parse(response); };

module.exports = Clay;
