/** @jest-environment node */
import fs from 'fs';
import path from 'path';
import { addFrozenReplayTradingDays } from '../FrozenReplayCalendarV1';
import { addTwseTradingDays } from '../TwseTradingCalendar';

const FIXTURES = path.resolve(__dirname, '../../../../tests/fixtures/online_validation');

interface Row {
  originalAsOfDate: string;
  horizonDays?: number;
  outcomeDate?: string;
  outcomeSnapshot?: { horizonDays: number; outcomeDate: string };
}

describe('frozen replay calendar', () => {
  it.each([
    ['p0hardreset_historical_replay_corpus.jsonl', 4500],
    ['p1baseline_historical_replay_corpus.jsonl', 9900],
    ['p3active_scoring_historical_replay_corpus.jsonl', 4500],
    ['p19active_scoring_pit_replay_corpus.jsonl', 4500],
  ])('%s: all %i stored outcome dates are still reproduced', (file, count) => {
    const rows = fs.readFileSync(path.join(FIXTURES, file), 'utf8').trim().split('\n').map(l => JSON.parse(l) as Row);
    const moved = rows
      .map(row => row.outcomeSnapshot
        ? { asOf: row.originalAsOfDate, days: row.outcomeSnapshot.horizonDays, stored: row.outcomeSnapshot.outcomeDate }
        : { asOf: row.originalAsOfDate, days: row.horizonDays!, stored: row.outcomeDate! })
      .filter(({ asOf, days, stored }) => addFrozenReplayTradingDays(asOf, days) !== stored);

    expect(rows).toHaveLength(count);
    expect(moved).toEqual([]);
  });

  it.each([
    ['2026-06-01', 60],
    ['2026-09-24', 5],
    ['2026-12-31', 1],
    ['2027-02-01', 1],
  ])('from %s on it follows the official schedule (%i days)', (start, days) => {
    expect(addFrozenReplayTradingDays(start, days)).toBe(addTwseTradingDays(start, days));
  });
});
