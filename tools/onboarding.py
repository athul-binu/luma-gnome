"""First-run choices sent to the installer before Shell activation."""
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from gi.repository import GLib

DEFAULTS = {
    'bottom-bar': False, 'pill-height': 35, 'weather-city': '', 'cities': [],
    'show-cpu': True, 'show-ram': True, 'show-gpu': False, 'show-music': True,
    'show-codex': False, 'show-claude': False, 'notification-previews': False,
    'clipboard-enabled': False,
}


def validate(values):
    if not isinstance(values, dict) or values.keys() != DEFAULTS.keys():
        raise ValueError('Incomplete setup choices.')
    for key, default in DEFAULTS.items():
        if type(values[key]) is not type(default):
            raise ValueError('Invalid value for ' + key)
    if not 32 <= values['pill-height'] <= 48:
        raise ValueError('Choose a height from 32 to 48 pixels.')
    zones = values['cities']
    if len(zones) > 6 or any(not isinstance(z, str) or not z for z in zones):
        raise ValueError('Enter up to six time zones, such as Europe/London.')
    for zone in zones:
        try:
            ZoneInfo(zone)
        except (ValueError, ZoneInfoNotFoundError):
            raise ValueError(f'Unknown time zone “{zone}”. Try Europe/London.') from None
    city = values['weather-city'].strip()
    if len(city) > 100:
        raise ValueError('Enter a shorter city name.')
    choices = {key: GLib.Variant('b', value) for key, value in values.items() if type(value) is bool}
    choices.update({'weather-city': GLib.Variant('s', city), 'show-weather': GLib.Variant('b', bool(city)),
                    'cities': GLib.Variant('as', list(dict.fromkeys(zones))),
                    'pill-height': GLib.Variant('i', values['pill-height'])})
    return choices
