import { buildAutonomousDataSnapshot } from '../AutonomousDataLayer';

// The test owns its data: no dependency on whatever rows a local or CI database holds.
type Fixture = {
  quoteDate: string | null;
  revenue: { year: number; month: number } | null;
  eventAt: Date | null;
  rows: number;
};

const store: { f: Fixture } = { f: { quoteDate: null, revenue: null, eventAt: null, rows: 0 } };

jest.mock('../../prisma', () => {
  const groupBy = () => Promise.resolve(Array.from({ length: store.f.rows }, (_, i) => ({ stockId: i })));
  const count = () => Promise.resolve(store.f.rows);
  return {
    prisma: {
      stock: { count },
      stockQuote: {
        findFirst: () => Promise.resolve(store.f.quoteDate ? { date: store.f.quoteDate } : null),
        groupBy,
        count,
      },
      marketIndex: { findFirst: () => Promise.resolve(null) },
      monthlyRevenue: { findFirst: () => Promise.resolve(store.f.revenue), groupBy, count },
      financialReport: { findFirst: () => Promise.resolve(null), groupBy: () => Promise.resolve([]), count: () => Promise.resolve(0) },
      newsEvent: {
        findFirst: () => Promise.resolve(store.f.eventAt ? { publishedAt: store.f.eventAt } : null),
        count,
      },
    },
  };
});

const today = new Date();
const isoToday = today.toISOString().slice(0, 10);

describe('AutonomousDataLayer', () => {
  it.each([
    {
      name: 'seeded, fresh data',
      f: { quoteDate: isoToday, revenue: { year: today.getUTCFullYear(), month: today.getUTCMonth() + 1 }, eventAt: today, rows: 60 },
      timestamps: true,
      coverage: ['full', 'limited'],
    },
    {
      name: 'empty database',
      f: { quoteDate: null, revenue: null, eventAt: null, rows: 0 },
      timestamps: false,
      coverage: ['insufficient'],
    },
  ])('builds a three-layer snapshot: $name', async ({ f, timestamps, coverage }) => {
    store.f = f;
    const snapshot = await buildAutonomousDataSnapshot();

    expect(snapshot.generatedAt).toBeTruthy();
    expect(snapshot.statuses.map((s) => s.key).sort()).toEqual(['events', 'fundamental', 'technical']);
    for (const s of snapshot.statuses) {
      expect(Boolean(s.latestTimestamp)).toBe(timestamps);
    }
    expect(coverage).toContain(snapshot.overallCoverage);
    if (!timestamps) expect(snapshot.limitations.length).toBeGreaterThan(0);
  });
});
