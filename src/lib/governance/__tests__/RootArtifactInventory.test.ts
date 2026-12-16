import { execSync } from 'child_process';
import { readFileSync } from 'fs';

/**
 * Keeps docs/ROOT_ARTIFACT_INVENTORY.md complete: every tracked file in
 * the repository root must be classified there, and every inventoried
 * file must still exist. Adding a root-level file without classifying
 * it fails CI instead of silently accumulating unclassified artifacts.
 * This test never deletes or moves anything.
 */
describe('root artifact inventory', () => {
  it('classifies every tracked root file, with no stale entries', () => {
    const rootTracked = execSync('git ls-files -z', {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
      .split('\0')
      .filter((f) => f !== '' && !f.includes('/'))
      .sort();
    expect(rootTracked.length).toBeGreaterThan(20);

    const inventory = readFileSync('docs/ROOT_ARTIFACT_INVENTORY.md', 'utf8');
    // Inventory rows are table lines whose first cell is a backticked name.
    const inventoried = [
      ...inventory.matchAll(/^\| `([^`]+)` \|/gm),
    ].map((m) => m[1]);

    const missing = rootTracked.filter((f) => !inventoried.includes(f));
    const stale = inventoried.filter((f) => !rootTracked.includes(f));
    expect({ missing, stale }).toEqual({ missing: [], stale: [] });
  });
});
