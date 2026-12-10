#!/usr/bin/env ts-node
/**
 * audit-point-in-time.ts — standalone PIT / data-leakage audit CLI.
 *
 * Usage:
 *   npm run audit:pit -- <records.json>
 *   npm run audit:pit -- -            # read JSON from stdin
 *
 * Input: a JSON array of prediction records (or {"records": [...]} /
 * {"predictions": [...]}), each shaped as:
 *   { "id": "...", "symbol": "2330",
 *     "predictionTime": "2026-05-11T09:00:00+08:00",
 *     "features": [{ "name": "close",
 *                    "availableAt": "2026-05-08T13:30:00+08:00" }] }
 *
 * Prints the audit report as JSON. Exit codes: 0 = PIT clean,
 * 1 = violations found, 2 = usage / unreadable input.
 * Read-only: never writes to the input file or any database.
 * See docs/POINT_IN_TIME_AUDIT.md.
 */
import { readFileSync } from 'fs';
import {
  auditPointInTime,
  parsePitAuditInput,
} from '../src/lib/backtest/PointInTimeAudit';

function main(argv: string[]): number {
  const path = argv[2];
  if (!path) {
    console.error('usage: npm run audit:pit -- <records.json | ->');
    return 2;
  }

  let raw: string;
  try {
    raw = readFileSync(path === '-' ? 0 : path, 'utf8');
  } catch (error) {
    console.error(`cannot read input: ${(error as Error).message}`);
    return 2;
  }

  let records;
  try {
    records = parsePitAuditInput(JSON.parse(raw));
  } catch (error) {
    console.error(`invalid input: ${(error as Error).message}`);
    return 2;
  }

  const report = auditPointInTime(records);
  console.log(JSON.stringify(report, null, 2));
  return report.passed ? 0 : 1;
}

process.exit(main(process.argv));
