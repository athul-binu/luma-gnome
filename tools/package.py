"""Create a source bundle without local settings, caches or session logs."""
from pathlib import Path
import zipfile

root = Path(__file__).resolve().parents[1]
out = root.parent/'Luma-Ubuntu.zip'
with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED) as archive:
    for section in ('extension','tests','tools','previews'):
        for source in sorted((root/section).rglob('*')):
            if source.is_file() and source.suffix in ('.js','.mjs','.py','.xml','.css','.json','.sh','.png','.gif'):
                archive.write(source,Path('Luma')/source.relative_to(root))
    for file in ('README.md','VERIFICATION.md','VISUAL-REVIEW.md','package.json'):
        archive.write(root/file,Path('Luma')/file)
with zipfile.ZipFile(out) as check:
    assert check.testzip() is None
    print(out,len(check.namelist()),'files')
