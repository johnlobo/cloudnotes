#!/usr/bin/env python3
"""Import and permission checks against a disposable, loopback-only PocketBase.
Usage: python3 scripts/check-pocketbase-schema.py --pocketbase /path/to/pocketbase
No access to the production API or credentials is required.
"""
import argparse
import base64
import hashlib
import http.server
import threading
import urllib.parse
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pocketbase', required=True)
    parser.add_argument('--web', action='store_true', help='Also exercise the built Next.js app against the disposable backend')
    args = parser.parse_args()
    binary = str(Path(args.pocketbase).resolve())
    schema = json.loads((Path(__file__).resolve().parents[1] / 'pb/colecciones.json').read_text())
    with tempfile.TemporaryDirectory(prefix='notes-pb-check-') as folder:
        password = secrets.token_urlsafe(32)
        subprocess.run([binary, 'superuser', 'upsert', 'schema@example.test', password, '--dir='+folder], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        base = f'http://127.0.0.1:{port}'
        process = subprocess.Popen([binary, 'serve', '--http='+f'127.0.0.1:{port}', '--dir='+folder], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        def request(method, path, body=None, token=None, headers=None, raw=None):
            h = {'Content-Type': 'application/json', **(headers or {})}
            if token:
                h['Authorization'] = token
            data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
            try:
                with urllib.request.urlopen(urllib.request.Request(base+path, data, headers=h, method=method)) as r:
                    payload = r.read()
                    return r.status, json.loads(payload or 'null') if r.headers.get('Content-Type', '').startswith('application/json') else payload
            except urllib.error.HTTPError as e:
                return e.code, json.loads(e.read())
        def expect(result, code):
            assert result[0] == code, f'Expected {code}, got {result[0]}: {result[1]}'
            return result[1]
        def create(collection, data, token):
            return expect(request('POST', f'/api/collections/{collection}/records', data, token), 200)
        def patch(collection, id, data, token, headers=None):
            return request('PATCH', f'/api/collections/{collection}/records/{id}', data, token, headers)
        def get(collection, id, token=None):
            return request('GET', f'/api/collections/{collection}/records/{id}', token=token)
        try:
            for _ in range(100):
                try:
                    if request('GET', '/api/health')[0] == 200:
                        break
                except OSError:
                    pass
                time.sleep(.05)
            admin = expect(request('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'schema@example.test', 'password': password}), 200)['token']
            # Mirror the existing users restrictions without introducing a real OAuth provider.
            expect(request('PATCH', '/api/collections/users', {'createRule': "@request.context = 'oauth2'", 'passwordAuth': {'enabled': False}}, admin), 200)
            users_before = expect(request('GET', '/api/collections/users', token=admin), 200)
            for _ in range(2):
                expect(request('PUT', '/api/collections/import', {'collections': schema, 'deleteMissing': False}, admin), 204)
            users_after = expect(request('GET', '/api/collections/users', token=admin), 200)
            assert users_before == users_after, 'Import changed the users collection!'
            print('PASS: import, reimport and preservation of users/login settings')
            # Password auth is enabled only on this disposable local test instance.
            expect(request('PATCH', '/api/collections/users', {'passwordAuth': {'enabled': True}}, admin), 200)
            users = []
            for email in ['alice@example.test', 'bob@example.test']:
                user = create('users', {'email': email, 'password': password, 'passwordConfirm': password, 'verified': True}, admin)
                token = expect(request('POST', '/api/collections/users/auth-with-password', {'identity': email, 'password': password}), 200)['token']
                users.append((user['id'], token))
            alice, atoken = users[0]
            bob, btoken = users[1]
            expect(request('PATCH', '/api/collections/users', {'passwordAuth': {'enabled': False}}, admin), 200)
            a = create('notebooks', {'owner': alice, 'name': 'Alice'}, atoken)
            b = create('notebooks', {'owner': bob, 'name': 'Bob'}, btoken)
            base_note = {'owner': alice, 'notebook': a['id'], 'title': 'Una idea', 'content': '<p>Privado</p>', 'tags': ['Ideas'], 'version': 1}
            n = create('notes', base_note, atoken)
            create('notes', {**base_note, 'title': 'Otra idea'}, atoken)
            hashed = {**base_note, 'source_hash': 'a'*64}
            create('notes', hashed, atoken)
            expect(request('POST', '/api/collections/notes/records', hashed, atoken), 400)
            create('notes', {**hashed, 'owner': bob, 'notebook': b['id']}, btoken)
            print('PASS: unique import fingerprint per owner, multiple native notes allowed')
            for collection, record in [('notebooks', a), ('notes', n)]:
                expect(get(collection, record['id']), 404)
                expect(get(collection, record['id'], btoken), 404)
                listed = expect(request('GET', f'/api/collections/{collection}/records?filter=owner%3D%22{alice}%22', token=btoken), 200)
                assert not listed['items']
                assert request('PATCH', f'/api/collections/{collection}/records/{record["id"]}', {'title': 'Robada'}, btoken)[0] == 404
                assert request('DELETE', f'/api/collections/{collection}/records/{record["id"]}', token=btoken)[0] == 404
            expect(request('POST', '/api/collections/notes/records', {**base_note, 'notebook': b['id']}, atoken), 400)
            expect(request('POST', '/api/collections/notes/records', {**base_note, 'owner': bob}, atoken), 400)
            expect(patch('notebooks', a['id'], {'owner': bob}, atoken), 404)
            expect(patch('notes', n['id'], {'owner': bob, 'version': 2}, atoken, {'X-Expected-Version': '1'}), 404)
            expect(patch('notes', n['id'], {'notebook': b['id'], 'version': 2}, atoken, {'X-Expected-Version': '1'}), 404)
            print('PASS: anonymous/foreign access, ownership changes and foreign notebook links denied')
            expect(patch('notes', n['id'], {'title': 'Sin control', 'version': 2}, atoken), 404)
            expect(patch('notes', n['id'], {'title': 'Guardada', 'version': 2}, atoken, {'X-Expected-Version': '1'}), 200)
            expect(patch('notes', n['id'], {'title': 'Obsoleta', 'version': 2}, atoken, {'X-Expected-Version': '1'}), 404)
            expect(patch('notes', n['id'], {'title': 'Sin incremento', 'version': 2}, atoken, {'X-Expected-Version': '2'}), 404)
            assert expect(get('notes', n['id'], atoken), 200)['title'] == 'Guardada'
            print('PASS: concurrent edits require matching version and an increment')
            # A real multipart upload exercises file validation and protected downloads.
            def upload(owner, note, token, name='privado.txt'):
                boundary = 'cn-'+secrets.token_hex(12)
                body = b''
                for key, value in {'owner': owner, 'note': note, 'filename': name, 'mime': 'text/plain'}.items():
                    body += f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode()
                body += f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: text/plain\r\n\r\n'.encode()+b'secreto\r\n'+f'--{boundary}--\r\n'.encode()
                return request('POST', '/api/collections/attachments/records', token=token, headers={'Content-Type': 'multipart/form-data; boundary='+boundary}, raw=body)
            resource = expect(upload(alice, n['id'], atoken), 200)
            foreign_note = create('notes', {**base_note, 'owner': bob, 'notebook': b['id']}, btoken)
            expect(upload(alice, foreign_note['id'], atoken), 400)
            expect(get('attachments', resource['id'], btoken), 404)
            expect(patch('attachments', resource['id'], {'owner': bob}, atoken), 403)
            file_path = f'/api/files/attachments/{resource["id"]}/{resource["file"]}'
            expect(request('GET', file_path), 404)
            bt = expect(request('POST', '/api/files/token', {}, btoken), 200)['token']
            expect(request('GET', file_path+'?token='+bt), 404)
            at = expect(request('POST', '/api/files/token', {}, atoken), 200)['token']
            assert expect(request('GET', file_path+'?token='+at), 200) == b'secreto'
            print('PASS: protected uploads/downloads and foreign note references')
            # Restore and trash remain ordinary owner updates; hard deletion requires trash.
            expect(request('DELETE', f'/api/collections/notes/records/{n["id"]}', token=atoken), 404)
            expect(request('DELETE', f'/api/collections/notebooks/records/{a["id"]}', token=atoken), 400)
            expect(patch('notes', n['id'], {'deleted': True, 'version': 3}, atoken, {'X-Expected-Version': '2'}), 200)
            expect(upload(alice, n['id'], atoken), 400)
            expect(patch('notes', n['id'], {'deleted': False, 'version': 4}, atoken, {'X-Expected-Version': '3'}), 200)
            expect(patch('notes', n['id'], {'deleted': True, 'version': 5}, atoken, {'X-Expected-Version': '4'}), 200)
            expect(request('DELETE', f'/api/collections/notes/records/{n["id"]}', token=atoken), 204)
            expect(get('attachments', resource['id'], atoken), 404)
            print('PASS: trash, restore, notebook deletion guard and attachment cascade')
            def snapshot(collection):
                rows = expect(request('GET', f'/api/collections/{collection}/records?perPage=500&sort=id', token=admin), 200)
                return {row['id']: row for row in rows['items']}
            old = {name: snapshot(name) for name in ['users', 'notebooks', 'notes', 'attachments']}
            seed = str(Path(__file__).resolve().parents[1] / 'pb/datos.mjs')
            env = {**os.environ, 'PB_URL': base, 'PB_ADMIN_EMAIL': 'schema@example.test', 'PB_ADMIN_PASSWORD': password, 'OWNER_EMAIL': 'alice@example.test'}
            for run in range(2):
                seeded = subprocess.run(['node', seed], env=env, capture_output=True, text=True)
                assert seeded.returncode == 0, seeded.stderr
                current = {name: snapshot(name) for name in old}
                for name, records in old.items():
                    for record_id, record in records.items():
                        assert current[name][record_id] == record, f'Seed changed existing {name}/{record_id}'
                if run == 0:
                    first_seed = current
                    assert len(current['notes']) == len(old['notes']) + 6
                    assert len(current['attachments']) == len(old['attachments']) + 3
                else:
                    assert first_seed == current, 'Second seed run changed or duplicated data'
            print('PASS: sample data runs twice, uploads protected files and preserves existing records')
            if args.web:
                with socket.socket() as sock:
                    sock.bind(('127.0.0.1', 0))
                    web_port = sock.getsockname()[1]
                origin = f'http://127.0.0.1:{web_port}'
                grants = {}
                token_requests = []
                class IdentityProvider(http.server.BaseHTTPRequestHandler):
                    def log_message(self, *_):
                        pass
                    def send_json(self, status, value):
                        self.send_response(status)
                        self.send_header('Content-Type', 'application/json')
                        self.end_headers()
                        self.wfile.write(json.dumps(value).encode())
                    def do_GET(self):
                        parsed = urllib.parse.urlparse(self.path)
                        if parsed.path == '/authorize':
                            query = urllib.parse.parse_qs(parsed.query)
                            redirect = query['redirect_uri'][0]
                            if redirect != origin+'/auth/callback':
                                return self.send_json(400, {'error': 'invalid_redirect_uri'})
                            code = secrets.token_urlsafe(16)
                            grants[code] = (query['code_challenge'][0], redirect)
                            callback = redirect+'?'+urllib.parse.urlencode({'code': code, 'state': query['state'][0]})
                            self.send_response(302)
                            self.send_header('Location', callback)
                            self.end_headers()
                        elif parsed.path == '/userinfo':
                            self.send_json(200, {'sub': 'local-alice', 'email': 'alice@example.test', 'email_verified': True, 'name': 'Alice'})
                        else:
                            self.send_json(404, {})
                    def do_POST(self):
                        fields = urllib.parse.parse_qs(self.rfile.read(int(self.headers['Content-Length'])).decode())
                        token_requests.append(fields)
                        grant = grants.pop(fields.get('code', [''])[0], None)
                        verifier = fields.get('code_verifier', [''])[0]
                        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
                        if not grant or challenge != grant[0] or fields.get('redirect_uri', [''])[0] != grant[1]:
                            return self.send_json(400, {'error': 'invalid_grant'})
                        self.send_json(200, {'access_token': 'local-token', 'token_type': 'Bearer', 'expires_in': 3600})
                identity = http.server.ThreadingHTTPServer(('127.0.0.1', 0), IdentityProvider)
                identity_thread = threading.Thread(target=identity.serve_forever, daemon=True)
                identity_thread.start()
                identity_url = f'http://127.0.0.1:{identity.server_port}'
                expect(request('PATCH', '/api/collections/users', {'oauth2': {'enabled': True, 'providers': [{'name': 'oidc', 'displayName': 'Local test identity', 'clientId': 'local-client', 'clientSecret': 'local-client-secret', 'pkce': True, 'authURL': identity_url+'/authorize', 'tokenURL': identity_url+'/token', 'userInfoURL': identity_url+'/userinfo'}]}}, admin), 200)
                project = Path(__file__).resolve().parents[1]
                web_env = {**os.environ, 'POCKETBASE_URL': base, 'PUBLIC_BASE_URL': origin}
                web_log = tempfile.TemporaryFile()
                web = subprocess.Popen(['node', 'node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', str(web_port)], cwd=project, env=web_env, stdout=web_log, stderr=web_log)
                def web_request(method, path, body=None, cookie=None, headers=None, raw=None):
                    h = {'Content-Type': 'application/json', 'Origin': origin, **(headers or {})}
                    if cookie:
                        h['Cookie'] = cookie
                    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
                    try:
                        with urllib.request.urlopen(urllib.request.Request(origin+path, data, headers=h, method=method)) as r:
                            payload = r.read()
                            value = json.loads(payload or 'null') if r.headers.get('Content-Type', '').startswith('application/json') else payload
                            return r.status, value, r.headers.get('Set-Cookie', '').split(';')[0]
                    except urllib.error.HTTPError as e:
                        return e.code, json.loads(e.read()), ''
                try:
                    for _ in range(150):
                        try:
                            if web_request('GET', '/api/session')[0] == 401:
                                break
                        except OSError:
                            pass
                        if web.poll() is not None:
                            web_log.seek(0)
                            raise AssertionError(web_log.read().decode())
                        time.sleep(.1)
                    status, _, acookie = web_request('POST', '/api/session', headers={'Authorization': 'Bearer '+atoken})
                    assert status == 200 and acookie.startswith('notes_pb='), status
                    _, _, bcookie = web_request('POST', '/api/session', headers={'Authorization': 'Bearer '+btoken})
                    assert web_request('GET', '/api/bootstrap')[0] == 401
                    assert web_request('POST', '/api/notebooks', {'name': 'CSRF'}, acookie, {'Origin': 'https://other.invalid'})[0] == 403
                    _, api_book, _ = web_request('POST', '/api/notebooks', {'name': 'Web test'}, acookie)
                    status, api_note, _ = web_request('POST', '/api/notes', {'notebook': api_book['id']}, acookie)
                    assert status == 201, api_note
                    assert web_request('GET', '/api/notes/'+api_note['id'], cookie=bcookie)[0] == 404
                    api_note.update(title='Desde la web', content='<p>Texto seguro</p><script>evil()</script>')
                    status, saved, _ = web_request('PUT', '/api/notes/'+api_note['id'], api_note, acookie)
                    assert status == 200 and saved['version'] == 2 and 'script' not in saved['content'], saved
                    assert web_request('PUT', '/api/notes/'+api_note['id'], api_note, acookie)[0] == 409
                    _, rows, _ = web_request('GET', '/api/notes?q=Texto', cookie=acookie)
                    assert any(row['id'] == api_note['id'] and 'Texto' in row['preview'] for row in rows), rows
                    status, resource, _ = web_request('POST', '/api/notes/'+api_note['id']+'/attachments', cookie=acookie, headers={'X-Filename': 'privado.txt', 'Content-Type': 'text/plain'}, raw=b'adjunto privado')
                    assert status == 201, resource
                    assert web_request('GET', '/api/attachments/'+resource['id'], cookie=bcookie)[0] == 404
                    assert web_request('GET', '/api/attachments/'+resource['id'])[0] == 401
                    status, file_content, _ = web_request('GET', '/api/attachments/'+resource['id'], cookie=acookie)
                    assert status == 200 and file_content == b'adjunto privado'
                    delete_path = '/api/attachments/'+resource['id']
                    assert web_request('DELETE', delete_path)[0] == 401
                    assert web_request('DELETE', delete_path, cookie=bcookie)[0] == 404
                    assert web_request('DELETE', delete_path, cookie=acookie, headers={'Origin': 'https://other.invalid'})[0] == 403
                    saved['content'] = '<p><a href="'+delete_path+'">privado.txt</a></p>'
                    status, saved, _ = web_request('PUT', '/api/notes/'+saved['id'], saved, acookie)
                    assert status == 200
                    assert web_request('DELETE', delete_path, cookie=acookie)[0] == 409
                    assert web_request('GET', delete_path, cookie=acookie)[0] == 200
                    saved.update(content='<p>Texto seguro</p>', deleted=True)
                    status, saved, _ = web_request('PUT', '/api/notes/'+saved['id'], saved, acookie)
                    assert status == 200
                    assert web_request('DELETE', delete_path, cookie=acookie)[0] == 400
                    saved['deleted'] = False
                    status, saved, _ = web_request('PUT', '/api/notes/'+saved['id'], saved, acookie)
                    assert status == 200
                    assert web_request('DELETE', delete_path, cookie=acookie)[0] == 200
                    assert web_request('GET', delete_path, cookie=acookie)[0] == 404
                    print('PASS: attachment deletion enforces session, ownership, CSRF, live references and trash protection')
                    # A minimal real ENEX roundtrip through preview, confirm, file storage and dedupe.
                    enex = b'<en-export><note><title>Migrada</title><created>20261213T120000Z</created><updated>20261214T120000Z</updated><tag>Prueba</tag><content><![CDATA[<en-note><p>Desde Evernote</p><en-media type="text/plain" hash="5d41402abc4b2a76b9719d911017c592"/></en-note>]]></content><resource><data encoding="base64">aGVsbG8=</data><mime>text/plain</mime><resource-attributes><file-name>hola.txt</file-name></resource-attributes></resource></note></en-export>'
                    status, preview, _ = web_request('POST', '/api/imports', cookie=acookie, raw=enex)
                    assert status == 200 and not preview['notes'][0]['duplicate'], preview
                    assert web_request('POST', '/api/imports/'+preview['id'], {'notebook': api_book['id']}, bcookie)[0] == 404
                    status, report, _ = web_request('POST', '/api/imports/'+preview['id'], {'notebook': api_book['id']}, acookie)
                    assert status == 200 and report['imported'] == 1 and not report['warnings'], report
                    _, preview, _ = web_request('POST', '/api/imports', cookie=acookie, raw=enex)
                    assert preview['notes'][0]['duplicate']
                    _, report, _ = web_request('POST', '/api/imports/'+preview['id'], {'notebook': api_book['id']}, acookie)
                    assert report['imported'] == 0 and report['skipped'] == 1
                    # Browser checks reuse only local test tokens and a local PocketBase endpoint.
                    browser_env = {**web_env, 'CN_TEST_ORIGIN': origin, 'CN_TEST_COOKIE': acookie, 'CN_TEST_NOTE': api_note['id']}
                    checked = subprocess.run(['node', str(project/'scripts/check-browser.mjs')], env=browser_env, capture_output=True, text=True)
                    assert checked.returncode == 0, checked.stdout+'\n'+checked.stderr+f' (local token exchanges: {len(token_requests)})'
                    print(checked.stdout.strip())
                    assert token_requests and all('code_verifier' in t for t in token_requests), 'OAuth PKCE was not exercised'
                    status, _, cleared = web_request('DELETE', '/api/session', cookie=acookie)
                    assert status == 200 and cleared == 'notes_pb='
                    print('PASS: web sessions, CSRF, note save/search/conflicts, private files and ENEX deduplication')
                finally:
                    web.terminate()
                    web.wait(timeout=10)
                    web_log.close()
                    identity.shutdown()
                    identity.server_close()
            # The dashboard's Merge checkbox is the inverse of deleteMissing.
            rejected = request('PUT', '/api/collections/import', {'collections': schema, 'deleteMissing': True}, admin)
            assert rejected[0] == 400, rejected
            assert 'relation collection' in json.dumps(rejected[1]).lower(), rejected
            assert expect(request('GET', '/api/collections/users', token=admin), 200)['id'] == '_pb_users_auth_'
            print('PASS: reproduces missing relation error with Merge disabled; failed import rolls back')
            print('All PocketBase schema checks passed (disposable local instance only).')
        finally:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


if __name__ == '__main__':
    main()
