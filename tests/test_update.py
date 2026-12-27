"""Updater tests. All downloads are fixtures and the desktop is never touched."""
import json
from pathlib import Path
import stat
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'extension'))
import deploy
import update


class UpdateTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.version = json.loads((ROOT/'extension/metadata.json').read_text())
        self.old = dict(self.version,version=self.version['version']-1)
        self.archive = self.root/'Luma.zip'
        self.revision = 'a'*40

    def package(self, extra=None):
        with zipfile.ZipFile(self.archive,'w') as z:
            for path in [*(ROOT/'extension').rglob('*'),ROOT/'tools/loader.js']:
                if path.is_file() and path.suffix not in ('.compiled','.pyc'):
                    z.write(path,'release/'+str(path.relative_to(ROOT)))
            if extra:
                z.writestr(extra,b'unexpected')

    def test_online_check_and_apply_pin_the_same_revision(self):
        self.package()
        def get(host, path, limit):
            if 'git/ref/' in path:
                return json.dumps(dict(object=dict(sha=self.revision))).encode()
            self.assertIn(self.revision,path)
            if host == 'api.github.com':
                return json.dumps(self.version).encode()
            self.assertEqual(host,'codeload.github.com')
            return self.archive.read_bytes()
        with patch.object(update,'public_get',side_effect=get) as network, \
                patch.object(deploy,'installed_metadata',return_value=self.old), \
                patch.object(update.doctor,'dependencies',return_value=[]), \
                patch.object(deploy,'deploy',return_value=True) as install:
            info = update.run(self.root,check=True)
            self.assertEqual(info['state'],'available')
            self.assertEqual(network.call_count,2)
            install.assert_not_called()
            result = update.run(self.root,expected=info['revision'])
            self.assertEqual(result['state'],'updated')
            install.assert_called_once_with(self.root/'package/extension',
                                             self.root/'package/tools/loader.js',self.version,update=True)

    def test_no_downgrade_or_unreviewed_change(self):
        download = Mock()
        with patch.object(deploy,'installed_metadata',return_value=self.version), \
                patch.object(update,'github',return_value=(self.old,self.revision,download)):
            self.assertEqual(update.run(self.root)['state'],'current')
            with self.assertRaisesRegex(update.UpdateError,'changed'):
                update.run(self.root,expected='b'*40)
            download.assert_not_called()

    def test_dependency_failure_prevents_download(self):
        download = Mock()
        with patch.object(deploy,'installed_metadata',return_value=self.old), \
                patch.object(update,'github',return_value=(self.version,self.revision,download)), \
                patch.object(update.doctor,'dependencies',return_value=[dict(state='error',detail='Missing module')]):
            with self.assertRaisesRegex(update.UpdateError,'Missing module'):
                update.run(self.root)
            download.assert_not_called()

    def test_untrusted_paths_and_links(self):
        link = zipfile.ZipInfo('release/extension/link.py')
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        for i,entry in enumerate(['release/extension/../../outside.py','/absolute.py',link]):
            self.package(entry)
            with self.assertRaisesRegex(update.UpdateError,'unsafe'):
                update.unpack(self.archive,self.root/str(i))
        self.assertFalse((self.root/'outside.py').exists())

    def test_invalid_and_incompatible_packages(self):
        with self.assertRaises(update.UpdateError):
            update.metadata(json.dumps(dict(self.version,uuid='other')))
        with self.assertRaises(update.UpdateError):
            update.metadata(json.dumps(dict(self.version,version=True)))
        with zipfile.ZipFile(self.archive,'w') as z:
            z.writestr('Luma/extension/metadata.json',json.dumps(self.version))
        with self.assertRaisesRegex(update.UpdateError,'incomplete'):
            update.unpack(self.archive,self.root/'partial')

    def test_local_archive_changed_since_confirmation(self):
        self.package()
        with patch.object(deploy,'installed_metadata',return_value=self.old), \
                patch.object(update.doctor,'dependencies',return_value=[]), \
                patch.object(deploy,'deploy') as install:
            check = update.run(self.root,archive=self.archive,check=True)
            with zipfile.ZipFile(self.archive,'a') as z:
                z.writestr('release/README.md','changed')
            with self.assertRaisesRegex(update.UpdateError,'changed'):
                update.run(self.root,archive=self.archive,expected=check['revision'])
            install.assert_not_called()


if __name__ == '__main__':
    unittest.main(verbosity=2)
