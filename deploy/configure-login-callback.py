#!/usr/bin/env python3
"""One-time Rauthy callback registration. Runs on VPS1; credentials never leave it."""
import datetime
import json
import os
from pathlib import Path
import subprocess

CALLBACK = 'https://notes.vps1.digitalpartners.es/auth/callback'
names = subprocess.check_output(['docker', 'ps', '--format', '{{.Names}}']).decode().splitlines()
candidates = []
for name in names:
    if 'panel' not in name.lower():
        continue
    info = json.loads(subprocess.check_output(['docker', 'inspect', name]))[0]
    env = dict(item.split('=', 1) for item in info['Config'].get('Env', []) if '=' in item)
    if 'BOOTSTRAP_API_KEY_SECRET' in env and 'RAUTHY_PUBLIC_URL' in env:
        candidates.append(env)
if len(candidates) != 1:
    raise SystemExit('Cannot identify the LoboBase panel configuration')
env = candidates[0]
config = {'url': env['RAUTHY_PUBLIC_URL'].rstrip('/')+'/clients/app-cloudnotes', 'key': env['BOOTSTRAP_API_KEY_SECRET']}
read = """const c=JSON.parse(require('node:fs').readFileSync(0,'utf8'));fetch(c.url,{headers:{Authorization:'API-Key panel$'+c.key}}).then(async r=>{if(!r.ok)throw Error('Client read: '+r.status);console.log(JSON.stringify(await r.json()));}).catch(e=>{console.error(e.message);process.exitCode=1;});"""
def node(script, payload):
    return subprocess.check_output(['docker', 'exec', '-i', 'cloudnotes', 'node', '-e', script], input=json.dumps(payload).encode())
before = json.loads(node(read, config))
assert before['id'] == 'app-cloudnotes' and before['enabled']
assert before.get('restrict_group_prefix') == 'cloudnotes-users', 'Unexpected access policy; no change made'
if CALLBACK in before['redirect_uris']:
    print('CloudNotes callback already registered; no changes made.')
    raise SystemExit(0)
# Preserve a local snapshot before the mutation. Do not print the complete client configuration.
backup = Path('/home/ubuntu/docker/cloudnotes') / ('rauthy-client-before-callback-'+datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')+'.json')
fd = os.open(backup, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
with os.fdopen(fd, 'w') as stream:
    json.dump(before, stream)
write = """const c=JSON.parse(require('node:fs').readFileSync(0,'utf8'));const headers={Authorization:'API-Key panel$'+c.key,'Content-Type':'application/json'};const stable=x=>JSON.stringify(Object.fromEntries(Object.entries(x).filter(([k])=>k!=='redirect_uris').sort(([a],[b])=>a.localeCompare(b))));(async()=>{const next={...c.before,redirect_uris:[...c.before.redirect_uris,c.callback]};let r=await fetch(c.url,{method:'PUT',headers,body:JSON.stringify(next)});if(!r.ok)throw Error('Callback update: '+r.status);r=await fetch(c.url,{headers});if(!r.ok)throw Error('Verification: '+r.status);const after=await r.json();if(stable(c.before)!==stable(after)||!after.redirect_uris.includes(c.callback)||!c.before.redirect_uris.every(u=>after.redirect_uris.includes(u))){const restored=await fetch(c.url,{method:'PUT',headers,body:JSON.stringify(c.before)});throw Error('Unexpected config difference; restoration status '+restored.status);}console.log('CloudNotes callback registered. Existing redirects and cloudnotes-users restriction preserved.');})().catch(e=>{console.error(e.message);process.exitCode=1;});"""
result = node(write, {**config, 'before': before, 'callback': CALLBACK})
print(result.decode().strip())
