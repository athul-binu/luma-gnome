import json
import os
import sys
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
from concurrent.futures import Future
from types import SimpleNamespace
import time
os.environ['GSETTINGS_BACKEND'] = 'memory'
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'extension'))
import readings as r
import earbuds
import visuals
import weather
import base64
import io
from PIL import Image
import session
import claude_usage
import claude_connect
import doctor
from gi.repository import Gio


class ReadingsTests(unittest.TestCase):
    def test_doctor_optional_and_required(self):
        real_import = doctor.importlib.import_module
        def missing(module):
            if module in ('PIL.Image','psutil'):
                raise ImportError()
            return real_import(module)
        with patch.object(doctor.importlib,'import_module',side_effect=missing), \
                patch.object(doctor.subprocess,'check_output',return_value='GNOME Shell 50.1'):
            rows = doctor.dependencies()
        states = {r['package']:r['state'] for r in rows}
        self.assertEqual(states['python3-psutil'],'error')
        self.assertEqual(states['python3-pil'],'warning')
        self.assertNotIn('unexpected',doctor.missing_packages(rows+[{'package':'unexpected'}]))

    def test_preflight_leaves_existing_install_alone(self):
        installer = Path(__file__).resolve().parents[1]/'tools/install.py'
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory)/'gnome-shell/extensions'/doctor.UUID
            target.mkdir(parents=True)
            (target/'.luma-installed').touch()
            (target/'metadata.json').write_text('original')
            env = dict(os.environ,HOME=directory,XDG_DATA_HOME=directory,XDG_STATE_HOME=directory)
            for flags in ([],['--check'],['--install-deps']):
                result = subprocess.run(['/usr/bin/python3','-BS',installer,*flags],env=env,
                                        capture_output=True,text=True,stdin=subprocess.DEVNULL,timeout=12)
                self.assertNotEqual(result.returncode,0)
                self.assertIn('python3-gi',result.stdout)
                self.assertIn('python3-psutil',result.stdout)
                self.assertNotIn('Traceback',result.stderr)
                self.assertEqual((target/'metadata.json').read_text(),'original')
                self.assertFalse((Path(directory)/'.local/bin/luma-desktop').exists())

    def test_doctor_codex_and_layout(self):
        live = dict(hasCodex=False,disabled=['gpu'],
                    displays=[dict(width=1366,hidden=False,visible=['cpu'],overflow=['ram','codex'])])
        with patch.object(doctor.shutil,'which',return_value='/test/bin/codex'):
            self.assertIn('GNOME cannot find',doctor.codex_check(live)['detail'])
        self.assertEqual(doctor.codex_check(dict(hasCodex=True,codex='unavailable'))['state'],'warning')
        self.assertEqual(doctor.codex_check(dict(codex='available'))['state'],'ok')
        switches, display = doctor.layout_rows(live)
        self.assertIn('GPU',switches['detail'])
        self.assertIn('More due to space: Memory, Codex',display['detail'])
        self.assertNotIn('GPU',display['detail'])

    def test_readings_without_psutil(self):
        o = self.service()
        o.enabled = {'cpu','ram','codex'}
        o.usage_cache = (time.monotonic()+60,123,[{'used':17}])
        with patch.object(r,'psutil',None), patch.dict(sys.modules,{'psutil':None}):
            o.run('cpu')
            o.publish.assert_called_with('cpu',None)
            o.schedule.assert_called_with('cpu',30)
            o.run('ram')
            o.publish.assert_called_with('ram',None)
            o.run('codex')
            o.publish.assert_called_with('codex',[{'used':17}],123)

    def test_tvm_forecast(self):
        hours = [f'2026-12-27T{n:02}:00' for n in range(24)] + ['2026-12-28T00:00']
        reply = {'current': {'time':'2026-12-27T23:45','temperature_2m':26},
                 'hourly': {'time':hours,'temperature_2m':[25]*25},
                 'daily': {'time':['2026-12-27','2026-12-28']}}
        with patch.object(weather, 'request', return_value=reply) as request:
            forecast = weather.forecast('TVM')
            self.assertEqual(forecast['city'], 'Thiruvananthapuram')
            self.assertEqual(forecast['hours'][1]['time'], '2026-12-28T00:00')
            request.assert_called_once()
            self.assertEqual(request.call_args.args[0], 'api.open-meteo.com')

    def test_earbud_batteries(self):
        # Fast Pair can deliver a model ID and a split battery message together.
        stream = bytes.fromhex('03 01 00 03 75 41 0d 03 03 00 03 d0 46 7f')
        self.assertEqual(earbuds.battery_message(stream[:-1], True), {})
        self.assertEqual(earbuds.battery_message(stream, True), {'left':80, 'right':70})
        # OnePlus Buds 4 battery reply with the case closed.
        reply = bytes.fromhex('aa 0d 00 00 06 81 05 06 00 00 02 01 5a 02 5a')
        self.assertEqual(earbuds.battery_message(reply, False), {'left':90, 'right':90})
        reply = bytes.fromhex('aa 0f 00 00 06 81 f0 08 00 00 03 01 00 02 ff 03 a8')
        self.assertEqual(earbuds.battery_message(reply, False), {'case':40})

    def test_earbud_reconnect(self):
        publish = Mock()
        watcher = earbuds.Headsets(Mock(), Mock(), publish)
        props = {'Connected':True, 'Alias':'Buds', 'Icon':'audio-headset'}
        watcher.changed(earbuds.DEVICE, props, [], '/buds')
        watcher.connected('/buds', watcher.pending['/buds'], props)
        watcher.disconnect('/buds')
        watcher.changed(earbuds.DEVICE, props, [], '/buds')
        watcher.connected('/buds', watcher.pending['/buds'], props)
        old = Future()
        old.set_result({'left':34})
        watcher.cells(1, old)
        watcher.level('/buds', {'Percentage':81})
        self.assertEqual([call.args[1]['event'] for call in publish.call_args_list],
                         ['connect','disconnect','connect','levels'])
        publish.assert_called_with('headset', {'event':'levels','id':2,'battery':81})

    def test_visuals(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)/'album.png'
            Image.new('RGB',(300,230),(36,110,170)).save(path)
            uri = path.as_uri()
            self.assertEqual(visuals.wallpaper(uri),[[36,110,170]]*3)
            result=visuals.artwork(uri)
            self.assertIs(visuals.artwork(uri),result)
            with Image.open(io.BytesIO(base64.b64decode(result['png']))) as decoded:
                self.assertEqual(decoded.size,(160,160))
                self.assertEqual(decoded.getpixel((0,0))[3],0)
                self.assertEqual(decoded.getpixel((80,80))[3],255)
            visuals.artwork.cache_clear()

    def test_cover_sources(self):
        code='01ac'*10
        with patch.object(visuals.http.client,'HTTPSConnection') as http:
            for uri in ['https://example.org/image/'+code, 'http://i.scdn.co/image/'+code,
                        'file://host/image.png','https://i.scdn.co/image/'+code+'?data=1',
                        'https://i.scdn.co/image/'+code+'/../other']:
                with self.assertRaises(ValueError):
                    visuals.cover_source(uri)
            http.assert_not_called()
            reply=http.return_value.getresponse.return_value
            reply.status=200
            reply.getheader.return_value='image/jpeg'
            reply.read1.side_effect=[b'cover',b'']
            self.assertEqual(visuals.cover_source('https://open.spotify.com/image/'+code).read(),b'cover')
            http.assert_called_once_with('i.scdn.co',timeout=4)
            reply.status=302
            with self.assertRaises(ValueError):
                visuals.cover_source('https://i.scdn.co/image/'+code)

    def test_stale_art(self):
        o=self.service()
        o.images={'art':('new',2)}
        o.rendering={'art'}
        o.request_image=Mock()
        old=Future()
        old.set_result({'png':'stale'})
        o.visual_done('art',1,old)
        o.publish.assert_not_called()
        o.request_image.assert_called_once_with('art')

    def test_cpu(self):
        self.assertEqual(r.interval_percent((1,1),(101,34)),67)
        self.assertIsNone(r.interval_percent((1,1),(1,1)))
        self.assertEqual(r.interval_percent((0,0),(100,110)),0)

    def test_usage(self):
        data={'primary':{'usedPercent':17.1, 'windowDurationMins':300, 'resetsAt':1234},
              'secondary':{'usedPercent':43.8, 'windowDurationMins':10080}}
        rows=r.usage({'rateLimitsByLimitId':{'codex':data,'other':{}},'rateLimits':{}})
        self.assertEqual(rows[0],dict(used=17,minutes=300,reset=1234))
        self.assertEqual(rows[1]['used'],44)
        with self.assertRaises(ValueError):
            r.usage({'rateLimits':{}})

    def test_claude_summary(self):
        now = 1798300000
        limits = claude_usage.summary(dict(
            five_hour=dict(used_percentage=0, resets_at=now+600),
            seven_day=dict(used_percentage=82.8, resets_at=now+700),
            seven_day_opus=dict(used_percentage=100, resets_at=now),
            spend_limit=dict(used_percentage=53, used_usd=40),
            unrelated=dict(used_percentage=30),
            extra_usage=dict(used_percentage=True)), now)
        self.assertEqual(list(limits), ['five_hour','seven_day','spend_limit'])
        self.assertEqual(limits['seven_day']['used_percentage'],83)
        self.assertEqual(limits['five_hour']['used_percentage'],0)
        self.assertNotIn('used_usd',limits['spend_limit'])
        self.assertFalse(claude_usage.summary({'five_hour':dict(used_percentage=110)},now))

    def test_claude_connection(self):
        for original in ({}, {'statusLine':dict(type='command', command='cat', padding=2)}):
            with self.subTest(original=original), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                config = root/'settings.json'
                config.write_text(json.dumps(original))
                env = dict(os.environ, CLAUDE_CONFIG_DIR=directory, XDG_STATE_HOME=directory,
                           XDG_CACHE_HOME=directory)
                def configure(action):
                    return subprocess.check_output([sys.executable,'-B',claude_connect.__file__,action],
                                                   env=env, text=True).strip()
                self.assertEqual(configure('connect'),'connected')
                self.assertEqual(configure('connect'),'connected')
                settings = json.loads(config.read_text())
                command = settings['statusLine']['command']
                raw = json.dumps({'session_id':'private','rate_limits':{
                    'five_hour':{'used_percentage':32,'resets_at':int(time.time())+120},
                    'seven_day':{'used_percentage':48,'resets_at':int(time.time())+400}}}).encode()
                result = subprocess.check_output(['/bin/sh','-c',command],env=env,input=raw)
                self.assertEqual(result,raw if original else b'')
                cache = root/'luma/claude-usage.json'
                self.assertNotIn('private',cache.read_text())
                self.assertEqual(cache.stat().st_mode & 0o777,0o600)
                with patch.object(claude_usage,'CACHE',cache):
                    stamp, rows = claude_usage.claude()
                    self.assertEqual([v['used'] for v in rows],[32,48])
                    self.assertEqual(stamp,int(cache.stat().st_mtime))
                    os.utime(cache,(1,1))
                    self.assertIsNone(claude_usage.claude())
                settings['unrelated'] = 7
                config.write_text(json.dumps(settings))
                self.assertEqual(configure('disconnect'),'disconnected')
                self.assertEqual(json.loads(config.read_text()),dict(original,unrelated=7))
                subprocess.check_output(['/bin/sh','-c',command],env=env,input=raw)
                self.assertFalse(cache.exists())

    def test_claude_external_edit(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)/'settings.json'
            with patch.object(claude_connect,'CONFIG',path), patch.object(
                    claude_connect,'BACKUP',path.with_suffix('.backup')):
                claude_connect.configure('connect')
                edited = '{"statusLine":{"type":"command","command":"custom"}}'
                path.write_text(edited)
                with self.assertRaises(ValueError):
                    claude_connect.configure('disconnect')
                self.assertEqual(path.read_text(),edited)

    def test_ddc(self):
        detection='Display 1\n   I2C bus: /dev/i2c-7\n   DRM connector: card0-DP-1\n\nInvalid display\n   I2C bus: /dev/i2c-5\n   DRM connector: card0-HDMI-A-1'
        with patch.object(r,'command',side_effect=[detection,'VCP 10 C 60 120']):
            self.assertEqual(r.displays(),[['DP-1',50,120]])
        with patch.object(r,'command',side_effect=[detection,'']) as command:
            r.set_brightness('DP-1',230,120)
            command.assert_called_with('ddcutil','setvcp','10','120','--bus','7')

    def service(self):
        service=r.Readings.__new__(r.Readings)
        service.owner='test'
        service.busy=set()
        service.enabled=set()
        service.generations=dict.fromkeys(r.PERIOD,0)
        service.cpu_base={}
        service.usage_cache=None
        service.timers={}
        service.schedule=Mock()
        service.publish=Mock()
        return service

    def test_pause(self):
        o=self.service()
        with patch.object(r.psutil,'cpu_times'), \
                patch.object(r,'cpu_totals',side_effect=[(1,1),(101,70),(500,80),(600,90)]):
            o.Watch(['cpu','cpu','extra'],sender='test')
            o.run('cpu')
            o.publish.assert_called_once_with('cpu',31)
            o.Watch([],sender='test')
            self.assertEqual(o.cpu_base,{})
            o.Watch(['cpu'],sender='test')
            self.assertEqual(o.publish.call_count,1)
            o.run('cpu')
            o.publish.assert_called_with('cpu',90)
            with self.assertRaises(r.dbus.exceptions.DBusException):
                o.Watch([],sender='other')

    def test_core_samples(self):
        o=self.service()
        first=[(10,8),(10,6)]
        second=[(110,33),(110,66)]
        with patch.object(r.psutil,'cpu_times',side_effect=[first,second,[(110,10)]]), \
                patch.object(r,'cpu_totals',side_effect=lambda value: value):
            o.Watch(['cores'],sender='test')
            o.publish.assert_not_called()
            o.run('cores')
            o.publish.assert_called_once_with('cores',[75,40])
            o.run('cores')
            o.publish.assert_called_with('cores',None)
            o.Watch([],sender='test')
            self.assertEqual(o.cpu_base,{})

    def test_capacity_readings(self):
        o=self.service()
        o.enabled={'ram','gpu'}
        with patch.object(r.psutil,'virtual_memory',return_value=SimpleNamespace(
                percent=25.0,total=16*2**30,available=12*2**30)):
            task=Future()
            task.set_result(r.memory())
            o.done('ram',0,task)
        o.publish.assert_called_once_with('ram',25,metrics={'total':16*2**30,'available':12*2**30})
        task=Future()
        task.set_result((None,{'device':'NVIDIA fixture','used':2**30,'total':4*2**30}))
        o.done('gpu',0,task)
        o.publish.assert_called_with('gpu',None,metrics={'device':'NVIDIA fixture','used':2**30,'total':4*2**30})

    def test_memory_wire_compatibility(self):
        o=self.service()
        o.owner='org.luma.Test'
        o.latest={}
        o.bus=Mock()
        r.Readings.publish(o,'ram',25,metrics={'total':16*2**30,'available':12*2**30})
        signal=o.bus.send_message.call_args.args[0]
        data=json.loads(signal.get_args_list()[0])
        self.assertEqual(data['value'],25)
        self.assertEqual(data['detail'],'4.0 GiB of 16.0 GiB in use')
        self.assertEqual(data['metrics']['available'],12*2**30)

    def test_nvidia_metrics(self):
        lib=Mock()
        lib.nvmlInit_v2.return_value=0
        lib.nvmlDeviceGetHandleByIndex_v2.return_value=0

        def utilization(_handle, result):
            result._obj[0]=37
            return 0

        def name(_handle, result, _size):
            result.value=b'NVIDIA fixture'
            return 0

        def capacity(_handle, result):
            result._obj.used=2*2**30
            result._obj.total=8*2**30
            return 0

        lib.nvmlDeviceGetUtilizationRates.side_effect=utilization
        lib.nvmlDeviceGetName.side_effect=name
        lib.nvmlDeviceGetMemoryInfo.side_effect=capacity
        gpu=r.Nvidia()
        with patch.object(r.ctypes,'CDLL',return_value=lib):
            self.assertEqual(gpu.read(),(37,dict(device='NVIDIA fixture',used=2*2**30,total=8*2**30)))
            lib.nvmlDeviceGetUtilizationRates.side_effect=None
            lib.nvmlDeviceGetUtilizationRates.return_value=3
            self.assertEqual(gpu.read(),(None,dict(device='NVIDIA fixture',used=2*2**30,total=8*2**30)))
        gpu.close()
        lib.nvmlDeviceGetName.assert_called_once()
        lib.nvmlShutdown.assert_called_once()

    def test_codex_cache(self):
        o=self.service()
        task=Future()
        task.set_result([{'used':22}])
        o.done('codex',0,task)
        o.publish.assert_not_called()
        o.Watch(['codex'],sender='test')
        self.assertEqual(o.publish.call_args.args[:2],('codex',[{'used':22}]))
        self.assertAlmostEqual(o.publish.call_args.args[2],time.time(),delta=2)
        o.Watch([],sender='test')
        o.Watch(['codex'],sender='test')
        self.assertEqual(o.publish.call_count,2)

    def test_handover(self):
        shell=Gio.Settings.new('org.gnome.shell')
        diodon=Gio.Settings.new(session.DIODON)
        shell.set_strv(session.ENABLED,['user-app','clipboard-indicator@tudmotu.com',session.UUID])
        shell.set_strv(session.DISABLED,['user-disabled','ubuntu-dock@ubuntu.com'])
        diodon.set_boolean('use-primary',False)
        diodon.set_boolean('use-clipboard',True)
        original={k:diodon.get_user_value(k) for k in session.PAUSE}
        with tempfile.TemporaryDirectory() as temp:
            folder=Path(temp)
            with patch.multiple(session,DIR=folder,SNAPSHOT=folder/'state.json'):
                session.adopt(shell,diodon)
                session.adopt(shell,diodon)
                self.assertIn('clipboard-indicator@tudmotu.com',shell.get_strv(session.DISABLED))
                self.assertTrue(all(not diodon.get_boolean(k) for k in session.PAUSE))
                session.adopt(shell,diodon,False)
                self.assertNotIn(session.CLIPBOARD,shell.get_strv(session.DISABLED))
                self.assertEqual(original,{k:diodon.get_user_value(k) for k in session.PAUSE})
                session.adopt(shell,diodon,True)
                shell.set_strv(session.DISABLED,shell.get_strv(session.DISABLED)+['new-user-change'])
                session.release(shell,diodon)
                session.release(shell,diodon)
                self.assertEqual(shell.get_strv(session.DISABLED),['user-disabled','ubuntu-dock@ubuntu.com','new-user-change'])
                self.assertEqual(original,{k:diodon.get_user_value(k) for k in session.PAUSE})


if __name__=='__main__':
    unittest.main(verbosity=2)
