"""Only used by updates.sh. Replace the network with two tiny local releases."""
import json
from pathlib import Path
import sys
import zipfile

import backend
import deploy

fixture = Path(__file__).resolve().parent
assert fixture.parent.parent == Path('/tmp') and fixture.parent.name.startswith('luma-updates.')
assert Path.home() == fixture.parent/'home'
target = deploy.target_dir()
target.mkdir(exist_ok=True,parents=True)
base = json.loads((fixture/'metadata.json').read_text())
if not (target/'metadata.json').exists():
    (target/'.luma-installed').touch()
    (target/'metadata.json').write_text(json.dumps(dict(base,version=base['version']-2)))


def github(directory, development):
    revision = ('b' if development else 'a')*40
    meta = dict(base,version=base['version']-int(not development))

    def download(dest):
        assert '--expect' in sys.argv and sys.argv[sys.argv.index('--expect')+1] == revision
        with zipfile.ZipFile(dest,'w') as archive:
            for folder in ('extension','tools'):
                for f in Path(folder).rglob('*'):
                    if f.is_file() and f.suffix in ('.js','.py','.xml','.css','.png','.json') and f.name != 'metadata.json':
                        archive.write(f)
            archive.writestr('extension/metadata.json',json.dumps(meta))
    return meta,revision,download


backend.github = github
sys.exit(backend.main())
