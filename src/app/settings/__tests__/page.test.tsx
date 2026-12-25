import { fireEvent, render, screen } from '@testing-library/react';
import SettingsPage from '../page';

const realFetch = global.fetch;
afterEach(() => { global.fetch = realFetch; });

describe('settings page: Check Prices', () => {
  it.each([
    ['everything sent', { checked: 3, triggered: 1, delivered: 1, undelivered: 0, skipped: 2 }, 'bg-green-50'],
    ['a met alert was not sent', { checked: 3, triggered: 1, delivered: 0, undelivered: 1, skipped: 0 }, 'bg-red-50'],
  ])('%s', async (_name, result, color) => {
    global.fetch = jest.fn(async (url: string) => ({
      ok: true, json: async () => (url === '/api/monitor/run' ? result : {}),
    })) as unknown as typeof fetch;
    render(<SettingsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Check Prices' }));
    const message = await screen.findByText(new RegExp(
      `Checked ${result.checked} alerts\\. Triggered: ${result.triggered}, sent: ${result.delivered}, not sent: ${result.undelivered}`,
    ));
    expect(message).toHaveClass(color);
  });
});
