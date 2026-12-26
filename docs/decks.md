# Perform

**Live** mirrors the controller's stage for the selected output. It does not measure receiver latency. **Preview** plays the cued scene with its own clock and renderer, even during blackout. It ignores the live mix, held effect and scheduled countdown.

1. In **Cue mode**, tap a numbered pad to preview and preload a scene. Tap **Take** to send it live. **Launch mode** combines these actions on one pad.
2. Use **Instant**, **Beat** or **Bar** for takes and held effects. A bar is four beats. Detected tempo takes priority when audio sync is enabled. Otherwise tap **Tap BPM** at least twice. The last tap anchors the manual beat grid. Actual output timing also depends on network and frame latency.
3. Pick the transition and fade duration, in seconds or beats. **Cut** switches immediately at the trigger time. For a manual blend, drag the **Crossfader** toward Preview. At 100% the preview fills the output but the live scene stays selected. **Release** fades the mix back over 420 ms and cancels pending takes.
4. Hold one FX pad with a finger, pointer, Space or Enter. Keep holding through the chosen beat boundary. Lift to clear it. **Energy** changes master brightness across all outputs. **Blackout** darkens the output until **Restore**.

## Auto VJ

Choose a preset in **Auto VJ settings**, then adjust the collection, genre, aesthetic, palette, energy target, duration and transition intensity. Collections match sources already in scenes. To expand the running order, select a collection and use **Add unused sources as scenes**. This explicitly creates one scene per missing source on all surfaces, up to the room limit of 128. Have at least two matching scenes ready.

Press **Start Auto VJ** on one controller. Keep its browser awake and visible. Other studio tabs on that controller can remain in use. Settings save with the room. Reloading ends automation.

The selector scores names, source groups, ink colors, speed and audio reactivity alongside measured energy. It excludes recent scenes when alternatives exist and penalizes repeated sources across the last eight takes. The timer rounds to a bar boundary. A build can extend the hold and a drop can bring forward a one-beat transition. Without audio it uses the project tempo.

Manual cueing or fading stops Auto VJ. Blackout, an armed timeline, New Year takeover and playlist playback suspend it. Starting Auto VJ turns off the timed playlist and clears the manual mix.

## Verification

Run `node tests/decks.cjs` for deterministic timing and selection checks. With Playwright and Chromium available, run `node tests/decks.cjs --render` for a mobile controller fixture with WebGL. Set `CHROME_BIN` to use a local Chromium executable. The fixture intercepts all requests and never contacts a board.
