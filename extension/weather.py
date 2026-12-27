"""Open-Meteo requests run on Luma's existing worker pool."""
import http.client
import json
import math
from functools import lru_cache
from urllib.parse import urlencode


def request(host, path, **params):
    conn = http.client.HTTPSConnection(host, timeout=8)
    try:
        conn.request('GET', path + '?' + urlencode(params, safe=','),
                     headers={'Accept': 'application/json', 'User-Agent': 'LumaDesktop/26'})
        reply = conn.getresponse()
        if reply.status != 200:
            raise ValueError('Weather service unavailable')
        return json.loads(reply.read(128 * 1024))
    finally:
        conn.close()


@lru_cache(maxsize=8)
def location(city):
    if city.casefold() in ('tvm', 'thiruvananthapuram', 'trivandrum'):
        return 'Thiruvananthapuram', 8.5241, 76.9366
    places = request('geocoding-api.open-meteo.com', '/v1/search', name=city, count=1,
                     language='en', format='json').get('results')
    if not places:
        raise ValueError('No matching city')
    place = places[0]
    return place['name'], place['latitude'], place['longitude']


def forecast(city):
    name, lat, lon = location(city)
    data = request('api.open-meteo.com', '/v1/forecast', latitude=lat, longitude=lon,
                   current='temperature_2m,apparent_temperature,weather_code,is_day',
                   hourly='temperature_2m,weather_code,precipitation_probability,is_day',
                   daily='temperature_2m_max,temperature_2m_min,weather_code',
                   timezone='auto', forecast_days=7)
    current = data['current']
    if not math.isfinite(current['temperature_2m']):
        raise ValueError('Missing current temperature')

    def rows(section, start, count):
        series = data[section]
        return [{key: values[i] for key, values in series.items()}
                for i in range(start, min(start + count, len(series['time'])))]

    first = data['hourly']['time'].index(current['time'][:13] + ':00')
    return dict(city=name, current=current, hours=rows('hourly', first, 8),
                days=rows('daily', 0, 7))
