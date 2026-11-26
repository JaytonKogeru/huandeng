import json
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import types
from pathlib import Path
from zipfile import ZipFile

from PIL import Image, ImageDraw


class ConverterTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.root = Path(self.dir.name)

    def invoke(self, *args):
        return subprocess.run([sys.executable, "-m", "cell_offline", *map(str,args)],
                              capture_output=True, text=True, timeout=60)

    def test_native_svg_unicode_and_hole(self):
        p = self.root/"test.svg"
        p.write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500">'
            '<path d="M 10 10 L 100 10 L 100 100 L 10 100 Z M 30 30 L 30 70 L 70 70 L 70 30 Z" fill="#059a87"/>'
            '<text x="130" y="180" fill="#233456" font-size="36">ΔG μM</text></svg>',
            encoding="utf-8")
        out,scene = self.root/"out.pptx", self.root/"candidate.cell.json"
        res = self.invoke(p, "--output", out, "--scene", scene)
        self.assertEqual(res.returncode, 0, res.stderr)
        with ZipFile(out) as fh:
            xml=fh.read("ppt/slides/slide1.xml").decode()
            self.assertIn("<a:custGeom>",xml)
            self.assertIn("ΔG μM",xml)
            self.assertNotIn("<p:pic>",xml)
        self.assertEqual(len(json.loads(scene.read_text(encoding="utf-8"))["atoms"]), 2)
        self.assertNotEqual(self.invoke(p,"--output",out).returncode,0)

    def test_small_bitmap_refuses_default_replacement(self):
        p=self.root/"test.png"
        image=Image.new("RGB",(280,220),"white")
        ImageDraw.Draw(image).rounded_rectangle((36,30,180,200),radius=30,fill="#388099")
        image.save(p)
        out, scene, report = [self.root/name for name in ("out.pptx","candidate.cell.json","report.json")]
        res=self.invoke(p,"--no-text","--output",out,"--scene",scene,"--report",report)
        self.assertEqual(res.returncode,2,res.stderr)
        self.assertFalse(out.exists())
        self.assertEqual(json.loads(report.read_text())["status"],"review")
        self.assertEqual(json.loads(scene.read_text())["review"]["status"],"review")
        res=self.invoke(p,"--no-text","--output",out,"--allow-review")
        self.assertEqual(res.returncode,2,res.stderr)
        self.assertTrue(out.exists())

    def test_rapidocr_v1_accepts_string_confidence(self):
        from cell_offline.ocr import _rapid_groups
        class FakeReader:
            def __call__(self, image):
                return [[[[1,2],[23,2],[23,12],[1,12]],"Local label","0.875"]], 0.01
        with patch.dict(sys.modules,{"rapidocr_onnxruntime":types.SimpleNamespace(RapidOCR=FakeReader)}):
            group, = _rapid_groups(Image.new("RGB",(32,32),"white"))
        self.assertEqual(group[0]["conf"],87.5)

    def test_blocks_input_overwrite(self):
        p=self.root/"source.pptx"
        p.write_bytes(b"original")
        res=self.invoke(p,"--output",p,"--overwrite")
        self.assertNotEqual(res.returncode,0)
        self.assertEqual(p.read_bytes(),b"original")


if __name__ == "__main__":
    unittest.main()
