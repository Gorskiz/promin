# Live microphone control

## USB microphone on the board

On a board with [USB capture enabled](board.md#optional-usb-microphone),
plug a class-compliant USB microphone into a USB host port. Leave phone
microphone capture off. Music can keep playing from the phone to a Bluetooth
speaker. The board hears the speaker directly and runs with the controller
closed. TouchDesigner and a PC are optional.

**Perform** and **Create** show the USB mic status. **Waiting for device**
means no USB capture endpoint is present. **Listening** includes the ALSA
card ID. **Retrying** means the device could not be read. Check that another
app hasn't opened it exclusively. **Disable USB mic** saves the preference
in the room. Choose **Enable USB mic** to resume automatic detection.

The first usable USB capture endpoint takes priority over phone and OSC
levels. Disconnecting releases that priority. Link retains tempo priority.
The board analyzes 20 ms mono blocks locally, sending only numeric levels
and timing. Total delay also includes device buffering, networking, rendering
and the projector. The best way to measure it is to compare an audible clap
with the first colored frame on the wall.

## Phone microphone

Open the secure controller, choose **Perform**, and start the microphone. Keep
the controller open while performing. The controller analyzes the microphone
locally. It shares levels, beat timing, and 14 numeric meters. Audio samples
and FFT bins stay on the device. The room saves settings and routes.

## Set levels

Play a loud section of the set. Adjust **Sensitivity** until the meters move
with the music and only the loudest hits reach the top. If the meters stay
full, lower sensitivity or move the microphone farther from the speaker.

| Control | Default | What changes |
| --- | --- | --- |
| Sensitivity | 1× | Scales measured levels from 0× to 4× before detection. |
| Smoothing | 35 ms | Softens jitter after the attack and decay stages. |
| Attack | 15 ms | Sets how quickly a rising signal lifts a route. Long attacks soften short hits. |
| Decay | 210 ms | Sets how long a route trails a falling signal. |
| Tempo sync | On | Lets reactive beat loops and Pulse follow detected timing. Turn it off to keep playback independent of live tempo. |

**Reset audio** restores these defaults. Beat detection runs before the envelope
controls. The detected BPM can take several consistent beats to appear. Use
the BPM button to save that tempo to the project. Sync alone leaves the
stored BPM unchanged.

## Route a layer

1. In **Create**, select the surface and enable **Audio reactive**. With no
   routes the original bass response stays active.
2. Choose **Add audio route**. Pick a source, visual target, and amount.
   The first route replaces the default response. Include **Pulse** to keep
   the built-in animation, media pulse, and live tempo lock alongside other changes.
3. Add up to six routes. Turn **Audio reactive** off to bypass them or
   remove the last route to restore the original response.

For a kick-driven wash, choose **Solid**, set opacity to 0.2, and route
**Kick** to **Opacity** at 0.8. Add **Vocal** to **Ink hue** at 0.25 for a
color shift of up to 45 degrees. For a clip, choose **Cover** and route
**Sub** to **Zoom** at 0.15. Use **Silence** to bring an ambient layer up
during a break while the mic is running.

| Target | Effect at full signal |
| --- | --- |
| Pulse | Sends the amount to the source's built-in reactive effect. Multiple pulses add up to 1. |
| Opacity | Adds the amount to the base opacity, limited to 0–1. Use a negative amount to dim. |
| Ink hue | Rotates pattern ink by up to ±180°. Grayscale and fixed-color artwork may show no change. |
| Zoom | Adds up to ±1 to media zoom, limited to 1–5. Stretch ignores zoom. |
| Pan horizontally or vertically | Adds up to ±0.5 to media pan. Movement needs space to crop or reposition the image. |

Routes start from the saved layer on each frame. A stopped microphone
provides no cues, including silence. A live microphone can detect a pause.

## Reading the meters

The analyzer uses a 4,096-point FFT at common phone sample rates and
8,192 points above 64 kHz. Sub covers 25–65 Hz, Bass 65–185 Hz, Low mid
185–500 Hz, Mid 500 Hz–2 kHz, Presence 2–5.5 kHz, and High 5.5–16 kHz.
Energy combines all six ranges.

Kick, Snare, Hi-hat, and Vocal are estimates. They respond to low attacks,
simultaneous mid and presence attacks, high attacks, and sustained midrange
respectively. Instruments sharing a frequency range can trigger the same
meter. Build compares short and long energy averages. Successively louder
peaks arm Drop for a strong low-frequency return, including after a short
break. Silence activates after about 450 ms below the energy threshold.
Room noise and phone microphone filtering can affect all of these cues.

## Wall pulse

In **Create**, select a quad with a contour map and enable **Wall pulse**.
This switch covers all contour maps in the scene. In silence the outlines
stay white. Each sharp attack sends a band of color from left to right in
projector coordinates, through the gaps between paintings. The contours
stay registered to the artwork. Turning Wall pulse off restores the timed
trace and color loop. Masked, spanned and non-quad layers use the video
fallback.

For automatic operation use the USB microphone above. **Living contours**
adds looping motion on maps with a motion file. **Speed** adjusts each
layer separately. At speed 1 the cycle takes 12 seconds.

For phone capture use **Perform → Start microphone** on a secure controller near the speaker.
Keep the page in front. If starting the mic interrupts Bluetooth playback,
stop the mic on the music phone and use a second device for the controller.
Use just one mic at a time. **Stop microphone** ends capture and lets the
last color wave fade out. The live renderer also works with numeric levels
from external control. TouchDesigner can follow the same analyzer stream
through the controller's monitor endpoint. Keep that address private.

Run `node tests/audio.cjs` with Node 22.14 or later to check synthetic
spectra, envelopes, cue detection, tempo, routing, and microphone cleanup.
