# Interactive projections

## Bass scenes

Choose **Perform → Add bass scenes** to append the missing looks without changing the active scene. In **Scene pads**, choose **Tidal silk** for a folded ribbon, **Mercury pool** for liquid chrome, **Iris drive** for a rotating aperture, **Laser vellum** for fine green waves, **Redshift** for a red tunnel or **After tide** for a silver ripple. In Cue mode, tap **Take** to go live.

For just one surface, search **usb mic** under **Create → Browse library → Imports**. The six looks move in silence and use the USB mic when it shows **Listening**. Bass changes shape, kicks add short accents and treble lights the fine detail. Keep the mic away from the subwoofer if the signal distorts.

The K2B draws these scenes and both party camera modes directly on mapped quads at 512 × 288 internally, scaling to the display. Complex mixes and rack effects use 352 × 198. Extra layers, masks and other effects can lower frame rate. The board requests 30 FPS camera capture and limits automatic exposure time on supported webcams. A little side lighting helps when the shorter exposures make dancers harder to see.

## Acid techno

Open **Create → Browse library → Acid techno** to put one loop on a surface. **Perform → Add acid techno scenes** appends missing looks across the mapped wall without changing the active scene. All ten loop every eight seconds at normal speed. The USB mic drives them automatically when it shows **Listening**. Sustained bass changes the geometry, kicks add short accents and the underlying motion continues in silence.

| Audio only | With Party camera running |
| --- | --- |
| Melt club melts a yellow smiley over a checkerboard. | Xerox riot cuts the dancer into offset strips. |
| 303 steps sweeps a 16-step sequencer. | Body kaleid folds the silhouette into a radial pattern. |
| Resonance bath swirls pools of pink and lime. | Rave press prints the dancer in expanding halftone dots. |
| Hazard rotor spins striped amber blades. | Voltage fence bends electric lines around the body. |
| Warehouse grid sends laser rails through a tunnel. | Afterburn stacks delayed silhouettes into flames. |

For the right column, start the board camera as described below. Library thumbnails use sample movement until tracking starts. Adding scenes leaves camera capture off if it was off.

## Party camera on the K2B

Open **Perform → Party camera** and choose **Add party scenes**. This appends the missing looks to the running order and leaves the current scene selected. Turn off automatic playback if you want to choose exactly when they appear.

To use either filter on a single surface, open **Create → Browse library → Imports**. Select **Signal weave** or **Phase echo**. These live camera sources need no file upload. The thumbnails use sample movement when tracking is off. Selecting a filter opens **Interactive camera** without starting capture.

1. Fix the C920 in place facing the dancers. Keep the projection out of the shot and put a little steady light on the dancers.
2. Select **Start board camera**. Leave the shot empty until the status says tracking is ready. Use **Reset view** after moving the camera or changing the lights.
3. In **Scene pads**, tap **Signal weave** for a field of lines that rises around bodies. Try **Phase echo** for three delayed, colour-separated silhouettes. In Cue mode, tap **Take** to go live. The bass changes the depth or separation and high frequencies change line weight. Both respond to movement in silence.
4. Check **USB mic** in Perform. When it shows **Listening**, the board supplies audio to reactive layers. **Disable USB mic** releases it independently of the webcam. To adjust the mask, open **Create → Interactive camera** on a party scene and change sensitivity or mirroring.
5. Return to another scene and press **Stop board camera**. Tracking continues when you close the controller or switch scenes. A service restart turns the camera off. If the camera is unplugged while enabled, capture retries and learns the background again on reconnect.

In a dim room, enable **Low light** in **Party camera** or **Interactive camera**. The board accepts weaker changes when neighbouring cells agree. Lower **Sensitivity** if moving shadows show up. If clothes blend into the background, add a steady side light and reset the view with the floor empty.

The board converts video to a mirrored 80 × 45 foreground and motion mask locally. It sends only that mask, estimated positions and audio measurements to controllers and outputs. It does not save camera footage or audio. The USB tracker uses overall silhouette bounds for hand estimates. The phone tracker below uses the largest connected silhouette. The board takes priority while active.

## Set up the camera

1. Open the controller over HTTPS or on localhost. In **Create**, select the surface you want to change. Open **Interactive camera** and choose **Interactive projection** to replace that layer's source. Selecting the source alone leaves the camera off.
2. Aim a stationary webcam at the performers against a contrasting background. Keep the projected image out of the shot. Leave room for outstretched arms and keep the empty background visible around the dancer.
3. Choose **Start camera**, allow video access and leave the frame for two seconds. When the controller says it is ready, step into view. The preview shows the shared silhouette in blue and moving regions in mint.
4. Choose an interaction. **Mirror camera** reverses horizontal movement. Raise **Sensitivity** if parts of the body disappear. Lower it if shadows register as movement. If the camera moves or someone was in the calibration shot, leave the frame and choose **Reset view**.
5. Keep the controller open and in the foreground. Use **Stop camera** or **Camera on · Stop** below the stage to release it. Switching scenes leaves tracking active. Leaving the page stops it.

## Perform

| Interaction | What to try |
| --- | --- |
| Particles | Sweep an arm to throw sparks. Moving across the frame steers bursts in the direction of travel. |
| Ripple water | Tap a foot or wave to send waves across the water. Hold still to let them settle. |
| Dancer trails | Turn or step sideways to leave a series of fading, colored silhouettes. |
| Avoidance | Walk through the moving dots. They flow around the edges of your silhouette. |
| Hand geometry | Extend both arms sideways. Move your hands apart to enlarge the rings, tilt one higher to rotate them, or lift both to change the twist. Orange squares in the preview show the estimated hand positions. |

Tracking compares the current view with an empty background. It responds to objects, moving shadows and other people too. Multiple silhouettes can drive the effects. Hand geometry uses the upper outer points of the largest connected silhouette, so crossed arms, overlapping performers or a person filling most of the image can give inaccurate results. The tracker cannot distinguish fingers or identify individuals.

## What leaves the controller

The browser samples video locally without requesting audio. It sends an 80 × 45 binary silhouette and movement mask plus a frame number, body center and two estimated hand positions to the room. Other connected controllers and outputs can see the derived silhouette. Raw images and camera streams stay on the capturing device. Only the interaction mode, sensitivity and mirror setting are saved under `p.interaction`, shared across interactive layers. Reloading requires another explicit start.

Each live sample contains 458 unsigned 16-bit integers. The eight header values are version 1, sequence number, center X/Y, left X/Y and right X/Y in grid coordinates. The remaining words each hold eight row-major cells from the least significant bits upward. Bit 0 marks foreground and bit 1 marks movement within it. A stopped or calibrating camera sends an empty array. Outputs clear stale samples after 600 ms.

## Synthetic checks

Run `node tests/interaction.cjs` for tracking and camera lifecycle tests. With Playwright and Chromium available, run `node tests/interaction.cjs --render` to also verify how each mode draws and clears. Both commands use synthetic frames and require no webcam.

## Spray can

Select the wall output in the controller and start Cast live or open the HDMI output. Turn the alignment grid off. In **Perform / Spray can**, choose **Open spray can** and check the output number.

- Drag across the dark pad to paint. Choose a color and adjust the brush radius.
- For motion aiming, open the controller over HTTPS. Hold your phone upright with the rear camera facing the center of the wall. Tap **Enable motion** and allow sensor access. Keep still until the small aiming dot appears.
- From where you plan to paint, tap **Fit wall**. Point the back of your phone at each large ring and hold steady briefly before tapping **Set center**, **Set right**, then **Set top**. Keep your hand in the same place and turn your wrist.
- Press **Hold to spray** while turning or tilting the phone. Release to stop. If the dot drifts, point at the center and tap **Recenter**. This keeps the fitted scale. Repeat **Fit wall** after moving closer or farther away or reopening the spray can.
- Aim follows phone rotation. Moving the phone sideways without turning it has no effect. No camera access is needed.

Paint covers the full output, including gaps between mapped surfaces. It stays across scene changes and receiver reconnects. Blackout and the grid temporarily hide it. **Clear paint** wipes the selected output for everyone. Each output holds up to 6,000 segments in memory. Restarting Promin clears all paint. Paint is excluded from saved projects and video exports.
