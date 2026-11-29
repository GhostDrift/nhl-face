# nhl-face

A Pebble watch face that shows the user's followed NHL teams' games, and pins those games to the watch's timeline.

## Language

### Teams

**Followed team**:
One of the up to three teams the user picked in settings. Every followed team gets pins, whether or not the face is showing it.
_Avoid_: Picked team, my team, favorite

**Shown team**:
The one followed team whose game is on the face right now.
_Avoid_: Visible team, current team

### Games

**Next game**:
A followed team's first game whose scheduled puck drop is still ahead and that hasn't been postponed, suspended or cancelled. A game delayed past its scheduled puck drop is no longer the next game, even before it starts.
_Avoid_: Upcoming game, future game

**Delayed game**:
A game whose scheduled puck drop has passed but that hasn't started. The face shows it ahead of the next game.
_Avoid_: Late game, pending game

**Recent final**:
A followed team's game that finished within 6 hours of its puck drop. The face shows it until then.
_Avoid_: Recent game, last game, result

**Final hold**:
The 2 minutes after the shown team's game ends, during which its final stays on the face, even over another followed team's live game.
_Avoid_: Final pause, grace period

**Last final**:
The recent final seen to end most recently. It stays on the face once no followed team's game is live.
_Avoid_: Latest result, last game

**Unknown state**:
A state the NHL's feed gives a started game that the app doesn't know, such as for a moment at the final horn. While any followed team's game is in one, the face stays as it was: the same team, and the same game on it.
_Avoid_: Bad state, error state

**Called-off game**:
A postponed, suspended or cancelled game.
_Avoid_: Stopped game, off game

**Postponed game**:
A game the NHL has called off before it started, to be played on a date set later.
_Avoid_: Delayed game, rescheduled game

**Suspended game**:
A game that started and was stopped partway, to be finished later.
_Avoid_: Paused game, interrupted game

**Cancelled game**:
A game the NHL has called off for good.
_Avoid_: Postponed game, removed game

### Face

**Shown game**:
The current game being shown on the watch face: live, suspended, final, upcoming, or none.
_Avoid_: Current game, visible game

**Goal banner**:
Who scored the shown team's goal, with the assists and time, over the face for a while. With it on, each of the team's goals waits to be shown until its scorer is listed and the banner before it has gone away; then its buzz, banner and new score show together. A goal never listed is shown without a banner after 3 minutes.
_Avoid_: Goal popup, goal alert

**Buzz**:
When the watch vibrates. A goal, a period starting or ending, or the final horn in the shown game can trigger one.
_Avoid_: Vibe, alert

### Timeline

**Pin**:
An entry this app puts on the user's Pebble timeline for one game.
_Avoid_: Timeline item, event

**Upcoming pin**:
A pin at a game's puck drop, placed before the game starts. It lasts until that game's final pin replaces it.
_Avoid_: Next-game pin, pre-game pin, schedule pin

**Final pin**:
A pin at the end of a finished game showing its final score. It replaces that game's upcoming pin.
_Avoid_: Result pin, score pin
