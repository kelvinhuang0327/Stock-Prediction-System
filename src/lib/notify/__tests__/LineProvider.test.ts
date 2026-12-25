/** @jest-environment node */
import { LineMessagingProvider, getLineConfigStatus } from '../LineProvider';

const fetchMock = jest.fn();
const realFetch = global.fetch;
const realEnv = process.env;
const USER_ID = 'U1234567890';

const answer = (status: number, body: unknown = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
});
const sentRequest = (call: number) => {
  const [url, init] = fetchMock.mock.calls[call] as [string, { method: string; headers: Record<string, string>; body: string }];
  return { url, method: init.method, headers: init.headers, body: JSON.parse(init.body) };
};

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock;
  process.env = { ...realEnv };
  delete process.env.LINE_CHANNEL_ACCESS_TOKEN;
  delete process.env.LINE_TO_USER_ID;
});
afterAll(() => {
  global.fetch = realFetch;
  process.env = realEnv;
});

describe('configuration', () => {
  it.each([
    ['nothing', undefined, undefined, ['LINE_CHANNEL_ACCESS_TOKEN', 'LINE_TO_USER_ID']],
    ['only the token', 'tok', undefined, ['LINE_TO_USER_ID']],
    ['only the recipient', undefined, USER_ID, ['LINE_CHANNEL_ACCESS_TOKEN']],
    ['empty strings', '', ' ', ['LINE_CHANNEL_ACCESS_TOKEN', 'LINE_TO_USER_ID']],
  ])('%s set: not configured and never calls LINE', async (_name, token, to, missing) => {
    if (token !== undefined) process.env.LINE_CHANNEL_ACCESS_TOKEN = token;
    if (to !== undefined) process.env.LINE_TO_USER_ID = to;

    expect(getLineConfigStatus()).toEqual({ configured: false, targetMasked: null, missing });
    const provider = new LineMessagingProvider();
    expect(provider.target).toBeNull();
    expect(await provider.send('hi')).toMatchObject({ success: false, retryable: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('exposes only a masked recipient as target, never the token', () => {
    process.env.LINE_CHANNEL_ACCESS_TOKEN = 'secret-token';
    process.env.LINE_TO_USER_ID = USER_ID;
    expect(getLineConfigStatus()).toEqual({ configured: true, targetMasked: 'U123***', missing: [] });
    expect(new LineMessagingProvider().target).toBe('U123***');
  });
});

describe('push message', () => {
  const create = () => new LineMessagingProvider({ token: 'tok', to: USER_ID });

  it('posts the Messaging API push format', async () => {
    fetchMock.mockResolvedValue(answer(200, { sentMessages: [{ id: '1' }] }));

    expect(await create().send('到價提醒')).toEqual({ success: true, statusCode: 200 });

    expect(sentRequest(0)).toEqual({
      url: 'https://api.line.me/v2/bot/message/push',
      method: 'POST',
      headers: {
        Authorization: 'Bearer tok',
        'Content-Type': 'application/json',
        'X-Line-Retry-Key': expect.stringMatching(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/),
      },
      body: { to: USER_ID, messages: [{ type: 'text', text: '到價提醒' }] },
    });
  });

  it.each([
    [400, { message: 'The property, to, is invalid' }, 'LINE API 400: The property, to, is invalid', false],
    [401, { message: 'Authentication failed' }, 'LINE API 401: Authentication failed', false],
    [429, { message: 'You have reached your monthly limit.' }, 'LINE API 429: You have reached your monthly limit.', false],
    [500, 'upstream error', 'LINE API 500', true],
  ])('HTTP %i is a failure with LINE\'s own reason', async (status, body, error, retryable) => {
    fetchMock.mockResolvedValue(answer(status, body));
    expect(await create().send('hi')).toMatchObject({ success: false, statusCode: status, error, retryable });
  });

  it('retries with the same key, and counts 409 (already accepted) as sent', async () => {
    fetchMock.mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce(answer(409, { message: 'already accepted' }));
    const provider = create();

    expect(await provider.send('hi')).toEqual({ success: false, error: 'timeout' });
    expect(await provider.send('hi')).toEqual({ success: true, statusCode: 409 });

    expect(sentRequest(1).headers['X-Line-Retry-Key']).toBe(sentRequest(0).headers['X-Line-Retry-Key']);
  });

  it('uses a new key for the next message', async () => {
    fetchMock.mockResolvedValue(answer(200));
    const provider = create();
    await provider.send('hi');
    await provider.send('hi');
    expect(sentRequest(1).headers['X-Line-Retry-Key']).not.toBe(sentRequest(0).headers['X-Line-Retry-Key']);
  });

  it('cuts text at the LINE limit without splitting an emoji', async () => {
    fetchMock.mockResolvedValue(answer(200));
    await create().send('x' + '🚀'.repeat(3000));
    const text = sentRequest(0).body.messages[0].text as string;
    expect(text.length).toBeLessThanOrEqual(5000);
    expect(text).toMatch(/🚀\n…（內容過長，已截斷）$/u);
  });
});
