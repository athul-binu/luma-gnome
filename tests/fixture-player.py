"""Private metadata fixture. No audio, network calls, or interaction with a live player."""
import os
from pathlib import Path
import dbus
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

assert os.environ['HOME'].startswith('/tmp/luma-session.') and os.environ['WAYLAND_DISPLAY']=='luma-test'
DBusGMainLoop(set_as_default=True)
bus = dbus.SessionBus()
loop = GLib.MainLoop()
ROOT='org.mpris.MediaPlayer2'
PLAYER=ROOT+'.Player'
PROP='org.freedesktop.DBus.Properties'
address=dbus.service.BusName(ROOT+'.spotify.Fixture',bus,do_not_queue=True)


class Player(dbus.service.Object):
    status='Playing'

    @dbus.service.method(PROP,in_signature='s',out_signature='a{sv}')
    def GetAll(self,interface):
        if interface==ROOT:
            return dict(Identity='Luma test',CanRaise=False,HasTrackList=False,CanQuit=False)
        if interface==PLAYER:
            track={'mpris:artUrl':Path(__file__).with_name('cover.png').as_uri(),
                   'xesam:title':'After the Rain','xesam:artist':dbus.Array(['Test player'],signature='s'),
                   'mpris:length':dbus.Int64(247000000)}
            return dict(PlaybackStatus=self.status,CanPlay=True,CanPause=True,CanControl=True,
                        CanGoNext=True,CanGoPrevious=True,CanSeek=False,Position=dbus.Int64(93000000),
                        Metadata=dbus.Dictionary(track,signature='sv'))
        return {}

    @dbus.service.method(PROP,in_signature='ss',out_signature='v')
    def Get(self,interface,key):
        return self.GetAll(interface)[key]

    @dbus.service.signal(PROP,signature='sa{sv}as')
    def PropertiesChanged(self,interface,changed,invalid):
        pass

    @dbus.service.method(PLAYER)
    def PlayPause(self):
        self.status='Paused' if self.status=='Playing' else 'Playing'
        self.PropertiesChanged(PLAYER,{'PlaybackStatus':self.status},[])


obj=Player(bus,'/org/mpris/MediaPlayer2')
GLib.timeout_add_seconds(60,loop.quit)
loop.run()
