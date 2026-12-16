#!/usr/bin/env ts-node
/**
 * audit-snapshot-provenance.ts — S9 快照溯源抽查 CLI（唯讀）。
 *
 * Usage:
 *   npm run audit:snapshot-provenance            # 掃描全部 tracked JSON
 *   npm run audit:snapshot-provenance -- --sample 30
 *
 * 分母定義見 src/lib/governance/SnapshotProvenanceAudit.ts 的
 * classifyArtifactPath（curated / fixture / other；package*.json 排除）。
 * --sample N 在每個分類內以固定步長 deterministic 抽樣（依路徑排序），
 * 供人工複核；不給 --sample 時為全量普查。
 * 輸出 JSON；exit 0 = 完成（本工具量測比例，不設門檻不擋 CI），
 * exit 2 = 用法錯誤。永遠不寫檔。
 */
import { execSync } from 'child_process';
import { readFileSync } from 'fs';
import {
  classifyArtifactPath,
  classifySnapshotProvenance,
  summarizeSnapshotProvenance,
  type SnapshotArtifactClass,
  type SnapshotProvenance,
} from '../src/lib/governance/SnapshotProvenanceAudit';

interface AuditedArtifact {
  path: string;
  artifactClass: SnapshotArtifactClass;
  parseError: boolean;
  provenance: SnapshotProvenance;
}

function deterministicSample<T>(items: readonly T[], sampleSize: number): T[] {
  if (sampleSize >= items.length) return [...items];
  const step = items.length / sampleSize;
  const picked: T[] = [];
  for (let i = 0; i < sampleSize; i += 1) {
    picked.push(items[Math.floor(i * step)]);
  }
  return picked;
}

function main(argv: string[]): number {
  const args = argv.slice(2);
  let sampleSize: number | null = null;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--sample' && args[i + 1] !== undefined) {
      sampleSize = Number(args[i + 1]);
      i += 1;
    } else {
      console.error('usage: npm run audit:snapshot-provenance [-- --sample N]');
      return 2;
    }
  }
  if (sampleSize !== null && (!Number.isInteger(sampleSize) || sampleSize <= 0)) {
    console.error('--sample must be a positive integer');
    return 2;
  }

  const tracked = execSync('git ls-files -z', {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\0')
    .filter((f) => f !== '')
    .sort();

  const audited: AuditedArtifact[] = [];
  for (const path of tracked) {
    const artifactClass = classifyArtifactPath(path);
    if (artifactClass === null) continue;
    let content: unknown = null;
    let parseError = false;
    try {
      content = JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      parseError = true;
    }
    audited.push({
      path,
      artifactClass,
      parseError,
      provenance: classifySnapshotProvenance(content),
    });
  }

  const byClass = (cls: SnapshotArtifactClass) => audited.filter((a) => a.artifactClass === cls);
  const classes: SnapshotArtifactClass[] = ['curated', 'fixture', 'other'];
  const report = {
    generatedBy: 'scripts/audit-snapshot-provenance.ts',
    mode: sampleSize === null ? 'census' : `sample-${sampleSize}-per-class`,
    denominator:
      'tracked *.json excluding package.json/package-lock.json/tsconfig.json/vercel.json',
    overall: summarizeSnapshotProvenance(audited.map((a) => a.provenance)),
    byClass: Object.fromEntries(
      classes.map((cls) => [
        cls,
        summarizeSnapshotProvenance(byClass(cls).map((a) => a.provenance)),
      ]),
    ),
    parseErrors: audited.filter((a) => a.parseError).map((a) => a.path),
    withEmbeddedCommit: audited
      .filter((a) => a.provenance.embeddedCommit !== null)
      .map((a) => ({
        path: a.path,
        commit: a.provenance.embeddedCommit,
        // 內嵌欄位存在 != 可溯源：commit 必須是本 repo 歷史中的物件。
        verifiableInRepo: (() => {
          try {
            execSync(`git cat-file -e ${a.provenance.embeddedCommit}^{commit}`, {
              stdio: 'ignore',
            });
            return true;
          } catch {
            return false;
          }
        })(),
      })),
    sample:
      sampleSize === null
        ? undefined
        : classes.flatMap((cls) =>
            deterministicSample(byClass(cls), sampleSize as number).map((a) => ({
              path: a.path,
              artifactClass: a.artifactClass,
              level: a.provenance.level,
              embeddedCommit: a.provenance.embeddedCommit,
              embeddedGeneratedAt: a.provenance.embeddedGeneratedAt,
              embeddedGenerator: a.provenance.embeddedGenerator,
            })),
          ),
  };
  console.log(JSON.stringify(report, null, 2));
  return 0;
}

process.exit(main(process.argv));
