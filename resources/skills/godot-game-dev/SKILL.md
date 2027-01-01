---
name: godot-game-dev
description: Build and iterate on Godot games with headless builds, deterministic checks, and playtest verification.
---
Workflow for Godot game development that is verifiable without a GUI.

Prerequisite: Godot 4 installed (godot / Godot_v4 on PATH or a known binary). If it is absent, say so and stop.

Steps:
1. Scaffold or open the project (project.godot). Keep a deterministic core where gameplay logic is pure and testable.
2. Build scenes and write GDScript. Prefer small, testable scripts; separate logic from presentation.
3. Build/run headless: godot --headless for imports, checks, and CI-style validation. Run the game headless to catch script errors, crashes, and freezes.
4. Add tests for the deterministic core (GUT or plain asserts) plus a smoke test that plays the game once and lists errors.
5. Iterate: change one thing, re-run headless, and confirm the result before moving on.

Verification: the headless run completes with zero script errors; deterministic-core tests pass byte-identically across runs.

Limitations: live playtesting of feel/input is a human step. Grants no permissions.
