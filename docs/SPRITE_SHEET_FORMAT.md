# Sprite-sheet PNG and JSON requirements

Choose **Avatar → Import sprite sheet…**, then select the JSON file. Keep its PNG
beside it. Import copies both into Inferint's avatar library; the original files
can then be moved. Starter avatars and a static reference picture need no manual
JSON. The **View sprite-sheet JSON requirements** button also shows an example
inside the app.

The machine-readable contract is
[schemas/sprite-sheet.schema.json](../schemas/sprite-sheet.schema.json).
Import also validates the decoded picture and the cross-field rules below.

## Files and layout

- One ordinary PNG, at most **5 MiB**, with no edge exceeding **4096 pixels**.
- One ordinary UTF-8 JSON file, at most **64 KiB**.
- Equal-size rectangular cells, with **no gutters or borders** between cells.
- Cell width and height are independently **1–512 pixels**. They need not be square.
- Columns and rows are independently **1–32**, with at most **128 cells** in total.
- PNG width must equal `columns × frameWidth`; height must equal `rows × frameHeight`.
- Number frames from **zero**, left to right, then top to bottom.
- `image` must be a plain sibling PNG filename. No URLs, directory separators,
  `..`, linked files or executable content are accepted.
- Transparency is supported and recommended for an overlay, but an opaque
  background is allowed. Use PNG originals rather than a JPEG screenshot of a grid.

## Required sequences

All six names are required: **idle**, **talk**, **blink**, **thinking**, **success**
and **error**. Runtime events `working` and `warning` map to thinking and error.
Additional sequence names can be stored, up to 32 sequences total.

Each sequence has a nonempty array of up to 128 valid frame indexes, `fps` between
1 and 24, and a boolean `loop`. A frame may be reused or repeated. A 32-cell
animation does not need 32 independently generated images. Sequence names use
lowercase letters, numbers, `_` and `-`, starting with a letter, up to 32 characters.

One-shot states return to idle after completing. Hidden/disabled displays stop
scheduling animation callbacks. A static picture uses one frame for all states
and never schedules an animation timer.

## Complete example

This example expects a **1024×512 PNG**, four columns by two rows, with 256×256
cells. Replace frame choices with the appropriate pictures from your atlas.

```json
{
  "schema": "inferint.sprite-sheet/1",
  "name": "My avatar",
  "image": "sheet.png",
  "frameWidth": 256,
  "frameHeight": 256,
  "columns": 4,
  "rows": 2,
  "sequences": {
    "idle": {"frames": [0, 7, 0, 7], "fps": 3, "loop": true},
    "talk": {"frames": [0, 1, 2, 1], "fps": 7, "loop": true},
    "blink": {"frames": [0, 3, 3, 0], "fps": 10, "loop": false},
    "thinking": {"frames": [4, 7, 4], "fps": 3, "loop": true},
    "success": {"frames": [0, 5, 5], "fps": 4, "loop": false},
    "error": {"frames": [0, 6, 6], "fps": 4, "loop": false}
  }
}
```

For a static PNG, set `presentation` to `static`, columns/rows to 1, frame width
and height to the PNG dimensions and every sequence's frames to `[0]`. The normal
size/file bounds still apply. The UI's **Use reference as static avatar** button
creates this manifest automatically, including conversion from JPEG.

## What validation establishes

Inferint checks the structure, dimensions, indexes, file bounds and native image
decode before activating an asset. A failed import leaves the prior avatar
selected. These checks do not establish anatomical quality, identity fidelity,
perfect animation continuity or permission to redistribute third-party art.
Preview every sequence before distributing a custom avatar.

The optional local Klein workflow generates twelve 512×512 expression images,
then packs them into twelve 256×256 cells in a **1024×768** sheet. The earlier
tiny-model/custom workflows can use the older 128-pixel/32-cell layout. Both use
the same schema; always use the manifest matching the actual PNG.
