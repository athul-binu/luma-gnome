"""Build the Ubuntu setup application from exactly the files in the release ZIP."""
from email.utils import formatdate
import gzip
import os
from pathlib import Path
import subprocess
import tempfile
import zipfile


def build(root, archive, metadata):
    templates = root / 'packaging'
    app_id = 'io.github.athul_binu.LumaSetup'
    dest = archive.with_suffix('.deb')
    with tempfile.TemporaryDirectory(prefix='luma-deb-') as temp:
        stage = Path(temp) / 'package'
        share = stage / 'usr/share'
        app = share / 'luma-setup'

        def install(path, content, mode=0o644):
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(content)
            path.chmod(mode)

        # The extension is a template. Only Setup installs it in a user's
        # GNOME profile. dpkg never touches a home directory or the live loader.
        with zipfile.ZipFile(archive) as bundle:
            for name in bundle.namelist():
                relative = Path(name).relative_to('Luma')
                if '..' in relative.parts:
                    raise ValueError('Invalid package member')
                if relative == Path('Luma Setup.sh'):
                    continue
                install(app / relative, bundle.read(name))

        install(stage / 'usr/bin/luma-setup', (templates/'luma-setup').read_bytes(), 0o755)
        desktop = app_id + '.desktop'
        install(share/'applications'/desktop, (templates/desktop).read_bytes())
        (share/'pixmaps').mkdir()
        (share/'pixmaps'/(app_id+'.png')).symlink_to('../luma-setup/previews/luma-graphite.png')
        epoch = int(os.environ.get('SOURCE_DATE_EPOCH') or (root/'extension/metadata.json').stat().st_mtime)
        doc = share / 'doc/luma-setup'
        install(doc/'copyright', (templates/'copyright').read_bytes())
        changelog = (templates/'changelog.in').read_text().format(
            version=metadata['version'], date=formatdate(epoch))
        install(doc/'changelog.Debian.gz', gzip.compress(changelog.encode(), mtime=0))
        install(share/'man/man1/luma-setup.1.gz',
                gzip.compress((templates/'luma-setup.1').read_bytes(), mtime=0))
        size = sum((p.stat().st_size+1023)//1024 if p.is_file() and not p.is_symlink() else 1
                   for p in stage.rglob('*'))
        control = (templates/'control.in').read_text().format(
            version=metadata['version'], installed_size=size,
            shells=' and '.join(metadata['shell-version']))
        install(stage/'DEBIAN/control', control.encode())
        # dpkg-deb clamps timestamps to SOURCE_DATE_EPOCH. Use fixed modes
        # and timestamps even for directories and the icon symlink.
        for path in [stage, *stage.rglob('*')]:
            if path.is_dir():
                path.chmod(0o755)
            os.utime(path, (epoch,epoch), follow_symlinks=False)
        subprocess.run(['dpkg-deb','--root-owner-group','--threads-max=1','-Zxz','-z6',
                        '--build',stage,dest], check=True,
                       env=dict(os.environ, SOURCE_DATE_EPOCH=str(epoch)))
    return dest
