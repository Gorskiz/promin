# Show timeline

In **Perform → Show timeline**, choose **Open timeline**. Editing and rehearsal
stay local until you save or arm. Close discards the edits.

1. Pick a start date and time. Dates use the controller's displayed time zone.
   Changing the show start shifts all cues by the same elapsed time.
2. Drag scenes from the strip onto the ruler. On a phone, tap a scene to
   append it. Drag a cue left or right, use the arrow keys for one-second
   steps (Shift for minutes), or enter its full date and time. Zoom in to
   spread out close cues. Cues run in chronological order, including across
   midnight.
3. Select a cue to choose its incoming transition and duration. Cut is
   immediate. Crossfade, liquid, particle, tunnel, kaleidoscope and zoom
   accept 1–30,000 ms. Leave at least one second between cues and enough
   time for each transition to finish.
4. Choose **Rehearse** for a local preview of one cycle on the selected
   output. Scrub, pause or run at 1× to 300×. This uses a separate renderer
   and simulated clock, with blackout disabled in the preview. At high speed
   short effects may pass between frames and video seeking depends on the
   browser. The wall continues its current show, including any armed schedule.
5. **Save draft** keeps the show disarmed. **Save template** also stores a
   named copy in this room. To reuse one, choose a new start, load the
   template and check the scene links. Templates preserve relative times,
   transitions and repeat settings. They reference the room's actual scenes.
6. **Arm timeline** checks the schedule and media, stops the playlist and
   local Auto VJ, then saves it for server playback. Wait for Saved before
   leaving the studio. **Disarm timeline** cancels future cues. This leaves
   the active scene in place and releases any timeline-owned New Year event.

## New Year

**New Year · Halifax** loads a preset for the next January 1 in
America/Halifax. The first room scene starts at 23:45 on December 31.
The countdown starts at 23:55, fireworks at midnight, Midnight Bloom at
00:01 and the last room scene at 02:00. Select either scene to change it.
The **+ New Year** button inserts just the six-minute event. Moving it
also moves its reveal, which always occurs five minutes after the cue.
The finale holds until a later scene cue or **End timeline finale**.

The standalone Halifax schedule is independent. Disarm it before arming
an overlapping timeline. Remove any one-time scene schedules first.

## Scheduling and recovery

- Choose Once, Every 24 hours or Every 7 days. Repeats use fixed elapsed
  intervals. Local wall time can shift by an hour at daylight-saving changes.
  Recheck dates after moving a template across a clock change.
- A show holds up to 256 cues. Arming requires a future start, valid scene
  references and nonoverlapping cues, including across the repeat boundary.
  The controller checks referenced media files with HTTP HEAD. This checks
  availability only. Rehearse to check decoding and output placement.
- The server stores absolute Unix milliseconds, the next cue index and
  repeat interval in `project.timeline`. It resolves stable `timelineId`
  values into scene indices, sets `nextScene` for preloading and persists
  each switch and cursor together. Blackout remains under operator control.
  The expected switch delay is up to one scheduler tick plus output latency.
- After a restart the latest due cue wins. Its original start time keeps
  playback in phase. A missing or ambiguous scene link stops the schedule
  at the due tick. Repair the cue before arming again. If the room changed
  on another controller during editing, reopen the timeline before saving.

## Local checks

Run `cargo test timeline::` and `node tests/timeline.cjs`. With Playwright
and Chromium installed, `node tests/timeline.cjs --render` also drives the
editor against an in-memory room, including drag, mobile layout, local
rehearsal, template recall, arming and disarming. It needs no live receiver.
