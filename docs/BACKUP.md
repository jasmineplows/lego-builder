# Redis backup and restore

Storage-agnostic scripts: they read and write local files only. Uploading the output is a separate step.

## Backup

```
node scripts/backup-redis.mjs [output-directory]
```

- Source: `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`, falling back to `KV_REST_API_URL` and `KV_REST_API_TOKEN` (same as the app).
- Output directory: the argument, else `BACKUP_DIR`, else `backups/` at the repo root.
- Writes one file per run, `redis-backup-<UTC timestamp>.json`, never overwriting an existing file. New directories are mode 0700, files 0600.
- The source is only read (SCAN, TYPE, PEXPIRETIME and read commands). On any error nothing is written and the exit code is nonzero.
- Prints only the path and key count.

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
