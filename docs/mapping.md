# Mapping a room

Select a surface in **Map**. Unlock it to edit. **Close** discards a pending warp, picture adjustment or calibration and stops the temporary preview. Applying a change updates that surface across scenes. Use **Undo** to reverse it.

## Stack shapes

In **Map**, tap a shape under **Add shape** to place it over the selected surface. Drag inside to move it. Drag a corner to resize around the center. Turn off **Keep proportions** to fit individual corners to a tilted wall.

For concentric circles, tap **Circle**, then **Stack copy** and **−10%**. Choose a different source for the smaller circle in **Create**. Select either circle by name in the surface list to edit it, even when it's covered. **Raise** and **Lower** change the stacking order.

For custom outlines, use **Draw mask**. Tap to add points, drag existing points to adjust them, then tap **Done**.

## Pass an animation behind a gap

1. In **Map**, fit a surface to each cupboard. Give both the same **Group** name to leave other surfaces alone.
2. In **Create**, choose the animation on one cupboard and select **Span across group**. With no group, **Span across surfaces** includes every nonblank surface. This copies the current scene?s settings. Repeat after editing the source or speed. Each box shows its part of one wall-wide frame, so movement continues through the gap.
3. If a wide surface also covers the gap, add **+ Blank box** and drag its corners over the area to keep dark. Use **Raise** and **Lower** to position it above the animation and below any foreground content. Separate boxes with nothing underneath already leave the gap dark.

Blank boxes block the layers below them across scenes. **Hide** reveals the layers below. Turn off **Blank** in Map to use the box as a normal surface. The alignment grid still shows on blank boxes.

## Align from a phone

1. Save the current setup in **Profiles**. Select **Calibrate** and **Project markers**. The temporary grid covers the assigned projector or the current output for a shared surface. Use a live output with normal brightness and saturation. Turn off Solo, effects and mixing first.
2. Photograph all four dots and your target wall together. Keep the controller open while projecting. If switching to the camera suspends your browser, use a second device for the photo. Choose the image on the controller. It stays in the browser.
3. Check each detected center. Drag any misplaced or missing dots into position. The order clockwise from the upper left is red, green, magenta, yellow.
4. Choose **Set wall corners**. Drag the four handles to outline the desired area in the photo, inside the projector frame. **Apply calibration** maps these points back to projector coordinates and clears previous bends, curves and mesh offsets. Masks and color settings stay in place.

The calculation assumes one flat plane. Bright objects can confuse detection. Use separate captures for walls at different angles and refine uneven surfaces by hand.

## Depth wave

1. Map an unlocked surface and use a live browser receiver. Turn off Grid, Solo, blackout, playlist, mixing and effects. For a shared surface, select the projector to scan. The saved layer will play on all outputs assigned to the surface.
2. Open the controller over HTTPS or localhost. Mount the camera to the left or right of the projector, facing the same direction, with the full surface in frame. Dim ambient light and keep the camera and objects still.
3. Choose **Map → Depth wave → Start camera**. **Scan surface** flashes 26 alternating stripe patterns over about 26 seconds. Keep the controller in the foreground. Avoid scanning around anyone sensitive to flashing light.
4. Check the grayscale preview. Black indicates unreadable cells. Close to discard or **Apply depth wave** to replace the current scene's layer and add the depth PNG to the media library. Camera frames stay on the controller. Adjust **Speed** in Create.

The scan decodes complementary Gray codes into a 128 × 64 map. It estimates relative relief from horizontal displacement after removing a fitted plane. Camera placement sets the direction of the wave. This is not a metric 3D model. Perspective, shadows, reflective objects and receiver lag can distort it. If the preview looks noisy, reduce the angle between camera and projector and check that the receiver follows the stripes. Rescan after moving the projector or subject.

Run `node tests/depth.cjs` with Playwright and Chrome to exercise the scanner and both WebGL renderers using a simulated camera.

## Refine the result

- **Warp mesh** adjusts 25 points. Drag a point, or select one with Previous and Next and nudge it by one output pixel. The four outer corners are shared with the main editor. Edits that flip a mesh triangle are rejected. Reset mesh clears offsets and keeps the corners.
- **Bézier edges** gives each edge two handles. Mesh offsets and curves combine. Straighten edges clears just the curve handles.
- **Color & blend** adjusts RGB gains and gamma, all neutral at 1. Set matching widths on facing edges as percentages of each surface. Adjust blend gamma while watching the overlap. Values above 1 darken the seam. Reset clears both color and blending in the draft.
- **3D room** shows surface outlines in a schematic room. Pick a wall or floor, orbit and adjust elevation. Saved placement only affects the preview.
- **Profiles** stores the room’s geometry, masks, projector assignments, picture settings and preview placements with the project. Restore matches surface IDs, skips locked or missing surfaces and preserves scene content. Export the room layout to carry profiles with the show.

Run `node tests/geometry.cjs` for geometry and calibration checks. Add `--mobile` with Playwright and Chromium available for a phone-sized WebGL test using a synthetic photograph. The test uses an isolated page and needs no server.
