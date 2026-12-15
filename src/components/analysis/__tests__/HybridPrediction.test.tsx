import { render, screen } from '@testing-library/react';
import { HybridPrediction } from '../HybridPrediction';

const prediction = (signal: string) => ({
  signal,
  technicalScore: 70,
  newsScore: 60,
  totalScore: 66,
  factors: { techFactors: 'trend up', newsAnalysis: 'neutral news' },
});

function respond(body: unknown, ok = true) {
  return Promise.resolve({ ok, json: async () => body } as Response);
}

describe('HybridPrediction', () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; });

  it.each<[string, () => Promise<Response>, string]>([
    ['a prediction', () => respond(prediction('BUY')), '建議：BUY'],
    ['a failed request', () => respond({}, false), 'Failed to fetch prediction'],
    ['a rejected request without an Error', () => Promise.reject('offline'), 'Failed to fetch prediction'],
  ])('shows loading on mount, then %s', async (_name, first, settledText) => {
    global.fetch = jest.fn(first) as jest.Mock;
    const { container } = render(<HybridPrediction symbol="2330" />);

    expect(container.querySelector('.animate-pulse')).toBeInTheDocument();
    expect(await screen.findByText(settledText)).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledWith('/api/predictions/2330');
  });

  it.each<[string, string, boolean]>([
    ['a new symbol clears the error and shows loading at once', '2317', true],
    ['an empty symbol keeps the settled state and does not fetch', '', false],
    ['the same symbol keeps the settled state and does not fetch', '2330', false],
  ])('%s', async (_name, nextSymbol, reloads) => {
    global.fetch = jest.fn(() => respond({}, false)) as jest.Mock;
    const view = render(<HybridPrediction symbol="2330" />);
    expect(await screen.findByText('Failed to fetch prediction')).toBeInTheDocument();

    (global.fetch as jest.Mock).mockImplementation(() => new Promise(() => undefined));
    view.rerender(<HybridPrediction symbol={nextSymbol} />);

    expect(view.container.querySelector('.animate-pulse') !== null).toBe(reloads);
    expect(screen.queryByText('Failed to fetch prediction') === null).toBe(reloads);
    expect(global.fetch).toHaveBeenCalledTimes(reloads ? 2 : 1);
  });
});
