"""Bounded wallpaper sampling and player art. Always run on a helper thread."""
import base64
from functools import lru_cache
import http.client
import io
from pathlib import Path
import re
import time
from urllib.parse import urlsplit, unquote

MAX_ART = 4 * 1024 * 1024
SPOTIFY = re.compile(r'https://(?:i\.scdn\.co|open\.spotify\.com|image-cdn-(?:ak|fa)\.spotifycdn\.com)/image/([a-fA-F0-9]{32,80})')
FORMATS = ('JPEG','PNG','WEBP')


def local_file(uri, limit):
    uri = urlsplit(uri)
    if uri.scheme != 'file' or uri.netloc or uri.query or uri.fragment:
        raise ValueError('Local image required')
    path = Path(unquote(uri.path))
    if not path.is_absolute() or not path.is_file() or path.stat().st_size > limit:
        raise ValueError('Unsupported image')
    return path


def cover_source(uri):
    # Only canonical Spotify artwork image IDs go to the CDN. No arbitrary hosts,
    # redirects, cookies, query parameters, player titles or other metadata.
    match = SPOTIFY.fullmatch(uri)
    if not match:
        return local_file(uri, MAX_ART)
    client = http.client.HTTPSConnection('i.scdn.co',timeout=4)
    try:
        client.request('GET','/image/'+match[1],headers={'Accept':'image/jpeg,image/png,image/webp'})
        reply = client.getresponse()
        if reply.status != 200 or reply.getheader('Content-Type','').split(';')[0] not in (
                'image/jpeg','image/png','image/webp'):
            raise ValueError('Missing artwork')
        buf = io.BytesIO()
        end = time.monotonic()+6
        while buf.tell()<=MAX_ART and time.monotonic()<end:
            chunk = reply.read1(32768)
            if not chunk:
                buf.seek(0)
                return buf
            buf.write(chunk)
        raise ValueError('Image limit reached')
    finally:
        client.close()


def wallpaper(uri):
    from PIL import Image,ImageFilter
    with Image.open(local_file(uri,64*1024*1024),formats=FORMATS) as photo:
        if photo.width*photo.height>40000000:
            raise ValueError('Wallpaper too large')
        photo.draft('RGB',(128,72))
        photo.thumbnail((120,80))
        reduced = photo.convert('RGB').resize((48,27)).filter(ImageFilter.GaussianBlur(4))
        # Retain only three average tints, one for each section of the bar.
        return [list(reduced.getpixel((x,4))) for x in (7,24,40)]


@lru_cache(maxsize=3)
def artwork(uri):
    from PIL import Image,ImageDraw,ImageOps
    with Image.open(cover_source(uri),formats=FORMATS) as photo:
        if photo.width*photo.height>12000000:
            raise ValueError('Cover too large')
        photo.draft('RGB',(200,200))
        cover = ImageOps.fit(photo.convert('RGB'),(160,160),method=Image.Resampling.LANCZOS)
    accent = cover.resize((1,1),Image.Resampling.BOX).getpixel((0,0))
    halves = cover.resize((2,1),Image.Resampling.BOX)
    accents = [halves.getpixel((x,0)) for x in (0,1)]
    mask = Image.new('L',(640,640))
    ImageDraw.Draw(mask).rounded_rectangle((0,0,639,639),radius=108,fill=255)
    cover.putalpha(mask.resize((160,160),Image.Resampling.LANCZOS))
    data = io.BytesIO()
    cover.save(data,format='PNG',compress_level=2)
    return dict(png=base64.b64encode(data.getvalue()).decode('ascii'),accent=accent,accents=accents)
