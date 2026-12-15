import { render, screen } from '@testing-library/react';
import SectorDetailPage from '../page';

const mockUseParams = jest.fn();
const mockGetSectors = jest.fn();
const mockGetStocksBySector = jest.fn();

jest.mock('next/navigation', () => ({ useParams: () => mockUseParams() }));
jest.mock('@/lib/stockService.client', () => ({
  stockService: {
    getSectors: () => mockGetSectors(),
    getStocksBySector: (id: string) => mockGetStocksBySector(id),
  },
}));
jest.mock('@/lib/mockData', () => ({
  SECTORS: [{ id: 'semi', name: '半導體', changePercent: 1.5 }],
}));

const stock = (symbol: string, changePercent: number) => ({
  symbol, name: `Stock ${symbol}`, price: 100, change: changePercent, changePercent, volume: 1000,
});

describe('SectorDetailPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetSectors.mockResolvedValue([
      { name: '半導體', changePercent: 2, relativeStrength: 60, momentum: 1, volume: 5000, stockCount: 2 },
    ]);
    mockGetStocksBySector.mockResolvedValue([stock('2330', 1), stock('2303', -1)]);
  });

  it.each<[string, string, string]>([
    ['a sector found in the live list', 'semi', '半導體'],
    ['a static sector missing from the live list', 'semi', '半導體'],
    ['an unknown sector', 'nope', '找不到該類股'],
  ])('shows loading on mount, then %s', async (name, id, settledText) => {
    if (name.includes('missing')) mockGetSectors.mockResolvedValue([]);
    mockUseParams.mockReturnValue({ id });
    render(<SectorDetailPage />);

    expect(screen.getByText('載入類股資料中…')).toBeInTheDocument();
    expect(await screen.findByText(settledText)).toBeInTheDocument();
    expect(mockGetStocksBySector).toHaveBeenCalledWith(id);
  });

  it.each<[string, string, boolean]>([
    ['a new sector id shows loading at once and loads it', 'other', true],
    ['the same sector id keeps the page and does not reload', 'semi', false],
  ])('%s', async (_name, nextId, reloads) => {
    mockUseParams.mockReturnValue({ id: 'semi' });
    const view = render(<SectorDetailPage />);
    expect(await screen.findByText('2 檔股票')).toBeInTheDocument();

    mockGetStocksBySector.mockReturnValue(new Promise(() => undefined));
    mockUseParams.mockReturnValue({ id: nextId });
    view.rerender(<SectorDetailPage />);

    expect(screen.queryByText('載入類股資料中…') !== null).toBe(reloads);
    expect(mockGetStocksBySector).toHaveBeenCalledTimes(reloads ? 2 : 1);
  });
});
