/**
 * ProductResearchBoundary.ts — executable check for the product/research
 * boundary in docs/ARTIFACT_GOVERNANCE.md:
 *
 *   "Root-level *.py, research/, gbgf/, archive/ are research /
 *    experiments ... product code must not silently depend on them."
 *
 * Product code is everything under src/. This module scans the import
 * specifiers in product source files (static import/export ... from,
 * side-effect imports, dynamic import(), and require()) and flags any
 * specifier that resolves into a research area:
 *
 *   - top-level research/, gbgf/, archive/ directories
 *   - a root-level *.py file
 *
 * Note the deliberate non-goal: src/lib/research/ and
 * src/components/research/ are product features that happen to be named
 * "research"; importing them from src/ is fine and is not flagged. Only
 * escaping src/ into the top-level research areas is a violation.
 *
 * Pure and read-only: callers supply { path, content } pairs (the tracked
 * tree test feeds it every tracked src/ file, which is how this guard
 * runs in CI without a dedicated workflow).
 */

export interface SourceFile {
  /** Repository-relative path, e.g. "src/lib/backtest/Foo.ts". */
  path: string;
  content: string;
}

export interface BoundaryViolation {
  /** Product file containing the import. */
  path: string;
  /** Import specifier exactly as written. */
  specifier: string;
  /** Repository-relative path the specifier resolves to. */
  resolvedPath: string;
  message: string;
}

export interface BoundaryReport {
  passed: boolean;
  checkedFiles: number;
  checkedSpecifiers: number;
  violations: BoundaryViolation[];
}

/** Top-level directories that are research/experiments, not product. */
export const RESEARCH_DIRECTORIES = ['research', 'gbgf', 'archive'] as const;

// Static: import ... from 'x' / export ... from 'x' / import 'x'
// Dynamic: import('x')   CommonJS: require('x')
const SPECIFIER_PATTERNS: readonly RegExp[] = [
  /\b(?:import|export)\s+(?:[^'";]*?\sfrom\s*)?['"]([^'"]+)['"]/g,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
];

/** Extracts every module specifier written in a source file. */
export function extractImportSpecifiers(content: string): string[] {
  const specifiers: string[] = [];
  for (const pattern of SPECIFIER_PATTERNS) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(content)) !== null) {
      specifiers.push(match[1]);
    }
  }
  return specifiers;
}

/**
 * Resolves a specifier to a repository-relative path, or null when it
 * cannot point inside this repository (bare package names, node: URLs).
 * "@/..." is the tsconfig alias for src/...; "./" and "../" resolve
 * against the importing file's directory.
 */
export function resolveSpecifier(
  importerPath: string,
  specifier: string,
): string | null {
  let joined: string;
  if (specifier.startsWith('@/')) {
    joined = `src/${specifier.slice(2)}`;
  } else if (specifier.startsWith('./') || specifier.startsWith('../')) {
    const dir = importerPath.split('/').slice(0, -1).join('/');
    joined = dir === '' ? specifier : `${dir}/${specifier}`;
  } else {
    return null;
  }

  const segments: string[] = [];
  for (const segment of joined.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (segments.length === 0) return null; // escapes the repository
      segments.pop();
    } else {
      segments.push(segment);
    }
  }
  return segments.join('/');
}

/** True when a resolved repo-relative path is in a research area. */
export function isResearchPath(resolvedPath: string): boolean {
  const segments = resolvedPath.split('/');
  if (
    segments.length > 1 &&
    (RESEARCH_DIRECTORIES as readonly string[]).includes(segments[0])
  ) {
    return true;
  }
  // Root-level Python is research by policy, wherever it is imported from.
  return segments.length === 1 && segments[0].endsWith('.py');
}

/**
 * Audits product source files for imports into research areas. Files
 * outside src/ are ignored (scripts/ may legitimately read research
 * outputs; the policy binds product code only).
 */
export function auditProductResearchBoundary(
  files: readonly SourceFile[],
): BoundaryReport {
  const violations: BoundaryViolation[] = [];
  let checkedFiles = 0;
  let checkedSpecifiers = 0;

  for (const file of files) {
    if (!file.path.startsWith('src/')) continue;
    checkedFiles += 1;
    for (const specifier of extractImportSpecifiers(file.content)) {
      const resolvedPath = resolveSpecifier(file.path, specifier);
      if (resolvedPath === null) continue;
      checkedSpecifiers += 1;
      if (isResearchPath(resolvedPath)) {
        violations.push({
          path: file.path,
          specifier,
          resolvedPath,
          message:
            `"${file.path}" imports "${specifier}" (${resolvedPath}), ` +
            'which is research/experiment code. Product code under src/ ' +
            'must not depend on research/, gbgf/, archive/, or root-level ' +
            '*.py (docs/ARTIFACT_GOVERNANCE.md); promote the needed logic ' +
            'into src/lib/ with tests instead.',
        });
      }
    }
  }

  return {
    passed: violations.length === 0,
    checkedFiles,
    checkedSpecifiers,
    violations,
  };
}
