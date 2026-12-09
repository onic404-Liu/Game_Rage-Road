---
name: threejs-3d-model-builder
description: Build high-detail, interactive procedural 3D models in a single HTML file using Three.js (r160+) with layered geometry (15+ parts), procedural CanvasTexture PBR and normal maps, RoomEnvironment IBL, three-point lighting with contact shadows, SSAO/Bloom/FXAA post-processing, OrbitControls inspection UI, and zero-CDN inline bundling support for strict-CSP or offline preview webviews. Use when the user asks to create, upgrade, or convert a reference image or game unit into a rotatable 3D web model, Three.js component, or interactive 3D showcase.
---
# threejs-3d-model-builder

Build production-grade, procedural Three.js 3D models in a single self-contained HTML viewer with physically based materials, studio lighting, post-processing, and reusable code export.

## When to Use

- The user asks to build or improve a 3D model in Three.js for the web.
- The user uploads a concept image, turnaround sheet, or game unit and wants a rotatable 3D web model.
- The user requests a single-file Three.js 3D showcase or reusable procedural mesh generator.

## Steps

### 1. Plan Proportions, Axis Convention, and Part Hierarchy

Before writing geometry code:
- Lock a single **coordinate convention** (e.g., `+Z` = front, `-Z` = rear, `+Y` = up, `+X` = left) and verify every sub-assembly's front-to-back placement against it.
- Define real-world dimensions (`length x width x height` in meters) and break the subject into at least 15 named parts organized into three tiers:
  1. **Primary Body (Main Hull):** Core silhouette, chassis, frame, or main casing.
  2. **Secondary Structure:** Functional sub-assemblies (axles, suspension, fenders/wheel arches, grilles, roll cages, turrets, doors, wheels, mounts).
  3. **Fine Details:** Bolts, rivets, panel seams, bevels, tire treads, louvers, latches, lights, spare tires, cables, and antennas.
- Align the lowest ground-contact surface accurately to `y = 0` so the model sits flush on the shadow catcher.
- Cross-check all key silhouette anchors against the reference (e.g., front fenders, radiator grille, mounted gear) so none are missing or buried inside overlapping hulls.

### 2. Set Up Single-HTML Three.js Runtime (r160+) & Strict-CSP Offline Bundling

- For repository/source HTML, configure ES modules via `<script type="importmap">` pointing to Three.js r160+ (e.g., r170) and its `addons/` path.
- **Strict-CSP / Sandboxed Preview Artifacts (Zero-CDN Inline Build):**
  HTML artifact preview panes and mobile WebViews block all external CDNs (`cdn.jsdelivr.net`, `unpkg.com`, `esm.sh`) via Content Security Policy:
  - Always produce a **zero-CDN self-contained artifact HTML** by bundling `three` and only the imported `examples/jsm/` addons inline into a classic `<script>` via a temporary `esbuild --bundle --minify --format=iife` build in `/tmp` (never leaving `node_modules` or `package.json` inside the repository workspace).
  - Escape any `</script` sequences as `<\/script`, remove `<script type="importmap">` completely, and preserve the unminified `createModelMesh()` source string in a fallback constant (`window.__EXPORT_FACTORY_SRC__`) so one-click code export still outputs readable JS.
- **Mobile WebView Init Guards:**
  - Resolve initial viewport dimensions safely (`const initW = container.clientWidth || window.innerWidth || 390; const initH = container.clientHeight || window.innerHeight || 720;`) and reuse them across `renderer`, `camera`, `composer`, `ssaoPass`, `bloomPass`, and `fxaaPass`.
  - Observe container resizes with `ResizeObserver` (ignoring `w <= 0 || h <= 0` transient frames during mobile modal/sheet transitions).
  - Wrap `new THREE.WebGLRenderer(...)` in `try/catch` with an explicit diagnostic overlay message if WebGL fails to initialize.
- Configure `WebGLRenderer` with `antialias: true`, `ACESFilmicToneMapping`, `SRGBColorSpace` output, and `PCFSoftShadowMap`.

### 3. Model with Curved and Beveled Geometries

Avoid assembling objects solely out of bare `BoxGeometry` and `SphereGeometry`:
- Use `RoundedBoxGeometry` for beveled panels, housings, and crates.
- Use `ExtrudeGeometry` with `bevelEnabled: true` for custom profiles, fenders, brackets, and armor plates.
  - Center the extrusion depth (`translate(0, 0, -depth / 2)`) before rotating, and verify that rotating a 2D side profile by `±Math.PI / 2` maps the nose/hood to `+Z` (front) rather than flipping it backward into `-Z`.
  - Normalize `ExtrudeGeometry` UVs to `[0, 1]` using its bounding box (`computeBoundingBox()`) so procedural `CanvasTexture` maps do not tile into visible grid patterns on sloped surfaces.
- Use `LatheGeometry` for cylindrical/turned parts (rims, barrels, exhausts, housings, lenses).
- Use `TubeGeometry` along `CatmullRomCurve3` for roll bars, bumpers, coils, hoses, and whip antennas.
- Group parts cleanly inside named `THREE.Group` containers so wireframe inspection, animation, and code export stay modular.

### 4. Build Procedural PBR Materials and IBL

- Use `MeshPhysicalMaterial` and tune `roughness`, `metalness`, and `clearcoat` per material type (painted metal, matte gunmetal, rubber, glass, fabric, emissive lamps).
- On light or pearl-metallic hulls, keep base albedo slightly below pure white (e.g., `#c4d4e6`) with strong panel seam strokes (`~0.65` alpha) and subtle panel value shifts so specular highlights never clip plating details to flat white.
- For small canopies/glass inside multi-pass `EffectComposer` scenes, avoid `transmission > 0` (which triggers an expensive full-scene transmission render pass every frame); use `transparent: true`, `opacity: 0.72–0.8`, `clearcoat: 1.0`, `clearcoatRoughness: 0.04`, and boosted `envMapIntensity` (`1.6–1.8`).
- Generate `CanvasTexture` maps procedurally at startup:
  - **Albedo & Roughness maps:** Layer base color, edge wear, fine scratches, panel lines, and lower-edge dust/grime.
  - **Normal maps:** Compute tangent-space normal maps (e.g., Sobel filter over a procedural height canvas) for scratches, diamond tread, tire lugs, and surface grain.
- Generate environment reflections using `PMREMGenerator` and `RoomEnvironment` assigned to `scene.environment`.

### 5. Configure Three-Point Lighting and Contact Shadows

- Add `HemisphereLight` for ambient sky/ground fill plus a three-point rig (Key directional light, cool/warm Fill light, and Rim backlight to separate silhouette edges).
- For dark-painted or matte metallic models against dark studio backgrounds, boost Rim light, Fill light, and IBL intensity so dark panels, exhausts, and turrets remain crisp and legible on mobile screens instead of crushing into the background.
- Keep studio hangar floors matte and low-reflection (`roughness ~0.78`, `metalness ~0.22`, `envMapIntensity ~0.4`) so bright metallic hulls and soft contact shadows maintain clear visual contrast instead of turning gray under IBL.
- Enable shadows on the Key light with `mapSize` 2048x2048, tight shadow camera bounds, and tuned `shadow.bias` / `shadow.normalBias`.
- Add a ground plane that receives shadows (`ShadowMaterial` or matte studio disk) and layer a soft radial procedural contact shadow mesh right beneath the object at `y = 0.002` to ground it visually (marked `userData.skipWireframe = true`).

### 6. Add Post-Processing Pipeline

Set up `EffectComposer` in this order:
1. `RenderPass`
2. `SSAOPass` (guard behind `if (renderer.capabilities.isWebGL2)` with `try/catch`, using subtle kernel radius and intensity for crevice depth)
3. `UnrealBloomPass` (for bright metallic models, raise threshold above `1.2`, e.g. `1.25–1.30`, with mild strength `0.28–0.32` so only `emissiveIntensity >= 1.6` lamps/coils glow while hull armor remains glare-free)
4. `OutputPass` (applies ACESFilmic tone mapping and sRGB conversion)
5. `ShaderPass(FXAAShader)` (final anti-aliasing pass, updating `resolution` uniform on init and window/container resize)
- Wrap `composer.render()` inside the animation loop in a one-shot `try/catch` that falls back to `renderer.render(scene, camera)` if a constrained mobile WebView fails post-processing compilation, ensuring the canvas never renders blank.

### 7. Build Interactive Viewer Controls, Portrait Framing, and Code Export

Include a clean, responsive, minimalist HUD (no horizontal overflow on mobile) with:
- Damped `OrbitControls` with min/max distance and polar angle limits above ground.
- **Adaptive Portrait Framing (`aspect < 0.85`):** On tall portrait mobile viewports (`390×844`), `PerspectiveCamera` horizontal FOV narrows sharply. Scale initial camera offset and all camera preset vectors by `mult = clamp(1.06 / aspect, 1.0, 2.65)` (and raise `controls.maxDistance` accordingly, e.g. `28.0`) so wide silhouettes fit completely onscreen without left/right cropping.
- Toggle for smooth auto-rotation.
- Toggle for wireframe mode to inspect topology and part hierarchy.
- Quick camera angle presets (0 deg, 45 deg, 90 deg, 180 deg, top) kept compact in a single row on mobile (`grid-template-columns: repeat(5, minmax(0, 1fr))` with short labels) so buttons do not wrap into an extra orphan row and shrink the 3D viewport.
- Optional animation/light toggles and a one-click copy button to export a clean, standalone `createModelMesh()` function (`window.__EXPORT_FACTORY_SRC__ || createModelMesh.toString()`). Guard `navigator.clipboard.writeText()` with a short timeout (`Promise.race`, `250ms`) plus a hidden `<textarea>` + `document.execCommand('copy')` fallback so export never stalls inside sandboxed WebViews.

## Gotchas

- **CSP blocking external CDNs in preview iframes:** Sandboxed HTML artifact previews block `<script type="importmap">` requests to external CDNs (`cdn.jsdelivr.net`, `unpkg.com`), silently leaving a blank background and HTML controls with no 3D canvas. Always inline-bundle `three` + used addons for standalone artifacts and verify in Playwright by aborting all `http*://**/*` routes.
- **`ExtrudeGeometry` axis flip & UV tiling:** Rotating a 2D side-profile extrusion by `±Math.PI / 2` easily reverses front (`+Z`) and rear (`-Z`), causing hoods or cabs to clip backward into cargo beds. Always verify the forward sign mathematically and normalize `ExtrudeGeometry` UVs against its bounding box to prevent grid-like tiling artifacts on angled panels.
- **Hull bloom washout on light/metallic models:** At default Bloom threshold `<= 0.9`, pearl/white hull specular highlights exceed `1.0` in HDR and bloom into glare. Keep bright hull albedo near `#c4d4e6` and set `UnrealBloomPass` threshold to `1.25–1.30`.
- **`transmission` double-pass overhead:** Setting `MeshPhysicalMaterial.transmission > 0` forces an extra full-scene render pass every frame inside `EffectComposer`; prefer transparent clearcoat glass with high `envMapIntensity`.
- **Dark models crushing on mobile:** Dark matte armor or black parts blend into dark studio backdrops unless Rim/Fill lighting and `RoomEnvironment` reflection intensity are strong enough to define silhouette edges.
- **Portrait mobile camera cropping:** Presets tuned for `16:9` desktop (`1280×720`) crop wide ships or vehicles horizontally on `390×844` mobile unless camera distance scales adaptively for `aspect < 0.85`.
- **Headless Playwright WebGL screenshot timeout:** Launching Chromium with `--use-gl=angle --use-angle=swiftshader` can hang `page.screenshot()` on multi-pass `EffectComposer` scenes. Use `args=['--enable-unsafe-swiftshader']` alone (no `--use-gl=angle`), wait deterministically via rendered frame count, and capture at `device_scale_factor=1`.
- **EffectComposer color shift:** Always place `OutputPass` after `SSAOPass` and `UnrealBloomPass`, and keep `FXAAShader` last, otherwise tone mapping or sRGB output will look washed out.
- **Floating or clipping models:** Verify wheel radius or skid pad height mathematically so the bottom contacts `y = 0` exactly.
- **Shadow acne or peter-panning:** Keep the directional light shadow frustum tight around the model bounding box (e.g., +/- 4.8m) instead of leaving default wide bounds.
- **Wireframe toggle cleanup:** Store each mesh's original material wireframe state or toggle safely across traversed meshes using `userData.skipWireframe` so transparent glass, hangar floors, and contact-shadow planes stay intact.