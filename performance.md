# Arcade entry performance

The entry page contains one arcade cabinet with an overhead spotlight and dim wood flooring against a black background. There is no room, bar, deer head, pool table, hanging-light model, physics runtime or postprocessing in the active scene. A procedural rain window hangs on the far wall, dust drifts in the spotlight, and a coin-slot light blinks on the cabinet; none of them load assets.

The cabinet uses a procedural, dim CRT-style start screen. Clicking the cabinet or pressing Enter on its keyboard target loads the existing portfolio and moves the camera into its display. The back button returns to the cabinet. Desktop and portrait layouts frame the cabinet and display automatically; reduced-motion preferences skip the camera animation.

## Loading and rendering

- Only `/arcade-machine/Arcade_Machine.glb` is requested as a 3D model; its normal map is embedded. The floor reuses `/Floor.webp` and a 26 KB, 512-pixel version of the existing floor normal map.
- The upper marquee carries raised, beveled EFFAN / PORTFOLIO lettering derived from Andy Clymer's Tilt Neon font. A 14 KB local glyph subset creates actual 3D geometry. A canvas glow mask follows those same outlines, with a dark metal backing and a small amber point light; no full-screen bloom pass is needed. The original font and conversion script are retained in `assets/fonts` and `scripts/prepare-neon-font.py`; the SIL Open Font License is bundled alongside the font assets.
- Portfolio HTML, artwork and previews load after entry. The direct portfolio link remains available without WebGL.
- Closing the portfolio removes its iframe, stopping media playback. Re-entry creates a fresh menu.
- Enabling the Sound toggle loads a filtered 1.9-second electrical-hum loop and three separate metallic tink samples derived from the original recording (about 126 KB total). The hum stays very quiet and ducks further in the portfolio view. Tinks start from the same rendered frames as substantial flicker changes, with a short cooldown and at most three overlapping tails. There is no independent repeating tink track. Muting or hiding the tab suspends Web Audio; opening the portfolio cancels tink tails. Audio adds no WebGL animation loop. Source, CC0 and extraction details are recorded in `public/audio/sources.json` and `design/light-audio-separation.json`; regenerate with `python scripts/prepare-light-audio.py` (NumPy and FFmpeg required).
- The same Sound toggle adds rain and thunder synthesised in Web Audio (`weatherSound.js`), with no files to download. Rain is an 8-second looped noise bed with droplet ticks, filtered as if heard through the window, with slow gusts, at about the hum's level. Each lightning flash schedules a filtered brown-noise thunder roll 1-3.5 seconds later, panned towards the window. Rain drops to 40% while reading; thunder is cancelled on entry, mute or hide.
- Rendering is on demand: one frame for changes, or frames during a camera transition. The spotlight reuses the earlier tube light's 120-500 ms flicker bursts, 25-100 ms pulses and 1.8-7 second pauses. Timers render only changed light levels, with no continuous animation loop. Flicker pauses while reading, when hidden, and with reduced motion enabled. Reading and reduced-motion idle views produce zero ongoing WebGL draw calls after settling.
- Ambient lighting is zero: there are no ambient, hemisphere or probe lights and no environment map. Illumination comes from the overhead spotlight, direct key/rim lights and the screen's point light.
- The overhead spotlight casts one cached 1024-pixel shadow. The wood floor has high roughness and a dark brown tint that reveals its boards under direct light. Its wider, soft fade into black keeps the ground dim without a visible platform edge.
- A single open cone with a transparent shader gives the spotlight a faint haze. Its edges and ends are feathered, it fades out above the cabinet roof, and its brightness follows the existing flicker. This is a visual approximation without volumetric shadows; it adds no assets or postprocessing. The entry camera leaves a little headroom for the beam. Haze fades away during the portfolio zoom and adds no ongoing animation loop.
- General atmosphere combines light black distance fog with three mist layers around the cabinet base and a visible haze layer behind it. The mist extends higher around the lower cabinet, with enough opacity to read against the dark floor. Procedural noise drifts slowly, tinted by the existing direct lights; no new textures or ambient lights are added. Drift requests at most ten frames per second in the entry view and stops when hidden, reading, or using reduced motion. The mist fades out with the portfolio zoom. Transparent layers respect opaque scene depth; this approximates scattering without volumetric shadow calculations.
- Rendering has a 1.44 million pixel budget and a maximum device pixel ratio of 1.25. HTML remains at native display resolution.
- No baked lightmaps or other new downloaded artwork are required.
- Dust (`beamDust.js`): about 220 point sprites inside the spotlight cone, positioned in the vertex shader from a time uniform. They follow the spotlight's flicker and the haze's zoom fade, and move only on the existing 10 fps atmosphere tick.
- Coin slot (`coinSlot.js`): a lit slot, additive halo and a short-range red point light on the coin door. It blinks INSERT COIN with an occasional sputter on its own timer, which stops while reading, when hidden and with reduced motion (steady on).
- Rain window (`nightWindow.js`): one shader quad for the glass, frame and sill (night sky, clouds, veiled moon, treeline, rain outside, fogged glass with running drops, trails and beads), an additive wall-glow quad, and an additive floor patch that traces each floor point back to the window so the same drops dapple the light. It is placed by casting from the entry camera onto a wall plane at x = -4, so it sits beside the cabinet on wide screens and above it on tall ones. Lightning every 18-44 seconds flashes the sky, wall, patch and a cold directional light for a few frames; it runs only while the atmosphere tick does.

The production scene JavaScript is approximately 160 KB gzip, compared with 318 KB for the earlier room. The existing Three.js chunk warning remains. Original room assets are retained in the repository but are not requested by this scene.

## Verification

Run `npm run build` and `node scripts/verify-performance.cjs` on Windows with Chrome installed. The browser check serves local source and assets through Chrome's debugging pipe without needing local network access. It checks the single-model loading path, spotlight placement and actual flicker, rendered haze visibility and light-off behavior, display clarity, floor brightness, deferred portfolio loading, reduced-motion idle and reading draw counts, desktop mouse navigation, mobile keyboard entry, closing/reopening, hidden-page timers, resolution limits and WebGL fallback.

Screenshots: `design/arcade-entry-desktop.png`, `design/arcade-open-desktop.png`, `design/arcade-entry-mobile.png`, and `design/arcade-open-mobile.png`. Results: `design/arcade-entry-verification.json`.

Soft-cone previews: `design/arcade-soft-cone-desktop.png` and `design/arcade-soft-cone-mobile.png`.

General-fog previews: `design/arcade-fog-desktop.png` and `design/arcade-fog-mobile.png`.

Neon-marquee previews: `design/arcade-neon-desktop.png` and `design/arcade-neon-mobile.png`.
