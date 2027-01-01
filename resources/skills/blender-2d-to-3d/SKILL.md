---
name: blender-2d-to-3d
description: Convert a 2D image into a 3D model using machine vision plus headless Blender, with no CUDA dependency.
---
Turn a flat image into a 3D asset with vision-guided Blender scripting. CPU-only; no GPU/CUDA dependency.

Prerequisite: Blender installed (blender on PATH or a known binary). If it is absent, say so and stop — do not guess or fabricate output.

Pipeline:
1. Read the 2D input (file, camera, or screen capture) with the vision capability. Describe the subject, its shapes, depth cues, and what it represents.
2. Choose a conversion that fits the subject:
   - Heightmap/displacement: best for logos, illustrations, maps, terrain, coins. Grayscale the image and use it as a displacement/height map on a subdivided plane.
   - SVG/vector extrusion: best for icons, text, logos. Import the vector as curves, then extrude/solidify.
   - Parametric: best for structured objects. Build from the vision-derived dimensions with primitives.
3. Write a bpy script for headless Blender (blender -b --python script.py). Keep it deterministic and side-effect-free.
4. Run it, render a preview on CPU, and have vision verify the result against the input. Iterate on the script until it matches.
5. Export GLB/OBJ/STL as an artifact.

Verification: the rendered preview must visibly correspond to the source image. Stop if Blender is missing or the vision read is ambiguous.

Limitations: organic photo-to-photorealistic scans need a neural 3D model (GPU); this skill covers structured/relief/extruded conversion. Grants no permissions.
