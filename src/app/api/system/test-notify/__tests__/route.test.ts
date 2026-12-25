/** @jest-environment node */

export {};

const mockCreateLog = jest.fn().mockResolvedValue({ id: 1 });
jest.mock('@/lib/prisma', () => ({ prisma: { notificationDeliveryLog: { create: mockCreateLog } } }));

const NOTIFY_ENV = ['NOTIFY_WEBHOOK_URL', 'NOTIFY_EMAIL_TO', 'LINE_CHANNEL_ACCESS_TOKEN', 'LINE_TO_USER_ID'];
const realEnv = process.env;
const realFetch = global.fetch;
const fetchMock = jest.fn();

describe('POST /api/system/test-notify', () => {
  beforeEach(() => {
    process.env = { ...realEnv };
    for (const key of NOTIFY_ENV) delete process.env[key];
    fetchMock.mockReset();
    global.fetch = fetchMock;
  });
  afterAll(() => {
    process.env = realEnv;
    global.fetch = realFetch;
  });

  it.each([
    ['unset', undefined],
    ['set to an empty string, as docker-compose does for a missing variable', ''],
  ])('does not claim success when every channel variable is %s', async (_name, value) => {
    if (value !== undefined) for (const key of NOTIFY_ENV) process.env[key] = value;
    const { POST } = await import('../route');
    const response = await POST();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ success: false, message: 'Notification failed: 尚未設定任何通知管道' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [200, 200, { success: true, message: 'Notification sent' }],
    [401, 500, { success: false, message: 'Notification failed: line_text: LINE API 401: bad token' }],
  ])('LINE answers %i: responds %i', async (lineStatus, status, body) => {
    process.env.LINE_CHANNEL_ACCESS_TOKEN = 'tok';
    process.env.LINE_TO_USER_ID = 'U1';
    fetchMock.mockResolvedValue({
      ok: lineStatus === 200, status: lineStatus, text: async () => JSON.stringify({ message: 'bad token' }),
    });
    const { POST } = await import('../route');
    const response = await POST();
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(body);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
