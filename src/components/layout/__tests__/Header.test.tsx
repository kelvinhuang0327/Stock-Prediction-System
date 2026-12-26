import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Header } from '../Header';

let pathname = '/';
jest.mock('next/navigation', () => ({ usePathname: () => pathname }));

const menu = () => screen.queryByRole('navigation', { name: '主選單' });
const toggle = () => screen.getByRole('button', { name: /選單$/ });
const linksOf = (element: HTMLElement) => within(element).getAllByRole('link')
  .map(link => [link.textContent, link.getAttribute('href')]);

beforeEach(() => {
  pathname = '/';
  // jsdom cannot navigate; next/link is not under test here.
  document.addEventListener('click', event => event.preventDefault(), { once: true });
});

describe('Header mobile menu', () => {
  it('opens and closes with the button, and says so to assistive technology', async () => {
    render(<Header />);
    expect(menu()).not.toBeInTheDocument();
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle());
    expect(menu()).toBeInTheDocument();
    expect(toggle()).toHaveAccessibleName('關閉選單');
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(toggle()).toHaveAttribute('aria-controls', menu()!.id);
    await userEvent.click(toggle());
    expect(menu()).not.toBeInTheDocument();
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  });

  it('has the same links in the same order as the desktop navigation, and marks the current page', async () => {
    pathname = '/watchlist';
    render(<Header />);
    // Closed: the only named links in the header are the logo and the desktop navigation.
    const desktop = linksOf(screen.getAllByRole('navigation')[0]);
    expect(desktop).toHaveLength(15);
    await userEvent.click(toggle());
    expect(linksOf(menu()!)).toEqual(desktop);
    const current = within(menu()!).getAllByRole('link').filter(link => link.hasAttribute('aria-current'));
    expect(current.map(link => link.textContent)).toEqual(['自選股']);
  });

  it('works with the keyboard: Enter opens, Tab reaches the first link, Escape closes and returns focus', async () => {
    render(<Header />);
    toggle().focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.tab();
    expect(within(menu()!).getAllByRole('link')[0]).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(menu()).not.toBeInTheDocument();
    expect(toggle()).toHaveFocus();
  });

  it('closes when Tab leaves it, and when something outside is tapped', async () => {
    render(<Header />);
    await userEvent.click(toggle());
    within(menu()!).getAllByRole('link').at(-1)!.focus();
    await userEvent.tab();
    expect(screen.getByRole('searchbox')).toHaveFocus();
    expect(menu()).not.toBeInTheDocument();

    await userEvent.click(toggle());
    await userEvent.click(document.body);
    expect(menu()).not.toBeInTheDocument();
  });

  it('closes when a link is chosen, also the link of the current page', async () => {
    render(<Header />);
    await userEvent.click(toggle());
    await userEvent.click(within(menu()!).getByRole('link', { name: '總覽' }));
    expect(menu()).not.toBeInTheDocument();
    expect(toggle()).toHaveFocus();
  });

  it('closes when the page changes in another way, and stays closed when the old page returns', async () => {
    const { rerender } = render(<Header />);
    await userEvent.click(toggle());
    for (const next of ['/signals', '/']) {
      pathname = next;
      rerender(<Header />);
      expect(menu()).not.toBeInTheDocument();
    }
  });
});
