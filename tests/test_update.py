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
            if path.endswith('/releases/latest'):
                return json.dumps(dict(tag_name='v1.0.0',draft=False,prerelease=False)).encode()
            if path.endswith('/git/ref/tags/v1.0.0'):
                return json.dumps(dict(object=dict(type='commit',sha=self.revision))).encode()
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
            self.assertEqual(network.call_count,3)
            install.assert_not_called()
            result = update.run(self.root,expected=info['revision'])
            self.assertEqual(result['state'],'updated')
            install.assert_called_once_with(self.root/'package/extension',
                                             self.root/'package/tools/loader.js',self.version,update=True)

    def test_annotated_release_tags_and_unpublished_builds(self):
        tag = 'd'*40
        fetch = Mock(side_effect=[json.dumps(dict(object=dict(type='tag',sha=tag))),
                                  json.dumps(dict(object=dict(type='commit',sha=self.revision)))])
        release = dict(tag_name='v1.0.0',draft=False,prerelease=False)
        self.assertEqual(update.release_commit(fetch,release),self.revision)
        fetch.assert_called_with(update.API+'/git/tags/'+tag)
        for change in [dict(prerelease=True),dict(draft=True),dict(tag_name='../heads/main')]:
            with self.assertRaises(update.UpdateError):
                update.release_commit(fetch,{**release,**change})
        self.assertEqual(fetch.call_count,2)

    def test_no_release_never_falls_back_to_main(self):
        with patch.object(update,'public_get',side_effect=PermissionError) as network, \
                patch.object(update.shutil,'which',return_value=None), \
                patch.object(update,'git_snapshot') as clone:
            with self.assertRaisesRegex(update.UpdateError,'No stable release'):
                update.github(self.root)
            self.assertTrue(network.call_args.args[1].endswith('/releases/latest'))
            clone.assert_not_called()

    def test_development_requires_explicit_selection(self):
        with patch.object(update,'public_get',side_effect=[
                json.dumps(dict(object=dict(sha=self.revision))),json.dumps(self.version)]) as network:
            candidate,revision,_ = update.github(self.root,development=True)
            self.assertTrue(network.call_args_list[0].args[1].endswith('/git/ref/heads/main'))
            self.assertEqual((candidate,revision),(self.version,self.revision))

    def test_private_beta_uses_github_cli_outside_desktop_path(self):
        self.package()
        def cli(args,cwd,output=None):
            self.assertEqual(args[:2],['/snap/bin/gh','api'])
            self.assertEqual(cwd,self.root)
            if args[-1].endswith('/git/ref/heads/main'):
                return json.dumps(dict(object=dict(sha=self.revision)))
            self.assertIn(self.revision,args[-1])
            if '/contents/' in args[-1]:
                return json.dumps(self.version)
            self.assertTrue(args[-1].endswith('/zipball/'+self.revision))
            output.write(self.archive.read_bytes())
        with patch.object(update,'public_get',side_effect=PermissionError), \
                patch.object(update.shutil,'which',side_effect=[None,'/snap/bin/gh']), \
                patch.object(update,'command',side_effect=cli):
            candidate,revision,download = update.github(self.root,development=True)
            self.assertEqual((candidate,revision),(self.version,self.revision))
            downloaded = self.root/'beta.zip'
            download(downloaded)
            self.assertEqual(downloaded.read_bytes(),self.archive.read_bytes())

    def test_cli_respects_saved_channel_and_one_time_overrides(self):
        with patch('session.luma_settings') as saved, patch.object(update,'run',return_value={
                'state':'current','message':'OK'}) as run, patch('builtins.print'):
            saved.return_value.get_string.return_value='beta'
            for args,beta in [([],True),(['--channel','stable'],False),(['--channel','beta'],True),
                              (['--development'],True),(['--file','offline.zip'],False)]:
                with patch.object(sys,'argv',['update.py','--check',*args]):
                    self.assertEqual(update.main(),0)
                self.assertEqual(run.call_args.kwargs['development'],beta)
            saved.assert_called_once()
            saved.return_value.get_string.assert_called_once_with('update-channel')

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

    def test_font_and_license_travel_together(self):
        for name in ('AlbertSans.ttf', 'OFL.txt'):
            with zipfile.ZipFile(self.archive,'w') as z:
                z.writestr('Luma/extension/metadata.json',json.dumps(self.version))
                z.writestr('Luma/extension/assets/fonts/'+name,b'partial')
            with self.assertRaisesRegex(update.UpdateError,'Albert Sans'):
                update.unpack(self.archive,self.root/('partial-'+name))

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
