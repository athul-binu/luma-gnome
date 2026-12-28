"""Create a source bundle without local settings, caches or session logs."""
import argparse
import hashlib
import json
from pathlib import Path
import zipfile

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--release', action='store_true', help='Build the setup ZIP and Debian package with checksums')
parser.add_argument('--zip-only', action='store_true', help='Skip the Debian package for a ZIP-only release')
parser.add_argument('--output', type=Path, help='Write the ZIP here')
args = parser.parse_args()
if args.zip_only and not args.release:
    parser.error('--zip-only requires --release')
metadata = json.loads((root/'extension/metadata.json').read_text())
version = metadata['version']
name = f'Luma-Ubuntu-v{version}.zip' if args.release else 'Luma-Ubuntu.zip'
out = args.output or root.parent/name
if out.suffix != '.zip':
    parser.error('--output must name a .zip file')
out.parent.mkdir(exist_ok=True, parents=True)
files = ['Luma Setup.sh','SETUP.md']
if args.release:
    sections = ('extension',)
    files += ['tools/'+name for name in ('install.py','loader.js','onboarding.py','setup.py','uninstall.py')]
    files.append('previews/luma-graphite.png')
else:
    sections = ('extension','tests','tools','previews')
    files += ['README.md','VISUAL-REVIEW.md','CHANGELOG.md',
              'CONTRIBUTING.md','SECURITY.md','package.json']
    files += [str(path.relative_to(root)) for path in (root/'.github').rglob('*.yml')]
    files += [str(path.relative_to(root)) for path in (root/'packaging').iterdir() if path.is_file()]
files += [name for name in ('LICENSE','NOTICE','THIRD_PARTY.md','VERIFICATION.md',
                           'docs/asset-audit.sha256','docs/release-v0.46.0-smoke.md') if (root/name).is_file()]
files.extend(['extension/assets/fonts/AlbertSans.ttf', 'extension/assets/fonts/OFL.txt'])
for section in sections:
    for source in (root/section).rglob('*'):
        if source.is_file() and source.suffix in ('.js','.mjs','.py','.xml','.css','.json','.sh','.png','.gif'):
            files.append(str(source.relative_to(root)))
with zipfile.ZipFile(out, 'w') as archive:
    for file in sorted(files):
        source = root/file
        if source.is_symlink() or not source.resolve().is_relative_to(root):
            raise RuntimeError('Cannot bundle linked file ' + file)
        # Use fixed timestamps and modes so checkout time and umask do not affect the digest.
        info = zipfile.ZipInfo('Luma/' + file)
        info.create_system = 3
        info.external_attr = (0o100755 if file.endswith('.sh') else 0o100644) << 16
        archive.writestr(info, source.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
with zipfile.ZipFile(out) as check:
    if check.testzip() is not None:
        raise RuntimeError('Failed package integrity check')
    print(out,len(check.namelist()),'files')
if args.release:
    artifacts = [out]
    if not args.zip_only:
        from deb import build
        artifacts.append(build(root, out, metadata))
    for package in artifacts:
        digest = hashlib.sha256(package.read_bytes()).hexdigest()
        package.with_name(package.name+'.sha256').write_text(f'{digest}  {package.name}\n')
