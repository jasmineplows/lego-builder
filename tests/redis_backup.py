import os, json, subprocess, tempfile, time, socket, threading, pathlib, shutil
from datetime import datetime, timedelta, timezone
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
import redis

ROOT = pathlib.Path(__file__).resolve().parent.parent
def binary(name, env):
    p = os.environ.get(env) or shutil.which(name)
    local = '/tmp/eng12-redis/root/usr/bin/' + name
    if not p and os.path.exists(local):
        p = local
    if not p:
        raise RuntimeError(name + ' is required')
    return p

SERVER = binary('redis-server', 'REDIS_SERVER')
TOKEN = 'local-test-token'
WRITABLE_TOKEN = 'local-write-token'
READ_ONLY = {'GET','MGET','HGETALL','LRANGE','SMEMBERS','ZRANGE','TTL','PTTL','PEXPIRETIME','EXPIRETIME','TIME','TYPE','EXISTS'}

def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]

def start_redis(tmp, name):
    port = free_port()
    d = pathlib.Path(tmp) / name
    d.mkdir()
    env = dict(os.environ)
    lib = '/tmp/eng12-redis/root/usr/lib/x86_64-linux-gnu'
    env['LD_LIBRARY_PATH'] = lib + (':' + env['LD_LIBRARY_PATH'] if env.get('LD_LIBRARY_PATH') else '')
    p = subprocess.Popen([SERVER, '--bind', '127.0.0.1', '--port', str(port), '--save', '', '--appendonly', 'no', '--dir', str(d)],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env)
    r = redis.Redis(host='127.0.0.1', port=port, decode_responses=True)
    for _ in range(100):
        try:
            r.ping()
            return p, r, port
        except redis.RedisError:
            time.sleep(.05)
    p.terminate()
    raise RuntimeError('Redis did not start')

class Shim:
    def __init__(self, r):
        self.r = r
        self.commands = []
        self.fail = False
        self.readonly = False
        self.allow_scan = False
        self.denied = []
        self.scan_calls = 0
        self.fail_later_scan = False
        shim = self
        class H(BaseHTTPRequestHandler):
            def log_message(self, *args): pass
            def do_POST(self):
                if self.headers.get('Authorization') != 'Bearer ' + TOKEN:
                    self.send_json(401, {'error': 'unauthorized'}); return
                try:
                    body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))))
                except Exception:
                    self.send_json(400, {'error': 'expected JSON body'}); return
                path = self.path.split('?')[0].rstrip('/')
                if path in ('/pipeline', '/multi-exec'):
                    if shim.fail:
                        self.send_json(500, {'error': 'simulated failure'}); return
                    self.send_json(200, [shim.execute(c) for c in body])
                elif path == '':
                    if shim.fail:
                        self.send_json(500, {'error': 'simulated failure'}); return
                    res = shim.execute(body)
                    self.send_json(400 if 'error' in res else 200, res)
                else:
                    self.send_json(400, {'error': 'unsupported path'})
            def send_json(self, code, obj):
                data = json.dumps(obj).encode()
                self.send_response(code)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                self.wfile.write(data)
        self.server = ThreadingHTTPServer(('127.0.0.1', 0), H)
        self.url = 'http://127.0.0.1:' + str(self.server.server_port)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def execute(self, cmd):
        cmd = [str(x) for x in cmd]
        op = cmd[0].upper()
        self.commands.append(op)
        if self.readonly and op not in READ_ONLY and not (op == 'SCAN' and self.allow_scan):
            self.denied.append(op)
            return {'error': "NOPERM this user has no permissions to run the '" + op.lower() + "' command"}
        if op == 'SCAN':
            self.scan_calls += 1
            if self.fail_later_scan and self.scan_calls > 1:
                return {'error': "NOPERM scan permission revoked"}
            # Small pages and duplicate keys exercise SCAN iteration and deduplication.
            args = cmd[1:]
            if 'COUNT' in [a.upper() for a in args]:
                i = [a.upper() for a in args].index('COUNT')
                args[i+1] = '3'
            else:
                args += ['COUNT', '3']
            try:
                cursor, keys = self.r.execute_command('SCAN', *args)
                if keys:
                    keys = list(keys) + [keys[0]]
                return {'result': [str(cursor), keys]}
            except Exception as e:
                return {'error': str(e)}
        try:
            if op == 'HGETALL':
                return {'result': [v for pair in self.r.hgetall(cmd[1]).items() for v in pair]}
            if op == 'SMEMBERS':
                return {'result': sorted(self.r.smembers(cmd[1]))}
            res = self.r.execute_command(*cmd)
            if op == 'ZRANGE' and 'WITHSCORES' in [a.upper() for a in cmd]:
                # redis-py pairs scores; Upstash returns a flat array.
                if res and isinstance(res[0], (tuple, list)):
                    res = [v for pair in res for v in pair]
                res = [('inf' if v == float('inf') else '-inf' if v == float('-inf') else str(v)) if isinstance(v, float) else v for v in res]
            return {'result': res}
        except Exception as e:
            return {'error': str(e)}

    def close(self):
        self.server.shutdown()
        self.server.server_close()

def snapshot(r):
    out = {}
    for k in r.keys('*'):
        t = r.type(k)
        if t == 'string': v = r.get(k)
        elif t == 'hash': v = r.hgetall(k)
        elif t == 'list': v = r.lrange(k, 0, -1)
        elif t == 'set': v = sorted(r.smembers(k))
        elif t == 'zset': v = r.zrange(k, 0, -1, withscores=True)
        else: raise AssertionError('unexpected type')
        out[k] = (t, v)
    return out

def main():
    procs, shims = [], []
    with tempfile.TemporaryDirectory(prefix='redis-backup-test-') as tmp:
        try:
            dbs = []
            for name in ['source', 'rest', 'tcp']:
                p, r, port = start_redis(tmp, name)
                procs.append(p); dbs.append((r, port))
            src, rest, tcp = [d[0] for d in dbs]
            ss, rs = Shim(src), Shim(rest)
            ss.readonly = True
            shims += [ss, rs]

            base = {k: v for k, v in os.environ.items() if k not in [
                'UPSTASH_REDIS_REST_URL','UPSTASH_REDIS_REST_TOKEN','UPSTASH_REDIS_READONLY_TOKEN','KV_REST_API_URL','KV_REST_API_TOKEN',
                'BACKUP_DIR','RESTORE_REDIS_URL','RESTORE_REDIS_TOKEN']}
            base.update(UPSTASH_REDIS_REST_URL=ss.url, UPSTASH_REDIS_READONLY_TOKEN=TOKEN)

            def run(script, *args, env=None, ok=True):
                p = subprocess.run(['node', str(ROOT/'scripts'/script), *map(str,args)], cwd=tmp,
                                   env=base if env is None else env, capture_output=True, text=True, timeout=60)
                assert (p.returncode == 0) == ok, script + ' unexpected exit: ' + p.stdout + p.stderr
                assert TOKEN not in p.stdout + p.stderr, 'token leaked'
                assert 'private-sample-value' not in p.stdout + p.stderr, 'backup data leaked to output'
                return p

            src.set('bb:inventory', 'private-sample-value')
            src.set('bb:build:json', json.dumps({'a': [1,2], 'text': 'tūī 🧱'}))
            src.set('bb:build:empty', '')
            src.set('bb:build:__proto__', 'special')
            src.hset('bb:build:hash', mapping={'email':'example', '__proto__':'x', 'empty':''})
            src.rpush('bb:build:list', 'a', 'b', 'a', '')
            src.sadd('bb:build:set', 'one', 'two', '三')
            src.zadd('bb:build:zset', {'a':1.5, 'b':-2, 'c':0, 'd':float('inf')})
            src.set('bb:builds', json.dumps([{'id':i,'title':'Build'} for i in ['json','empty','__proto__','hash','list','set','zset','expires','expires','deleted']]))
            for i in range(25):
                src.set('bb:feedback:' + str(i), json.dumps({'id':str(i),'email':'example'}))
            src.set('bb:feedback', json.dumps([str(i) for i in range(25)]))
            today = datetime.now(timezone.utc)
            for offset in range(3):
                day = (today - timedelta(days=offset)).strftime('%Y-%m-%d')
                src.set('bb:daily:' + day, str(offset + 1), ex=600)
            src.set('bb:credit-alert', '1', ex=600)
            for k in ['bb:inventory','bb:build:hash','bb:build:list','bb:build:set','bb:build:zset']:
                src.pexpire(k, 600000)
            src.set('bb:build:expires', 'gone', px=3000)
            expected = snapshot(src)
            src.set('bb:job:unindexed', json.dumps({'id':'unindexed','email':'example'}))
            deadlines = {k: src.execute_command('PEXPIRETIME', k) for k in expected}

            out = pathlib.Path(tmp)/'out'
            ignored = pathlib.Path(tmp)/'ignored'
            run('backup-redis.mjs', out, env={**base,'BACKUP_DIR':str(ignored)})
            assert not ignored.exists() or not list(ignored.iterdir())
            files = list(out.glob('*.json'))
            assert len(files) == 1, files
            backup = files[0]
            assert '202' in backup.name, backup.name
            data = json.loads(backup.read_text())
            assert isinstance(data, dict)
            assert TOKEN not in backup.read_text()
            assert backup.stat().st_mode & 0o077 == 0, 'backup file must be private'
            assert not set(ss.commands).intersection({'KEYS','EVAL','EVALSHA'})
            assert set(ss.denied) <= {'SCAN'}, 'backup attempted a forbidden command'
            writes = {'SET','DEL','HSET','RPUSH','LPUSH','SADD','ZADD','FLUSHDB','FLUSHALL','EXPIRE','PEXPIRE','PEXPIREAT','RESTORE'}
            assert not writes.intersection(ss.commands), 'backup wrote to source'
            actual_source = snapshot(src)
            actual_source.pop('bb:job:unindexed')
            assert actual_source == expected
            assert set(e['key'] for e in data['keys']) == set(expected), 'fallback backup keys differ'

            second = pathlib.Path(tmp)/'second'
            alt = {**base, 'BACKUP_DIR':str(second),
                   'UPSTASH_REDIS_REST_TOKEN':WRITABLE_TOKEN,
                   'KV_REST_API_URL':ss.url, 'KV_REST_API_TOKEN':WRITABLE_TOKEN}
            run('backup-redis.mjs', env=alt)
            run('backup-redis.mjs', env=alt)
            assert len(list(second.glob('*.json'))) == 2, 'backups must not overwrite each other'

            rejected = pathlib.Path(tmp)/'rejected'
            old_only = {k:v for k,v in alt.items() if k != 'UPSTASH_REDIS_READONLY_TOKEN'}
            old_only['BACKUP_DIR'] = str(rejected)
            before_requests = len(ss.commands)
            run('backup-redis.mjs', env=old_only, ok=False)
            missing_url = {k:v for k,v in base.items() if k != 'UPSTASH_REDIS_REST_URL'}
            missing_url.update(KV_REST_API_URL=ss.url, BACKUP_DIR=str(rejected))
            run('backup-redis.mjs', env=missing_url, ok=False)
            assert len(ss.commands) == before_requests, 'backup fell back to other credentials'
            assert not rejected.exists() or not list(rejected.iterdir())

            ss.allow_scan = True
            full = pathlib.Path(tmp)/'full'
            run('backup-redis.mjs', full)
            full_data = json.loads(next(full.glob('*.json')).read_text())
            full_keys = [e['key'] for e in full_data['keys']]
            assert 'bb:job:unindexed' in full_keys, 'SCAN backup missed unindexed job'
            assert set(expected) - {'bb:build:expires'} <= set(full_keys)
            assert len(full_keys) == len(set(full_keys))

            ss.fail_later_scan = True
            ss.scan_calls = 0
            run('backup-redis.mjs', rejected, ok=False)
            assert not rejected.exists() or not list(rejected.iterdir())
            ss.fail_later_scan = False
            ss.allow_scan = False

            time.sleep(3.1)
            expected.pop('bb:build:expires')
            rest_env = {**base, 'RESTORE_REDIS_URL':rs.url, 'RESTORE_REDIS_TOKEN':TOKEN}
            tcp_env = {**base, 'RESTORE_REDIS_URL':'redis://127.0.0.1:' + str(dbs[2][1])}

            # No implicit restore into the source database.
            run('restore-redis.mjs', backup, ok=False)
            run('restore-redis.mjs', backup, env=rest_env)
            run('restore-redis.mjs', backup, env=tcp_env)
            for target in [rest, tcp]:
                assert target.dbsize() == len(expected), (target.dbsize(), len(expected))
                actual = snapshot(target)
                assert actual == expected, 'restored data differs'
                for k in expected:
                    ttl = target.pttl(k)
                    if deadlines[k] == -1:
                        assert ttl == -1, k
                    else:
                        assert 0 < ttl <= 600000, (k, ttl)
                        assert abs(target.execute_command('PEXPIRETIME', k) - deadlines[k]) < 5000, k

            rest.set('bb:build:hash', 'conflicting type')
            rest.set('unrelated', 'keep')
            before = snapshot(rest)
            run('restore-redis.mjs', backup, env=rest_env, ok=False)
            assert snapshot(rest) == before
            run('restore-redis.mjs', backup, '--force', env=rest_env)
            assert snapshot(rest) == {**expected, 'unrelated': ('string','keep')}
            assert rest.pttl('bb:build:json') == -1
            assert rest.pttl('bb:build:hash') > 0

            invalid = pathlib.Path(tmp)/'invalid.json'
            invalid.write_text('{"not":"a backup"}')
            before = snapshot(tcp)
            run('restore-redis.mjs', invalid, '--force', env=tcp_env, ok=False)
            assert snapshot(tcp) == before

            ss.fail = True
            failed = pathlib.Path(tmp)/'failed'
            run('backup-redis.mjs', failed, ok=False)
            assert not failed.exists() or not list(failed.iterdir())
            run('backup-redis.mjs', failed, env={k:v for k,v in base.items() if not k.startswith('UPSTASH_')}, ok=False)

            ss.fail = False
            original_index = src.get('bb:builds')
            src.set('bb:builds', 'not-json')
            run('backup-redis.mjs', failed, ok=False)
            assert not failed.exists() or not list(failed.iterdir())
            src.set('bb:builds', original_index)

            check = subprocess.run(['git','check-ignore','-q','backups/example.json'], cwd=ROOT)
            assert check.returncode == 0, 'backups/ must be gitignored'
            assert (ROOT/'docs'/'BACKUP.md').is_file()
            print('PASS: Redis backup and restore (' + str(len(expected)) + ' keys), REST and TCP')
        finally:
            for s in shims: s.close()
            for p in procs:
                p.terminate()
            for p in procs:
                p.wait(timeout=5)

if __name__ == '__main__':
    main()
