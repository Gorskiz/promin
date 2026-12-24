# Promin · Projection mapping research and product plan

24 December 2026 · Based on Promin commit 9618de3

**Map the room once. Change the show from a phone. Leave the laptop at home.** The most useful first demonstration is two cardboard boxes with different visuals, a dark gap between them, and a third scene that spans both. Hand the phone to a friend. They should be able to switch scenes without accidentally moving a corner. Then lock the phone and let the show continue.

## What brings users in and what earns a second show

This is desk research. Product documentation establishes advertised features. Reviews and discussions give individual experiences, including disagreement. There is no comparable retention dataset here. The order below reflects the needs of a first-time mapper and a TouchDesigner artist using one inexpensive projector, a K3B and a second-generation Chromecast. It is a proposed order for Promin, not a market-share ranking.

| Priority | First-session attraction | Why someone might return | Evidence and product decision |
|---|---|---|---|
| 1 | Drag a corner and see light follow | Fast corrections in a real room | [Lazy Lighting reviews](https://apps.apple.com/us/app/lazy-lighting/id6751762579) mention ease, existing projectors and value. [Kantan Mapper](https://derivative.ca/UserGuide/Palette%3AkantanMapper) edits over the projection. Start with a grid, an immediately warped phone preview and a clear way to check the wall. |
| 2 | Save a good fit | Reuse hours of alignment work after changing content | A [mapper discussion](https://www.reddit.com/r/video_mapping/comments/1c2nnqe) describes confusing layer identity and per-scene edits. A reply points out MadMapper supports bulk correction. Even an available feature can be hard to find. Give geometry a single owner and show exactly which scenes share it. |
| 3 | A polished result with no media preparation | Reusable looks and personal content | [HeavyM](https://www.heavym.net/) packages effects and music response. [Map Club](https://map.club/docs/what-is-map-club) combines layers and shaders in a browser. Supply a few original looks that follow the actual perimeter, then let people replace them with their own clips. |
| 4 | Cast from the couch | Walk away, restart and recover without rebuilding the show | [MiniMad](https://madmapper.com/minimad/product) exports a mapped show to dedicated hardware and saves adjustments. Make phone disconnect, restart and failed renders first-class test cases. |
| 5 | Change the room with one tap | Another operator can take over | [VJs discussing handoff](https://www.reddit.com/r/vjing/comments/1e5eeng) describe familiar workflows and troubleshooting as reasons to choose Resolume. Offer a locked performance view with recognizable scene thumbnails and a way back to the last good scene. |
| 6 | Bring an existing creative workflow | Keep using custom patches, controllers and media libraries | [Resolume input selection](https://resolume.com/support/en/input-selection) and [IzzyMap](https://support.troikatronix.com/support/solutions/articles/13000014931-isadora-getting-started-with-projection-mapping-izzymap-) separate content routing from the output. Support clean exports now, then control messages, then live sources on proven hardware. |

**What would disprove this order?** Watch five new users try the two-box task without coaching. Record time to first aligned surface, wrong-mode taps, whether a content swap disturbs alignment, and whether they can reopen the show the following day. Ask returning artists what they used in their second session. If people cannot find media worth projecting, move starter looks up. If the wait is on the wall, optimize calibration before adding effects.

## Where to borrow interaction patterns

### Closest substitutes

| Product and model | What matters | What to implement independently |
|---|---|---|
| [Lazy Lighting Link](https://lazylighting.com/help/wireless-cast), commercial mobile | Phone editing paired with an Android TV or Google TV receiver | Pair once, show output health, hide editing controls on the wall. A Gen 2 Chromecast cannot install that companion app. |
| [SurfaBeam](https://www.surfabeam.com/), commercial mobile | Per-surface media and masks, TV receiver | Tap a surface to edit its media, crop or mask in a bottom sheet. Keep receiver setup outside the canvas. |
| [Map Club](https://map.club/docs/what-is-map-club), free web | No installation, project storage in the browser | Keep installation friction low. Make the board authoritative so changing phones does not lose the room. |
| [FaçadeSignage](https://www.videomappingsoftware.com/projection-mapping-software-features/easy-setup/), commercial desktop | Guided setup of physical surfaces | Open directly into a usable first quad. Ask for hardware choices only when sending output. |
| [MadMapper](https://madmapper.com/madmapper/features) and [MiniMad](https://madmapper.com/minimad/faq), commercial editor and player | Bézier masks, mesh warping, scenes and standalone deployment | Start with locked quads and polygon cutouts. Show a summary of what the player can reproduce before publishing a scene. |
| [HeavyM](https://www.heavym.net/), commercial | Built-in visuals, sound reaction and blending | Offer outline, fill and chase treatments keyed to surface boundaries. Keep intensity and speed accessible. |
| [ofxPiMapper](https://github.com/kr15h/ofxPiMapper/blob/master/README.md), open source | Distinct presentation, mapping and source modes on a small computer | Separate edit and play. Restore a verified show at boot. Raspberry Pi support does not establish K3B driver compatibility. |
| [Projection Mapper](https://github.com/AlixzanderDC/projection-mapper), browser project | WebGL homography, grid switch, JSON projects and separate windows | Use the same corner conventions in browser and export. Compare a grid in both paths at pixel level. |

### Live production and creative tools

| Reference | Transfer to Promin | Defer |
|---|---|---|
| [Resolume Arena](https://resolume.com/index.php/support/en/advanced-output) | One large source spanning several output slices, independent crop and destination, reusable output layouts | Full VJ mixer and multi-output routing matrix |
| [Millumin](https://help.millumin.com/docs/general/getting-started/) and [QLab](https://reference.qlab.app/docs/v5/video/video-cues/) | Named cues, a clear next action, manual override and rehearsable timing | General-purpose timeline and theatre automation |
| [TouchDesigner](https://derivative.ca/UserGuide/Palette%3AkantanMapper), [Isadora](https://support.troikatronix.com/support/solutions/articles/13000014931-isadora-getting-started-with-projection-mapping-izzymap-) | Stable surface IDs for external control, editable outlines and replaceable sources | Rebuilding a node editor |
| [Lightform](https://lightform.com/blog/close-of-business?p=3184), discontinued | A calibration assistant is attractive. Preserve local operation and portable projects if the service disappears. | Camera automation before manual calibration works |

### Open-source and developer references

- [MapMap](https://github.com/mapmapteam/mapmap) and [LPMT](https://github.com/hvfrancesco/ProjectionMapping) are useful desktop baselines for direct editing. MapMap describes a project format transition. Version Promin files from day one and keep migration fixtures.
- [Vorce](https://github.com/Vorce-Studios/Vorce) is particularly relevant because it already pursues Rust, wgpu, Bézier deformation and blending. [penumbra](https://github.com/alexanderalber/penumbra) explores a node workflow. Evaluate their design ideas separately from performance claims. Neither README validates a K3B workload.
- [p5.mapper](https://github.com/jdeboi/p5.mapper), [DOMMapper](https://github.com/ericrav/dommapper) and [Multisketch](https://github.com/dioptre/projection_mapper) suggest a small interface for original procedural visuals. Start with trusted, bundled generators that accept time, surface dimensions and a few parameters. Avoid running imported scripts on the board.
- [Splash](https://github.com/flathub/xyz.splashmapper.Splash) is a reference for immersive calibration. For a single projector the nearer opportunity is a global correction across the entire layout when the mount shifts.

Promin is MIT-licensed. These are behavioral references. Reimplement from requirements. Review each dependency, asset and distribution license separately before integrating code or shipping binaries. In particular LPMT identifies GPL-3.0. Free access alone does not establish code reuse rights.

## Broader market screen

I screened the [52 entries in Projection Mapping Central](https://projection-mapping.org/software/) by task, including adjacent hardware, codecs and utilities. This is a discovery index, not a claim that all entries compete directly or that the market ends at 52. The closer comparisons above add independent web and mobile projects. The groups below account for the full index. The less relevant groups received a directory-level review only.

| Job | Entries | Lesson for Promin |
|---|---|---|
| Draw and perform | 4mapper, DynaMapper, FaçadeSignage, HeavyM, HoloMapper, Lazy Lighting, LPMT, MadMapper, MapMap, Painting With Light, Resolume Avenue/Arena, The Reality Augmenter, VPT | Touch controls, shape tools, immediate results. Check editions before comparing features such as Arena mapping. |
| Play or cue a show | MiniMad, ofxPiMapper, Millumin, QLab, Showrunner | One dependable play action, persistent state, cue recovery |
| Program interactive visuals | Isadora, Max/Jitter, penumbra, TouchDesigner, vvvv | Connect to tools artists already use |
| Manage large productions | 7thSense Delta, Avolites Ai, ChamSys MediaMaster, disguise, Hippotizer, LightAct, Modulo Kinetic/Player, MXWendler, Pandoras Box, PIXERA, Screenberry, Smode, Unreal nDisplay, Ventuz, Vertex, WATCHOUT | Preview separately, stage changes and monitor output. Distributed rendering is outside the first release. |
| Align and blend | Blendy Dome VJ, Christie Mystique, Epson Projector Professional Tool, Panasonic Geometry Manager Pro, Procamcalib, Brown University projector-camera software, Scalable Display Technologies, Splash, VIOSO | Begin with test patterns and manual correction. Camera calibration and photometric matching need hardware trials. |
| Plan and prepare media | cebas, HAP, Mapping Matter, VirtualMapper | Offer a room rehearsal, aspect-ratio check and media preflight before arrival. |

## A practical interface

**Connect.** On the trusted network, open a QR pairing link displayed by the board. Show a device name, output resolution and an Identify button that briefly displays a unique numbered grid. Include manual IP entry if discovery fails. Show the difference between a reachable server and a receiver actively playing.

**Map.** Put the full canvas above a thumb-reachable tool strip. Start with a visible inset shape. When a handle is selected, place a magnified view away from the finger, allow one-output-pixel nudges, and offer snap, undo and redo. Give each corner a number shared with the projected test pattern. A rejected fold snaps back to the last valid position. Allow zoom without moving geometry. Add duplicate, align shared edges, hide, solo and lock before adding exotic shapes.

**Compose.** Selecting a surface opens Source, Fit and Mask controls. Default to preserving aspect ratio. Offer contain, cover, crop and explicit stretch. Provide two obvious actions for several surfaces, either repeat the clip on each or span it across the selection. A doorway exclusion mask stays attached to the room across scene changes. Distinguish black pixels from physically blocking projector light.

**Perform.** Use a separate read-only view of geometry. Show the live scene, next scene, elapsed time and receiver state. Keep a large Go button, pause, a tested blackout and a way to return to the previous scene. Label a pending change until the receiver confirms it. Never describe a Cast stop as blackout if it returns to a TV home screen. Give the operator a way to return from black. Provide text and icons alongside status colors.

## Engineering plan from the current repository

| Order | Present limitation | Smallest useful change | Acceptance test |
|---|---|---|---|
| 0 · Playback proof | [Cast control](../src/main.rs#L104) sends a single load. There is no continuous monitor. | Test one exported clip on Gen 2 first. Log receiver state, elapsed time, disconnects and unexpected exits. Add repeat and a fallback HDMI player before venue use. | Observe 30 loop boundaries, measure gaps, lock phone, interrupt Wi-Fi, reboot board, then run four hours. No silent stops or accidental takeover of a different user's session. |
| 1 · Durable rooms | [Corners](../src/index.html#L31) live in JavaScript. [Output](../src/main.rs#L198) uses temporary storage. | Persist versioned JSON on the board, stable IDs, normalized points, asset hashes, undo history for the session, atomic saves and previous revision. Export a portable project with a missing-media report. | Reload on another phone, restart service, relink one moved clip and undo a nudge. Layout survives. Reject stale edits from a second controller. |
| 2 · Fast alignment | [Preview](../src/index.html#L52) reveals the warp only after a full render. | Draw a projective texture in WebGL on the phone. On HDMI send corner updates to a dedicated output page over WebSocket. On Gen 2 offer an explicit short grid check. | Compare nine fiducials on a skewed test grid against the FFmpeg output. Target at most two output pixels of error. Measure wall latency separately. |
| 3 · Multiple surfaces | [Filter](../src/main.rs#L38) handles one quad with a black border. | Begin with two quads, independent alpha masks, shared input crops and ordered compositing. Cache renders by layout revision, source hash and output profile. | A foreground quad leaves the lower one visible outside its mask. Swap clips without moving corners. Move the entire layout and confirm all scenes follow. |
| 4 · Show operation | [Render](../src/main.rs#L98) replaces a single URL. | Publish immutable rendered files with unique URLs. Keep the active revision until the next one has been checked. Add scene thumbnails, previous, next, scheduled cues and last-good rollback. | Edit a draft mid-show, deliberately fail a render and verify the live file still plays and seeks. Rehearse any timed cue against a real clock. |
| 5 · Creative controls | One source path at startup | Add a local library, original boundary effects and an optional OSC bridge for scene selection and intensity. | Trigger a prepared scene from TouchDesigner. Disconnect the workstation and verify the board completes playback. |

### Two output paths with one project format

Keep a room with a projector profile, a global transform, named surfaces and fixed masks. A scene holds bindings from surface ID to media, crop, opacity and effect parameters. A cue identifies a scene and trigger. A render records the exact room and scene revisions. Changing alignment invalidates dependent renders, even though the person only edits it once. Estimate that rebuild cost before accepting a venue-wide correction.

- **Gen 2 Cast.** Use [supported H.264 media](https://developers.google.com/cast/docs/media) at 720p30 first. Pre-render complex scenes on a desktop when practical. Move files to the K3B for hosting and control. [Cast supports media queues](https://developers.google.com/cast/docs/android_sender/queueing), but the installed [rust_cast 0.21.0](https://docs.rs/crate/rust_cast/0.21.0/source/src/channels/media.rs) encodes REPEAT_OFF in both queue paths. Test a small repeat-mode change against the actual receiver. A sender reload after FINISHED can leave a gap. Never restart a deliberate pause or steal a session after a user switches apps. A [custom receiver](https://developers.google.com/cast/docs/web_receiver) is a later experiment.
- **HDMI.** Start with a full-screen local loop on the board. Verify decoding, browser acceleration and boot recovery on the actual Armbian image. This path is preferable for precise cues and reactive imagery if the board meets frame timing. A phone preview cannot establish projected latency. Keep a tested local file ready for a network failure.
- **TouchDesigner.** Bring rendered silent clips first. Use OSC for lightweight events. Live pixels require an active rendering source or a recreation of the effect on the player. A Windows Spout texture cannot directly feed a remote Linux board. Do not count on a live desktop patch once the laptop is shut.
- **Access.** The current server only checks Host and a header. Before shared-network use, pair controllers, separate operator and editor permissions, and give the receiver scoped media URLs. Keep management local. Verify the existing signage service can be restored before enabling any automatic startup.

### Hardware decision before adding more features

Measure a 60-second representative clip, a high-motion clip and a two-surface composition. Record render duration, peak memory, free space, sustained temperature, dropped frames, time from Cast request to first visible frame and the longest loop gap. Repeat with the phone asleep. These are proposed tests, not measured results.

If a minute of footage takes several minutes to rebuild, prepare long clips off-board and keep a very short alignment sample on the board. If Cast cannot meet the cue deadline, use HDMI for the timed segment. If HDMI decoding also fails, reduce the output profile and retest before promising unattended playback. Avoid making live countdown accuracy depend on the start time of a buffered stream.

**Later experiments.** A reference photo with four manually marked landmarks could guide realignment. Test at the same camera position and require confirmation against a real grid. Add mesh subdivisions for curved objects only after flat surfaces are robust. Reserve multi-projector synchronization, edge brightness calibration and 3D scanning for separate hardware work.
