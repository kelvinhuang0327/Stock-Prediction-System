#!/usr/bin/env bash
# Build a SQLite database from prisma/migrations and load the test seed.
#   scripts/ci/build-test-db.sh prisma/dev.test.db
# CI uses this instead of a committed database; run it locally the same way.
# It fails if prisma/schema.prisma has changes that no migration covers:
# after editing the schema, run `npx prisma migrate dev --name <change>`.
set -euo pipefail

out="${1:?usage: build-test-db.sh OUT_DB}"
root="$(cd "$(dirname "$0")/../.." && pwd)"
case "$out" in /*) abs="$out" ;; *) abs="$PWD/$out" ;; esac
rm -f "$abs" "$abs-wal" "$abs-shm" "$abs-journal"

cd "$root"
export DATABASE_URL="file:$abs"
npx prisma migrate deploy
if ! npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code > /dev/null; then
  echo "prisma/schema.prisma has changes that no migration covers." >&2
  npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma >&2 || true
  echo "Run: npx prisma migrate dev --name <change>" >&2
  exit 1
fi

python3 - "$abs" "$root/prisma/fixtures/test_seed.sql" <<'PY'
import sqlite3, sys
out, seed = sys.argv[1:3]
conn = sqlite3.connect(out)
conn.executescript(open(seed, encoding="utf-8").read())
tables = conn.execute("SELECT count(*) FROM sqlite_master WHERE type='table'").fetchone()[0]
quotes = conn.execute('SELECT count(*) FROM "StockQuote"').fetchone()[0]
conn.close()
print(f"built {out}: {tables} tables, {quotes} quotes")
PY
