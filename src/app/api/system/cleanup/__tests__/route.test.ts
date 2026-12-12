/** @jest-environment node */

import { NextRequest } from 'next/server';

const mockRunAll = jest.fn();
const mockConstructor = jest.fn();

jest.mock('@/lib/data/DataRetentionService', () => ({
    DEFAULT_RETENTION_POLICY: {
        dailyMarketSnapshot: 90,
        dailyCandidateSnapshot: 60,
        dailyWatchlistSnapshot: 60,
        portfolioImpactSnapshot: 180,
        notificationDeliveryLog: 90,
    },
    MIN_RETENTION_DAYS: 30,
    DataRetentionService: jest.fn().mockImplementation((options: unknown) => {
        mockConstructor(options);
        return { runAll: mockRunAll };
    }),
}));

import { GET } from '../route';

const get = (query: string) => GET(new NextRequest(`http://localhost/api/system/cleanup?${query}`));

describe('GET /api/system/cleanup', () => {
    beforeEach(() => {
        mockRunAll.mockReset().mockResolvedValue({ tables: [] });
        mockConstructor.mockReset();
    });

    it.each(['marketDays=abc', 'logDays=1.5', 'retentionDays=-10', 'candidateDays=0'])(
        '%s 回 422，且不會執行清理',
        async (query) => {
            const response = await get(`dryRun=false&${query}`);
            expect(response.status).toBe(422);
            expect(mockConstructor).not.toHaveBeenCalled();
        },
    );

    it('合法天數照常套用，全域天數仍至少 30 天', async () => {
        const response = await get('retentionDays=10&marketDays=45');
        expect(response.status).toBe(200);
        expect(mockConstructor).toHaveBeenCalledWith({
            dryRun: true,
            policy: {
                dailyMarketSnapshot: 45,
                dailyCandidateSnapshot: 30,
                dailyWatchlistSnapshot: 30,
                portfolioImpactSnapshot: 30,
                notificationDeliveryLog: 30,
            },
        });
    });
});
