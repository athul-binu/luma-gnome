#!/usr/bin/python3
"""Read CPU time and thread context switches for the local Shell and Luma helper."""
import argparse
import json
import os
from pathlib import Path
import time

import psutil

parser = argparse.ArgumentParser()
parser.add_argument('label', choices=('original','visible','hidden'))
parser.add_argument('--seconds', type=int, default=300)
args = parser.parse_args()
if args.seconds < 1:
    parser.error('Choose a positive duration')


def measure():
    samples = {}
    for proc in psutil.process_iter(['name','uids','create_time']):
        try:
            if proc.info['uids'].real != os.getuid():
                continue
            if proc.info['name'] == 'gnome-shell':
                name = 'shell'
            elif proc.info['name'].startswith('python') and any(
                    '/luma@athul.local/' in arg and arg.endswith('/readings.py')
                    for arg in proc.cmdline()[1:]):
                name = 'helper'
            else:
                continue
            cpu = proc.cpu_times()
            counts = {}
            for status in Path('/proc',str(proc.pid),'task').glob('*/status'):
                try:
                    counts[status.parent.name] = sum(int(line.split()[1]) for line in
                        status.read_text().splitlines() if '_ctxt_switches:' in line)
                except OSError:
                    continue
            samples[(name,proc.pid,proc.info['create_time'])] = cpu.user + cpu.system, counts
        except (psutil.Error,OSError):
            continue
    return samples


start = measure()
if not start:
    parser.error('No desktop processes visible')
t = time.monotonic()
time.sleep(args.seconds)
elapsed = time.monotonic()-t
end = measure()
rows = []
for key in start.keys() & end.keys():
    cpu0, n0 = start[key]
    cpu1, n1 = end[key]
    switches = sum(n1[k]-n0[k] for k in n1.keys() & n0.keys())
    rows.append(dict(process=key[0],pid=key[1],percent_of_one_core=round((cpu1-cpu0)*100/elapsed,3),
                     thread_context_switches_per_sec=round(switches/elapsed,2)))
print(json.dumps(dict(label=args.label, seconds=round(elapsed,2), changes=start.keys()!=end.keys(), processes=rows),indent=2))
