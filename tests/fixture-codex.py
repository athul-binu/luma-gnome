#!/usr/bin/python3
"""Delayed synthetic data. Used only by the disposable GNOME stress test."""
import json
import os
import sys
import time
from pathlib import Path
assert os.environ['HOME'].startswith('/tmp/luma-session.')
assert sys.argv[1:] == ['app-server','--listen','stdio://']
for line in sys.stdin:
    request=json.loads(line)
    if request['method']=='initialized':
        continue
    if request['method']=='initialize':
        result={}
    else:
        assert request['method']=='account/rateLimits/read'
        with (Path.home()/'calls').open('a') as calls:
            calls.write('read\n')
        time.sleep(3)
        result={'rateLimits':{'primary':{'windowDurationMins':300,'usedPercent':28,'resetsAt':int(time.time())+6000},
                              'secondary':{'windowDurationMins':10080,'usedPercent':17,'resetsAt':int(time.time())+259200}}}
    print(json.dumps({'result':result,'id':request['id']}),flush=True)
