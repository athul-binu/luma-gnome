import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'extension'))
import providers
import session


class Providers(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.card = self.root/'0000:00:02.0'
        (self.card/'drm/renderD128').mkdir(parents=True)
        self.proc = self.root/'proc'
        self.process = self.proc/'123'
        (self.process/'fd').mkdir(parents=True)
        (self.process/'fdinfo').mkdir()

    def client(self, fd, key, data, driver='i915'):
        path = self.process/'fd'/str(fd)
        if not path.is_symlink():
            path.symlink_to('/dev/dri/renderD128')
        (self.process/'fdinfo'/str(fd)).write_text(
            f'drm-driver: {driver}\ndrm-client-id: {key}\ndrm-pdev: {self.card.name}\n'+data)

    def test_intel_interval_duplicate_handles_and_engine_capacity(self):
        gpu = providers.Intel(self.card,self.proc)
        with patch.object(providers.time,'monotonic_ns',side_effect=[0,1000,2000,3000]):
            for n,expected in [(100,None),(900,40),(800,0),(1100,10)]:
                for fd in (1,2):
                    self.client(fd,10,f'drm-engine-render: {n} ns\ndrm-engine-capacity-render: 2')
                self.assertEqual(gpu.read()[0],expected)

    def test_xe_cycles_and_descriptor_reuse(self):
        gpu = providers.Intel(self.card,self.proc)
        self.client(1,5,'drm-cycles-rcs: 5\ndrm-total-cycles-rcs: 50','xe')
        self.assertIsNone(gpu.read()[0])
        self.client(1,5,'drm-cycles-rcs: 35\ndrm-total-cycles-rcs: 150','xe')
        self.assertEqual(gpu.read()[0],30)
        (self.process/'fd/1').unlink()
        with self.assertRaises(OSError):
            gpu.read()

    def test_amd_and_missing_vram(self):
        gpu = providers.Amd(self.card)
        busy = self.card/'gpu_busy_percent'
        busy.write_text('42')
        self.assertEqual(gpu.read(),(42,{'device':'AMD graphics'}))
        (self.card/'mem_info_vram_total').write_text('400')
        (self.card/'mem_info_vram_used').write_text('100')
        self.assertEqual(gpu.read()[1]['used'],100)
        busy.write_text('120')
        with self.assertRaises(ValueError):
            gpu.read()

    def test_hybrid_fallback_then_reset(self):
        nv = Mock()
        nv.read.side_effect = OSError()
        gpu = providers.Graphics(nv)
        (self.card/'gpu_busy_percent').write_text('17')
        with patch.object(providers,'devices',return_value=[('0x10de',None),('0x1002',self.card)]):
            self.assertEqual(gpu.read()[0],17)
            gpu.close()
            self.assertIsNone(gpu.active)

    def test_codex_paths(self):
        def command(directory):
            path = self.root/directory/'codex'
            path.parent.mkdir(parents=True)
            path.touch(mode=0o700)
            return str(path)
        with patch.dict(os.environ,{'HOME':str(self.root),'PATH':''}):
            # Keep the fixture independent of system-wide CLI installations.
            which = providers.shutil.which
            def local(name,path):
                return which(name,path=os.pathsep.join(p for p in path.split(os.pathsep) if p.startswith(str(self.root))))
            with patch.object(providers.shutil,'which',side_effect=local):
                command('.nvm/versions/node/v9.0.0/bin')
                latest = command('.nvm/versions/node/v22.0.0/bin')
                self.assertEqual(providers.find_codex(),latest)
                install = command('.local/bin')
                self.assertEqual(providers.find_codex(),install)
                os.environ['PATH'] = str(self.root/'custom')
                custom = command('custom')
                self.assertEqual(providers.find_codex(),custom)

    def test_hand_back_only_docks_luma_disabled(self):
        dock = 'dash-to-dock@micxgx.gmail.com'
        panel = 'dash-to-panel@jderose9.github.com'
        state = {session.ENABLED:[dock,panel],session.DISABLED:[panel,'user-choice']}
        shell = Mock()
        shell.get_strv.side_effect = state.get
        shell.set_strv.side_effect = lambda k,v: state.update({k:v}) or True
        with patch.object(session,'SNAPSHOT',self.root/'handover.json'),patch.object(session,'DIR',self.root):
            session.adopt(shell,None)
            session.adopt(shell,None)
            self.assertEqual(state[session.DISABLED].count(dock),1)
            session.release(shell,None)
            self.assertEqual(state[session.DISABLED],[panel,'user-choice'])
