# Live effects and scene mixing

In Perform, open **Effects rack**. Choose an effect, press **Add effect** and adjust Amount. Layers are composited first. The rack then processes that output from top to bottom. Use Up and Down to change the order, Bypass to compare a change and Remove to free a slot. Multiple instances of an effect can have different settings.

Choose **Constant** for a fixed amount. With an audio source selected, Amount is the maximum and the live band value scales it from zero to that maximum. For example, load **Kick bloom** with audio running to drive only the glow on kick hits. **Glass garden** and **Tape delay** also work without audio. Color replacement has source and destination swatches and a tolerance control.

To save the stack, enter a unique name and press **Save rack preset**. Presets live in the project. Loading one replaces the current rack with a separate copy. Edits leave the saved version intact. Built-in presets cannot be deleted. Hold a performance pad to append a temporary full-strength effect.

## Mixing

Cue a scene before taking it. The renderer requests its visible images and videos in advance. Cast requests the first frame sheet for each visible clip. The manual crossfader blends the two live scenes linearly, independently of the selected transition. Taking a partially mixed cue continues the crossfade from the current amount.

New projects start with a 1.2 second crossfade. Existing projects without a transition still cut. Choose a fixed duration or a number of beats. Beat duration uses the detected tempo at the switch, falling back to project BPM. Liquid bends the two pictures, particle breaks them into drifting cells, tunnel opens a rotating central aperture, kaleidoscope folds both pictures and zoom pushes through the outgoing picture. The rack runs after the transition.

A timed mix holds the previous scene while incoming media is unavailable. A missing or undecodable file can keep the outgoing scene visible. Check the cue before taking it. A cut skips the hold. Blackout, the mapping grid and the New Year takeover bypass both the mixer and the rack and clear temporal history. Studio feed uses the local MJPEG route on desktop and displays the mapping grid on Cast.

## Renderer notes

- The rack uses WebGL 1. Bypass draws directly to the canvas. Active passes use reusable render targets sized to the current output. Temporal effects retain their own prior frame. The final picture stays within the mapped coverage.
- Pixel sorting orders horizontal runs of eight pixels by luminance. Datamosh simulates displaced blocks using frame history. Feedback, motion echo and trails also depend on prior frames, so slower receivers can show different decay times.
- Each added pass costs GPU time. On slower receivers try fewer effects, especially during two-scene mixes. Test at the venue before a show.
- The project stores the ordered list in `fx`, saved copies in `fxPresets`, and a momentary effect name in `pad`. Each entry has `type`, `amount` from 0 to 1, optional `off` and `band`, and optional `from`, `to` and `tolerance` for color replacement. Use the display names exported as `effectNames`.
- `nextScene` and `mix.index` are zero-based scene indices. `mix.amount` ranges from 0 to 1. `transition` has a lowercase `type`, duration in `ms` and optional `beats`. Use zero milliseconds without beats for a cut.

Run `node tests/fx.cjs` with Playwright and Chromium installed. The test uses local fixtures and exercises both renderer paths in Chromium. It does not measure physical Cast performance.
