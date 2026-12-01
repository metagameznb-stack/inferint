"""Deterministic offline assembly tests; no model, GPU or network is required."""
import importlib.util
from pathlib import Path
import unittest
from PIL import Image, ImageDraw, ImageChops

spec = importlib.util.spec_from_file_location("inferint_sprite_rig", Path(__file__).resolve().parents[1]/"resources/sprite/comfy-node/rig.py")
rig = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rig)

class RigTests(unittest.TestCase):
    def reference(self):
        im = Image.new("RGBA", (512, 512))
        d = ImageDraw.Draw(im)
        d.rounded_rectangle((80, 40, 432, 480), radius=65, fill=(60, 150, 210, 255))
        return im

    def test_sheet_layout_alpha_and_required_state_motion(self):
        sheet, info = rig.assemble(self.reference())
        self.assertEqual(sheet.size, (1024, 512))
        self.assertEqual(sheet.mode, "RGBA")
        self.assertEqual(info["frames"], 32)
        self.assertEqual(sheet.getpixel((0, 0))[3], 0)
        frames = [sheet.crop(((i%8)*128, (i//8)*128, (i%8+1)*128, (i//8+1)*128)) for i in range(32)]
        self.assertTrue(all(f.getchannel("A").getbbox() for f in frames))
        for offset, count in [(0,8),(8,6),(14,4),(18,6),(24,4),(28,4)]:
            self.assertGreater(len({f.tobytes() for f in frames[offset:offset+count]}), 1)
        colors = sheet.getcolors(256)
        self.assertIsNotNone(colors)
        self.assertLessEqual(len(colors), 64)

    def test_bad_guides_fail_instead_of_drawing_a_floating_mouth(self):
        with self.assertRaises(ValueError):
            rig.assemble(self.reference(), mouth_y=2)
        with self.assertRaises(ValueError):
            rig.assemble(Image.new("RGBA", (128, 128)))

    def test_flat_background_matte_and_explicit_portrait_fallback(self):
        im = Image.new("RGB", (128, 128), "white")
        ImageDraw.Draw(im).rectangle((35,15,92,118), fill="blue")
        matte, method = rig.matte(im)
        self.assertEqual(method, "border-connected-matte")
        self.assertEqual(matte.getpixel((0,0))[3], 0)
        self.assertEqual(matte.getpixel((60,60))[3], 255)
        uniform, method = rig.matte(Image.new("RGB", (128,128), "gray"))
        self.assertEqual(method, "portrait-window-fallback")
        self.assertEqual(uniform.getpixel((0,0))[3], 0)

if __name__ == '__main__':
    unittest.main()
