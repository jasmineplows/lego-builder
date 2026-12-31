import os, sys, json, subprocess, tempfile, time, socket, threading, pathlib, shutil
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
        import base64
        cmd = [str(x) for x in cmd]
        op = cmd[0].upper()
        self.commands.append(op)
        if op == 'SCAN':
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
                flat = self.r.execute_command('HGETALL', cmd[1], **{})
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
            shims += [ss, rs]

            def fix_hash(shim):
                original = shim.execute
                def execute(cmd):
                    if str(cmd[0]).upper() == 'HGETALL':
                        shim.commands.append('HGETALL')
                        try:
                            h = shim.r.hgetall(cmd[1])
                            return {'result': [v for pair in h.items() for v in pair]}
                        except Exception as e:
                            return {'error': str(e)}
                    return original(cmd)
                shim.execute = execute
            for s in shims: fix_hash(s)

            base = {k: v for k, v in os.environ.items() if k not in [
                'UPSTASH_REDIS_REST_URL','UPSTASH_REDIS_REST_TOKEN','KV_REST_API_URL','KV_REST_API_TOKEN',
                'BACKUP_DIR','RESTORE_REDIS_URL','RESTORE_REDIS_TOKEN']}
            base.update(UPSTASH_REDIS_REST_URL=ss.url, UPSTASH_REDIS_REST_TOKEN=TOKEN)

            def run(script, *args, env=None, ok=True):
                p = subprocess.run(['node', str(ROOT/'scripts'/script), *map(str,args)], cwd=tmp,
                                   env=base if env is None else env, capture_output=True, text=True, timeout=60)
                assert (p.returncode == 0) == ok, script + ' unexpected exit: ' + p.stdout + p.stderr
                assert TOKEN not in p.stdout + p.stderr, 'token leaked'
                assert 'private-sample-value' not in p.stdout + p.stderr, 'backup data leaked to output'
                return p

            src.set('bb:string', 'private-sample-value')
            src.set('bb:json', json.dumps({'a': [1,2], 'text': 'tūī 🧱'}))
            src.set('bb:empty', '')
            src.set('__proto__', 'special')
            src.hset('bb:hash', mapping={'email':'example', '__proto__':'x', 'empty':''})
            src.rpush('bb:list', 'a', 'b', 'a', '')
            src.sadd('bb:set', 'one', 'two', '三')
            src.zadd('bb:zset', {'a':1.5, 'b':-2, 'c':0, 'd':float('inf')})
            for i in range(25):
                src.set('bb:extra:' + str(i), str(i))
            for k in ['bb:string','bb:hash','bb:list','bb:set','bb:zset']:
                src.pexpire(k, 600000)
            src.set('bb:expires', 'gone', px=1500)
            expected = snapshot(src)
            deadlines = {k: src.execute_command('PEXPIRETIME', k) for k in expected}

            out = pathlib.Path(tmp)/'out'
            ignored = pathlib.Path(tmp)/'ignored'
            run('backup-redis.mjs', out, env={**base,'BACKUP_DIR':str(ignored)})
            assert not ignored.exists() or not list(ignored.iterdir())
            files = list(out.glob('*.json'))
            assert len(files) == 1, files
            backup = files[0]
            assert any(c.isdigit() for c in backup.name) and '202' in backup.name, backup.name
            data = json.loads(backup.read_text())
            assert isinstance(data, dict)
            assert TOKEN not in backup.read_text()
            assert backup.stat().st_mode & 0o077 == 0, 'backup file must be private'
            assert 'SCAN' in ss.commands and 'KEYS' not in ss.commands
            writes = {'SET','DEL','HSET','RPUSH','LPUSH','SADD','ZADD','FLUSHDB','FLUSHALL','EXPIRE','PEXPIRE','PEXPIREAT','RESTORE'}
            assert not writes.intersection(ss.commands), 'backup wrote to source'
            assert snapshot(src) == expected

            alt = {k:v for k,v in base.items() if not k.startswith('UPSTASH_')}
            second = pathlib.Path(tmp)/'second'
            alt.update(KV_REST_API_URL=ss.url, KV_REST_API_TOKEN=TOKEN, BACKUP_DIR=str(second))
            run('backup-redis.mjs', env=alt)
            run('backup-redis.mjs', env=alt)
            assert len(list(second.glob('*.json'))) == 2, 'backups must not overwrite each other'

            time.sleep(1.6)
            expected.pop('bb:expires')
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

            rest.set('bb:hash', 'conflicting type')
            rest.set('unrelated', 'keep')
            before = snapshot(rest)
            run('restore-redis.mjs', backup, env=rest_env, ok=False)
            assert snapshot(rest) == before
            run('restore-redis.mjs', backup, '--force', env=rest_env)
            assert snapshot(rest) == {**expected, 'unrelated': ('string','keep')}
            assert rest.pttl('bb:json') == -1
            assert rest.pttl('bb:hash') > 0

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
