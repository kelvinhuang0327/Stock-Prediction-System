/**
 * @jest-environment node
 *
 * Table-driven create/read/update/delete check for every Prisma model,
 * through the same client factory the app uses (better-sqlite3 adapter,
 * unixepoch-ms timestamps). The database is built from prisma/migrations,
 * as scripts/ci/build-test-db.sh does, in a temp file, so the run needs no
 * prior setup and leaves the working tree untouched.
 *
 * The table is the schema itself: one row per `model` block, so a new model
 * is covered without editing this file.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Prisma, type PrismaClient } from '@prisma/client';
import { createPrismaClient } from '../prismaClientFactory.cjs';

type Scalar = 'String' | 'Int' | 'Float' | 'Boolean' | 'DateTime';
type Row = Record<string, unknown>;

interface Column {
  name: string;
  type: Scalar;
  required: boolean;
  hasDbDefault: boolean;
  pk: boolean;
  autoIncrement: boolean;
}

interface ForeignKey {
  column: string;
  table: string;
  to: string;
}

interface ModelInfo {
  name: string;
  delegate: string;
  columns: Column[];
  fks: ForeignKey[];
  pk: Column;
}

const root = path.resolve(__dirname, '../../..');
const schemaModels = [...fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8')
  .matchAll(/^model\s+(\w+)\s*\{/gm)].map((m) => m[1]);
const dmmfModels = Prisma.dmmf.datamodel.models;

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-crud-'));
const dbFile = path.join(tmpDir, 'crud.db');
let prisma: PrismaClient;
const models = new Map<string, ModelInfo>();
let seq = 0;

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const delegateOf = (m: ModelInfo) => (prisma as any)[m.delegate];

function valueFor(col: Column): unknown {
  seq += 1;
  switch (col.type) {
    case 'String': return `${col.name}-${seq}`;
    case 'Int': return seq;
    case 'Float': return seq + 0.25;
    case 'Boolean': return seq % 2 === 0;
    case 'DateTime': return new Date(Date.UTC(2026, 0, 1) + seq * 60_000);
  }
}

function changedValue(col: Column, old: unknown): unknown {
  switch (col.type) {
    case 'String': return `${String(old)}-updated`;
    case 'Int': return Number(old) + 1000;
    case 'Float': return Number(old) + 1000.5;
    case 'Boolean': return !old;
    case 'DateTime': return new Date((old as Date).getTime() + 86_400_000);
  }
}

// Creates one row of `model`, creating any required parent rows first.
async function createRow(model: ModelInfo): Promise<Row> {
  const data: Row = {};
  for (const fk of model.fks) {
    const col = model.columns.find((c) => c.name === fk.column)!;
    if (!col.required) continue;
    const parent = await createRow(models.get(fk.table)!);
    data[fk.column] = parent[fk.to];
  }
  for (const col of model.columns) {
    if (col.name in data || col.autoIncrement) continue;
    if (col.required && !col.hasDbDefault) data[col.name] = valueFor(col);
  }
  return delegateOf(model).create({ data });
}

function updatableColumn(model: ModelInfo): Column {
  const fkCols = new Set(model.fks.map((f) => f.column));
  const candidates = model.columns.filter((c) => !c.pk && !fkCols.has(c.name) && c.name !== 'updatedAt');
  const order: Scalar[] = ['String', 'Int', 'Float', 'Boolean', 'DateTime'];
  candidates.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  if (!candidates.length) throw new Error(`${model.name} has no updatable column`);
  return candidates[0];
}

beforeAll(async () => {
  process.env.DATABASE_URL = `file:${dbFile}`;
  prisma = createPrismaClient();
  const migrationsDir = path.join(root, 'prisma/migrations');
  for (const dir of fs.readdirSync(migrationsDir).filter((d) => /^\d/.test(d)).sort()) {
    const sql = fs.readFileSync(path.join(migrationsDir, dir, 'migration.sql'), 'utf8')
      .split('\n').filter((line) => !line.trim().startsWith('--')).join('\n');
    for (const stmt of sql.split(/;\s*(?:\n|$)/).map((s) => s.trim()).filter(Boolean)) {
      await prisma.$executeRawUnsafe(stmt);
    }
  }

  for (const m of dmmfModels) {
    const table = m.dbName ?? m.name;
    const info = await prisma.$queryRawUnsafe<
      { name: string; notnull: number | bigint; dflt_value: string | null; pk: number | bigint }[]
    >(`PRAGMA table_info("${table}")`);
    const fkRows = await prisma.$queryRawUnsafe<{ from: string; table: string; to: string }[]>(
      `PRAGMA foreign_key_list("${table}")`,
    );
    const ddl = await prisma.$queryRawUnsafe<{ sql: string }[]>(
      `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = '${table}'`,
    );
    const columns: Column[] = m.fields.filter((f) => f.kind !== 'object').map((f) => {
      const c = info.find((i) => i.name === f.name);
      if (!c) throw new Error(`${m.name}.${f.name} has no column in the migrated database`);
      const pk = Number(c.pk) > 0;
      return {
        name: f.name,
        type: f.type as Scalar,
        required: Number(c.notnull) === 1 || pk,
        hasDbDefault: c.dflt_value !== null,
        pk,
        autoIncrement: pk && /AUTOINCREMENT/i.test(ddl[0]?.sql ?? ''),
      };
    });
    const pk = columns.find((c) => c.pk);
    if (!pk) throw new Error(`${m.name} has no single-column primary key`);
    models.set(table, {
      name: m.name,
      delegate: lowerFirst(m.name),
      columns,
      fks: fkRows.map((r) => ({ column: r.from, table: r.table, to: r.to })),
      pk,
    });
  }
});

afterAll(async () => {
  await prisma?.$disconnect();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('the client knows every model in prisma/schema.prisma', () => {
  expect(dmmfModels.map((m) => m.name).sort()).toEqual([...schemaModels].sort());
  expect(schemaModels.length).toBeGreaterThan(0);
});

describe.each(schemaModels.map((name) => [name]))('%s', (name) => {
  test('create, read, update and delete round-trip', async () => {
    const model = [...models.values()].find((m) => m.name === name)!;
    const delegate = delegateOf(model);
    const where = (row: Row) => ({ [model.pk.name]: row[model.pk.name] });

    const created = await createRow(model);
    expect(created[model.pk.name]).toBeDefined();

    const read = await delegate.findUnique({ where: where(created) });
    expect(read).toEqual(created);

    const col = updatableColumn(model);
    const next = changedValue(col, created[col.name] ?? valueFor(col));
    const updated = await delegate.update({ where: where(created), data: { [col.name]: next } });
    expect(updated[col.name]).toEqual(next);
    expect(await delegate.findUnique({ where: where(created) })).toEqual(updated);

    const countBefore = await delegate.count();
    await delegate.delete({ where: where(created) });
    expect(await delegate.findUnique({ where: where(created) })).toBeNull();
    expect(await delegate.count()).toBe(countBefore - 1);
  });
});
