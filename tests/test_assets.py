"""Keep release files in sync with the reviewed artwork and font terms."""
import hashlib
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'extension'))
import deploy


class AssetTests(unittest.TestCase):
    def test_service_icons(self):
        with tempfile.TemporaryDirectory(prefix='luma-icon-test-',dir='/tmp') as home:
            subprocess.run(['gjs','-m',str(ROOT/'tests/service-icons.js')],check=True,
                           env=dict(os.environ, XDG_DATA_HOME=home))

    def test_inventory(self):
        manifest = (ROOT/'docs/asset-audit.sha256').read_text().splitlines()
        expected = {name: digest for digest, name in (line.split('  ', 1) for line in manifest)}
        self.assertEqual(len(manifest), len(expected))
        # The offline source ZIP omits the website. Check the complete tree in CI.
        if not (ROOT/'site').exists() and not (ROOT/'SITE.md').exists():
            expected = {name: h for name, h in expected.items() if not name.startswith('site/')}
        paths = [p for directory in ('extension/assets', 'previews', 'site/assets')
                 for p in (ROOT/directory).rglob('*') if p.is_file()]
        self.assertEqual({str(p.relative_to(ROOT)) for p in paths}, set(expected))
        for path in paths:
            self.assertFalse(path.is_symlink(), path)
            self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(),
                             expected[str(path.relative_to(ROOT))], path)
        for filename in re.findall(r'previews/[\w.-]+', (ROOT/'README.md').read_text()):
            self.assertIn(filename, expected)

    def test_runtime_assets(self):
        assets = ROOT/'extension/assets'
        self.assertEqual((assets/'codex.png').read_bytes(), (assets/'mesh-lagoon.png').read_bytes())
        self.assertFalse((assets/'whatsapp.png').exists())
        self.assertIn('Albert Sans', (ROOT/'extension/stylesheet.css').read_text())
        directories = [assets/'fonts']
        if (ROOT/'site').exists():
            directories.append(ROOT/'site/assets/fonts')
        for directory in directories:
            notice = (directory/'OFL.txt').read_text()
            self.assertIn('Albert Sans Project Authors', notice)
            self.assertIn('SIL OPEN FONT LICENSE Version 1.1', notice)

    def test_credits_ship_with_the_artwork(self):
        for name in ('NOTICE', 'THIRD_PARTY.md'):
            text = (ROOT/name).read_text()
            self.assertIn('https://creativecommons.org/licenses/by/4.0/', text)
            self.assertIn('extension/assets/fonts/OFL.txt', text)
            self.assertIn('unmodified', text)

    @unittest.skipUnless((ROOT/'site').exists(), 'Website omitted from offline setup')
    def test_replays_match_panel_bounds(self):
        from PIL import Image
        data = (ROOT/'site/widgets.js').read_text().split('const panelSizes = {', 1)[1]
        sizes = {key: (int(w), int(h)) for key, w, h in
                 re.findall(r'(\w+): \[(\d+), (\d+)\]', data)}
        directory = ROOT/'site/assets/gnome'
        self.assertTrue(sizes)
        self.assertEqual(set(sizes), {f.stem[:-5] for f in directory.glob('*-open.webp')})
        for key, size in sizes.items():
            with Image.open(directory/(key+'.webp')) as still, Image.open(directory/(key+'-open.webp')) as clip:
                self.assertEqual(still.size, size, key)
                self.assertEqual(clip.size, size, key)
                self.assertTrue(clip.is_animated, key)
                self.assertEqual(clip.info['loop'], 1, key)

    def test_font_link_ownership(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            target = root/'extension'
            fonts = target/'assets/fonts'
            fonts.mkdir(parents=True)
            (fonts/'AlbertSans.ttf').touch()
            link = root/'fonts/luma'
            with patch.object(deploy, 'font_link', return_value=link):
                deploy.manage_font(target)
                self.assertFalse(link.is_symlink())
                (fonts/'OFL.txt').touch()
                deploy.manage_font(target)
                deploy.manage_font(target)
                self.assertEqual(link.readlink(), fonts)
                deploy.manage_font(target, remove=True)
                self.assertFalse(link.is_symlink())
                link.symlink_to(root/'other')
                deploy.manage_font(target)
                deploy.manage_font(target, remove=True)
                self.assertEqual(link.readlink(), root/'other')
