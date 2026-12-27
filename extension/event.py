"""Save an explicitly confirmed appointment to the local GNOME calendar."""
import json
import sys

import gi

gi.require_version('ECal', '2.0')
gi.require_version('EDataServer', '1.2')
gi.require_version('ICalGLib', '3.0')
from gi.repository import ECal, EDataServer, ICalGLib


def save(title, start):
    registry = EDataServer.SourceRegistry.new_sync(None)
    source = registry.ref_builtin_calendar()
    client = ECal.Client.connect_sync(source, ECal.ClientSourceType.EVENTS, 5, None)
    event = ICalGLib.Component.new_vevent()
    utc = ICalGLib.Timezone.get_utc_timezone()
    event.set_summary(title)
    event.set_dtstart(ICalGLib.Time.new_from_timet_with_zone(start, False, utc))
    event.set_dtend(ICalGLib.Time.new_from_timet_with_zone(start + 3600, False, utc))
    saved, uid = client.create_object_sync(event, ECal.OperationFlags.DISABLE_ITIP_MESSAGE, None)
    if not saved or not uid:
        raise RuntimeError('Calendar rejected the event')


if __name__ == '__main__':
    request = json.load(sys.stdin)
    save(request['title'], request['start'])
