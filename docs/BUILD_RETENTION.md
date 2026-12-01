# Build cleanup — 2026-12-01

The user requested removal of all but the four newest Inferint builds. Versions
were sorted numerically, not by folder name or modification time.

Retained:

1. `dist-0.51.0` — frozen alpha candidate.
2. `dist-0.50.0` — installed production.
3. `dist-0.40.0` — rollback.
4. `dist-0.38.0` — rollback.

**44 older build folders were removed**, recovering **118,661,550,080 bytes**
(about 118.7 GB). E: then had about 133.5 GB free. This follows the earlier approved
removal of two disposable deployment-test copies, which recovered another 27.9 GB.
The superseded 0.36.0 rollback is included in the user's new retention instruction.

Every removal target was resolved as a direct child of `E:/agent/inferint`, matched
the numeric `dist-x.y.z` pattern, and excluded the retained versions. The cleanup
checked for user-data folders, linked directories and active processes referring
to the target builds. Production data, original models, the current launcher and
the four retained builds remain intact.

The separate `E:/agent/harbor` tree, Strata data/models, unrelated drive contents
and remaining optimization caches were not removed. Their current sizes do not
establish the historical change from the user's reported 700 GB free before the
project. Raw inventories/cleanup receipts remain local and are excluded from Git.

This records a completed one-time cleanup. It does not install an automatic
deletion job. Source 0.52.0 is not a built/installed release; no fifth build folder
was created for the sprite source implementation.
