"""Transient Windows handoff between two verified versions during an approved restart."""
import json
import mmap
import os
import re
import time
from broker_vault import dpapi
from fyers_alerts import target


def open_channel():
    name=os.environ.pop('SWING_RESUME_MAP','')
    if os.name=='nt' and re.fullmatch(r'Local\\SwingLens-[0-9a-f]{48}',name):
        return mmap.mmap(-1,65536,tagname=name)
    return None


def export_session(channel, mode, token, expiry, webhook, now=None, stream=None):
    if channel is None or channel[0]!=1:
        return
    now=time.time() if now is None else now
    data={'stream':stream,'deadline':now+180,'mode':mode,'expiry':expiry,
          'token':token if expiry>now else None,'webhook':webhook}
    sealed=dpapi(json.dumps(data).encode(), True)
    if len(sealed)>len(channel)-5:
        return
    channel[5:5+len(sealed)]=sealed
    channel[1:5]=len(sealed).to_bytes(4,'little')
    channel[0]=2


def resume_session(channel, now=None):
    if channel is None or channel[0]!=2:
        return None
    n=int.from_bytes(channel[1:5],'little')
    if not 0<n<=len(channel)-5:
        return None
    data=json.loads(dpapi(channel[5:5+n],False))
    now=time.time() if now is None else now
    if not now<data['deadline']<=now+180:
        return None
    if data.get('webhook'):
        target(data['webhook'])
    if now>=data['expiry']:
        data['token']=None
    return data
