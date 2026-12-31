# Redis backup and restore

Storage-agnostic scripts: they read and write local files only. Uploading the output is a separate step.

## Backup

```
node scripts/backup-redis.mjs [output-directory]
```

- Source: `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_READONLY_TOKEN`, both required. No other variables (`UPSTASH_REDIS_REST_TOKEN`, `KV_*`) are used, so the backup never holds write access.
- Output directory: the argument, else `BACKUP_DIR`, else `backups/` at the repo root.
- Writes one file per run, `redis-backup-<UTC timestamp>.json`, never overwriting an existing file. New directories are mode 0700, files 0600.
- The source is only read (SCAN, TYPE, PEXPIRETIME and read commands). On any error nothing is written and the exit code is nonzero.
- Prints only the path and key count.

### Read-only tokens and SCAN

Upstash's default read-only token restricts SCAN and KEYS. The backup first tries SCAN. If the first SCAN is denied for permissions, it falls back to the app's known keys and prints a warning. Any other SCAN failure, or a failure after scanning has started, aborts without writing a backup.

Known keys covered in fallback mode: `bb:inventory`, `bb:builds`, `bb:build:<id>` for each id in `bb:builds`, `bb:feedback`, `bb:feedback:<id>` for each id in `bb:feedback`, `bb:daily:<UTC date>` for today and the two previous days, and `bb:credit-alert`. A malformed index aborts the backup.

**Limitation:** `bb:job:<uuid>` keys are persistent, contain emails and have no index, so the fallback omits them. The backup file records `"coverage": "known-keys"` (or `"scan"` for a full backup).

For a complete backup, use a custom Upstash ACL user that can read and SCAN but not write. This is a change Jasmine would make herself in the Upstash console CLI; nothing here changes any real settings.

1. `ACL GENTOKEN backup` returns a token. `ACL SETUSER` rejects plain passwords.
2. `ACL SETUSER backup on ><generated-token> allkeys +get +type +hgetall +lrange +smembers +zrange +pttl +ttl +pexpiretime +scan`. Grant `+scan` explicitly; `+@read` may not include it.
3. `ACL RESTTOKEN backup <generated-token>` returns the REST token. Put it in `UPSTASH_REDIS_READONLY_TOKEN`.

See [ACL SETUSER](https://upstash.com/docs/redis/commands/server/acl-setuser) and the [REST API](https://upstash.com/docs/redis/features/restapi).

## Tests

```
python3 tests/redis_backup.py
```

Local only; it never contacts Upstash. Needs `redis-server` on `PATH` (or `REDIS_SERVER` pointing to it) and Python with the `redis` package.

## Restore

```
RESTORE_REDIS_URL=... [RESTORE_REDIS_TOKEN=...] node scripts/restore-redis.mjs <backup-file> [--force]
```

- `RESTORE_REDIS_URL` is required and is never taken from the `UPSTASH_*` or `KV_*` variables.
- `https://` or `http://` URL: Upstash REST, with `RESTORE_REDIS_TOKEN`.
- `redis://` or `rediss://` URL: plain Redis; `redis://user:password@host:port/db` sets authentication and database.
- The backup is validated before anything is written. A non-empty target is refused unless `--force`.
- `--force` replaces keys that are in the backup (even if their type differs) and leaves other keys alone. It never flushes the database.
- Expiry is restored as the original absolute time; keys already expired are skipped, and persistent keys stay persistent.

## Format

```
{ "version": 1, "createdAt": "<ISO time>",
  "keys": [ { "key": "...", "type": "string|hash|list|set|zset",
              "value": ..., "expiresAt": <epoch ms or null> } ] }
```

`value` is a string for strings; otherwise an array of strings: hash as `[field, value, ...]`, list in order, set members, sorted set as `[member, score, ...]`.

## Limitations

- Only string, hash, list, set and sorted set keys. Any other type aborts the backup.
- Values are read with the default JSON encoding, so binary data that is not valid UTF-8 is not preserved.
- The backup is not a point-in-time snapshot; keys are read one at a time. Keys that vanish during the run are skipped.

## Keeping backups safe

Backups contain personal data. Keep them outside public repositories and outside any published site directory. `/backups/` is gitignored; never commit backup output.
