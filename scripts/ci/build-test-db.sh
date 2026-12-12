#!/usr/bin/env bash
# Build a SQLite database from prisma/schema.prisma and load the test seed.
#   scripts/ci/build-test-db.sh prisma/dev.test.db
# CI uses this instead of a committed database; run it locally the same way.
set -euo pipefail

out="${1:?usage: build-test-db.sh OUT_DB}"
root="$(cd "$(dirname "$0")/../.." && pwd)"
schema_sql="$(mktemp)"
trap 'rm -f "$schema_sql"' EXIT

(cd "$root" && npx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script) > "$schema_sql"
rm -f "$out" "$out-wal" "$out-shm"

python3 - "$out" "$schema_sql" "$root/prisma/fixtures/test_seed.sql" <<'PY'
import sqlite3, sys
out, schema, seed = sys.argv[1:4]
conn = sqlite3.connect(out)
conn.executescript(open(schema, encoding="utf-8").read())
conn.executescript(open(seed, encoding="utf-8").read())
tables = conn.execute("SELECT count(*) FROM sqlite_master WHERE type='table'").fetchone()[0]
quotes = conn.execute('SELECT count(*) FROM "StockQuote"').fetchone()[0]
conn.close()
print(f"built {out}: {tables} tables, {quotes} quotes")
PY
