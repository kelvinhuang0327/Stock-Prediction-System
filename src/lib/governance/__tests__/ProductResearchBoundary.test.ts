import { execSync } from 'child_process';
import { readFileSync } from 'fs';
import {
  auditProductResearchBoundary,
  extractImportSpecifiers,
  isResearchPath,
  resolveSpecifier,
} from '../ProductResearchBoundary';

/**
 * CI guard for docs/ARTIFACT_GOVERNANCE.md: product code under src/ must
 * not import research/experiment modules (top-level research/, gbgf/,
 * archive/, root-level *.py). Runs as an ordinary jest test, so no
 * dedicated workflow is needed.
 */

describe('resolveSpecifier', () => {
  it.each([
    ['src/lib/a.ts', '@/lib/research/Foo', 'src/lib/research/Foo'],
    ['src/lib/a.ts', './b', 'src/lib/b'],
    ['src/app/research/page.tsx', '../../lib/x', 'src/lib/x'],
    ['src/lib/deep/a.ts', '../../../research/exp', 'research/exp'],
    ['src/lib/a.ts', 'react', null],
    ['src/lib/a.ts', 'node:fs', null],
    ['src/a.ts', '../../outside', null],
  ])('%s + %s -> %s', (importer, specifier, expected) => {
    expect(resolveSpecifier(importer, specifier)).toBe(expected);
  });
});

describe('isResearchPath', () => {
  it.each([
    ['research/exp/model', true],
    ['gbgf/engine', true],
    ['archive/old', true],
    ['find_gems.py', true],
    // Product features named "research" are not research areas.
    ['src/lib/research/ExperimentRegistry', false],
    ['src/components/research/Panel', false],
    ['scripts/run-research', false],
    ['research', false],
  ])('%s -> %s', (path, expected) => {
    expect(isResearchPath(path)).toBe(expected);
  });
});

describe('extractImportSpecifiers', () => {
  it('covers static, side-effect, dynamic, and require forms', () => {
    const content = [
      "import { a } from './a';",
      "import './side-effect';",
      "export { b } from '../b';",
      "const c = await import('../../research/c');",
      "const d = require('../../../gbgf/d');",
    ].join('\n');
    expect(extractImportSpecifiers(content).sort()).toEqual(
      ['./a', './side-effect', '../b', '../../research/c', '../../../gbgf/d'].sort(),
    );
  });
});

describe('auditProductResearchBoundary', () => {
  it.each([
    ['src/lib/a.ts', "import x from '../../research/exp';", 'research/exp'],
    ['src/app/page.tsx', "import x from '../../gbgf/engine';", 'gbgf/engine'],
    ['src/lib/deep/a.ts', "const x = require('../../../archive/old');", 'archive/old'],
    ['src/lib/a.ts', "import x from '../../find_gems.py';", 'find_gems.py'],
    ['src/lib/a.ts', "const x = await import('../../research/exp');", 'research/exp'],
  ])('flags %s importing research code', (path, content, resolvedPath) => {
    const report = auditProductResearchBoundary([{ path, content }]);
    expect(report.passed).toBe(false);
    expect(report.violations).toHaveLength(1);
    expect(report.violations[0].resolvedPath).toBe(resolvedPath);
  });

  it.each([
    ['src/app/page.tsx', "import { P } from '@/components/research/Panel';"],
    ['src/lib/a.ts', "import { r } from '@/lib/research/ExperimentRegistry';"],
    ['src/app/research/page.tsx', "import { v } from '../../lib/research/View';"],
    ['src/lib/a.ts', "import React from 'react';"],
    // scripts/ is automation, not product; the policy does not bind it.
    ['scripts/run.ts', "import x from '../research/exp';"],
  ])('allows %s', (path, content) => {
    const report = auditProductResearchBoundary([{ path, content }]);
    expect(report.passed).toBe(true);
    expect(report.violations).toEqual([]);
  });
});

describe('tracked product tree', () => {
  it('src/ imports no research-area module', () => {
    const tracked = execSync('git ls-files -z -- src', {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
      .split('\0')
      .filter((f) => /\.(ts|tsx|js|jsx|mjs)$/.test(f));
    expect(tracked.length).toBeGreaterThan(500);

    const report = auditProductResearchBoundary(
      tracked.map((path) => ({ path, content: readFileSync(path, 'utf8') })),
    );
    expect(report.checkedFiles).toBe(tracked.length);
    expect(report.checkedSpecifiers).toBeGreaterThan(500);
    expect(report.violations.map((v) => v.message)).toEqual([]);
  });
});
