/** @jest-environment node */

export {};

const mockCheck = jest.fn();
jest.mock('@/lib/services/PriceAlertService', () => ({ checkPriceAlerts: mockCheck }));

describe('GET /api/monitor/run', () => {
  it('returns the shared check result, also when nothing is active', async () => {
    const result = { checked: 0, triggered: 0, delivered: 0, undelivered: 0, skipped: 0, details: [] };
    mockCheck.mockResolvedValue(result);
    const { GET } = await import('../route');
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(result);
  });

  it('answers 500 when the check itself fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockCheck.mockRejectedValue(new Error('db down'));
    const { GET } = await import('../route');
    const response = await GET();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Monitor Failed' });
  });
});
