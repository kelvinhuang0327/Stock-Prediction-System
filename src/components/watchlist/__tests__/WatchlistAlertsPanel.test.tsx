import { fireEvent, render, screen } from '@testing-library/react';
import { WatchlistAlertsPanel } from '../WatchlistAlertsPanel';
import type { PriceAlert } from '../PriceAlertDialog';

const alert = (over: Partial<PriceAlert> = {}): PriceAlert => ({
  id: 5, symbol: '2330', type: 'above', value: 1000, enabled: true, ...over,
});

describe('WatchlistAlertsPanel', () => {
  it.each([
    ['above', '價格高於 1000'],
    ['below', '價格低於 1000'],
    ['change_up', '漲幅超過 1000%'],
    ['change_down', '跌幅超過 1000%'],
  ] as const)('labels a %s alert', (type, label) => {
    render(<WatchlistAlertsPanel alerts={[alert({ type })]} onDelete={jest.fn()} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('says so when an alert was never checked', () => {
    render(<WatchlistAlertsPanel alerts={[alert()]} onDelete={jest.fn()} />);
    expect(screen.getByText('上次檢查：尚未檢查')).toBeInTheDocument();
    expect(screen.queryByText(/上次送出失敗/)).not.toBeInTheDocument();
  });

  it('shows the last check in Taipei time, its outcome, and why the last send failed', () => {
    render(<WatchlistAlertsPanel alerts={[alert({
      lastCheckedAt: '2026-12-24T07:00:00.000Z',
      lastCheckNote: '條件達成，但通知沒有送出，下次檢查會再試',
      lastDeliveryError: 'line_text: LINE API 401: Authentication failed',
    })]} onDelete={jest.fn()} />);
    expect(screen.getByText(/上次檢查：2026\/12\/24.*15:00:00 · 條件達成，但通知沒有送出/)).toBeInTheDocument();
    expect(screen.getByText('上次送出失敗：line_text: LINE API 401: Authentication failed')).toBeInTheDocument();
  });

  it('deletes by id and renders nothing without alerts', () => {
    const onDelete = jest.fn();
    const { container, rerender } = render(<WatchlistAlertsPanel alerts={[alert()]} onDelete={onDelete} />);
    fireEvent.click(screen.getByRole('button'));
    expect(onDelete).toHaveBeenCalledWith(5);
    rerender(<WatchlistAlertsPanel alerts={[]} onDelete={onDelete} />);
    expect(container).toBeEmptyDOMElement();
  });
});
