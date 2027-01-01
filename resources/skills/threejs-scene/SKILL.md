---
name: threejs-scene
description: Author and headlessly verify interactive Three.js scenes as self-contained HTML.
---
Build Three.js (WebGL) scenes as single self-contained HTML files that can be opened and verified without a build step.

Steps:
1. Write one HTML file loading Three.js from a CDN (or an inline bundle if offline is required). Set up renderer, scene, camera, lights, and a render loop.
2. Keep it deterministic: fixed seed for any randomness, fixed camera, and no time-dependent state unless intended.
3. Add the subject geometry, materials, and animation. Prefer simple, readable code.
4. Verify headlessly: open the file in a headless browser, capture the canvas, and confirm it renders (non-blank, expected subject). Check the console for errors.
5. Iterate until the capture matches intent.

Verification: the headless render is non-blank and shows the intended subject; the console is clean.

Limitations: complex asset pipelines (loading external models/textures) need those assets supplied. Grants no permissions.
