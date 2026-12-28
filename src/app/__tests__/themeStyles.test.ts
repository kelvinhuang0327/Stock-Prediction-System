/** @jest-environment node */
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const GLOBALS = path.resolve(__dirname, '../globals.css');
const SRC = path.resolve(__dirname, '../..');
const TOKENS = ['background', 'foreground', 'card', 'popover', 'primary', 'secondary', 'muted', 'accent', 'destructive', 'success', 'warning', 'border', 'input', 'ring'];
const source = fs.readFileSync(GLOBALS, 'utf8');
let css = '';

// Tailwind's PostCSS plugin loads ES modules, which Jest cannot require, so a plain Node process compiles.
const COMPILE = `
  const [file] = process.argv.slice(1);
  const plugin = require('@tailwindcss/postcss')({ optimize: false });
  require('postcss')([plugin]).process(require('fs').readFileSync(file, 'utf8'), { from: file })
    .then(result => process.stdout.write(result.css));
`;

beforeAll(() => {
  css = execFileSync(process.execPath, ['-e', COMPILE, GLOBALS], { cwd: path.resolve(SRC, '..'), encoding: 'utf8', maxBuffer: 1 << 26 });
}, 60000);

const has = (className: string) => css.includes(`.${className.replace(/[^\w-]/g, char => `\\${char}`)}`);

/** Every theme colour class written in the source, e.g. `bg-primary/10`, without its variants. */
function themeClassesInSource(): string[] {
  const names = TOKENS.flatMap(token => [`${token}-foreground`, token]).join('|');
  const pattern = new RegExp(`(?<=[\\s"'\`:])(?:bg|text|border|ring|from|to|via|fill|stroke|divide)-(?:${names})(?:/\\d+)?(?=[\\s"'\`])`, 'g');
  const found = new Set<string>();
  for (const file of fs.readdirSync(SRC, { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.tsx') || file.includes('__tests__')) continue;
    for (const [name] of fs.readFileSync(path.join(SRC, file), 'utf8').matchAll(pattern)) found.add(name);
  }
  return [...found].sort();
}

describe('theme styles', () => {
  it('generates every theme colour class that the pages use', () => {
    const used = themeClassesInSource();
    expect(used.length).toBeGreaterThan(50);
    // A class used only behind a variant (hover:bg-accent) is generated with that variant.
    expect(used.filter(name => !css.includes(name.replace(/\//g, '\\/')))).toEqual([]);
  });

  it.each(['bg-card', 'bg-primary', 'text-primary', 'text-muted-foreground', 'text-success', 'text-warning', 'animate-in'])('generates %s', name => {
    expect(has(name)).toBe(true);
  });

  it('switches dark: styles with the page theme, not with the device setting', () => {
    expect(css).toContain(':is(.dark *)');
    expect(css).not.toContain('prefers-color-scheme');
  });
});

type Rgb = [number, number, number];
const tokens = (block: string): Record<string, Rgb> => Object.fromEntries(
  [...block.matchAll(/--([\w-]+):\s*([\d.]+) ([\d.]+)% ([\d.]+)%;/g)].map(([, name, h, s, l]) => [name, hslToRgb(+h, +s / 100, +l / 100)]),
);

function hslToRgb(h: number, s: number, l: number): Rgb {
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [channel(0), channel(8), channel(4)];
}

function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [a, b]
    .map(rgb => rgb.map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)))
    .map(([r, g, bl]) => 0.2126 * r + 0.7152 * g + 0.0722 * bl)
    .sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const darkAt = source.indexOf('.dark {');
const light = tokens(source.slice(source.indexOf(':root {'), darkAt));
const themes = { light, dark: { ...light, ...tokens(source.slice(darkAt, source.indexOf('@layer base', darkAt))) } };

describe.each(Object.entries(themes))('%s theme contrast', (_theme, color) => {
  it.each([
    ['foreground', 'background', 4.5],
    ['card-foreground', 'card', 4.5],
    ['popover-foreground', 'popover', 4.5],
    ['muted-foreground', 'background', 4.5],
    ['muted-foreground', 'card', 4.5],
    ['muted-foreground', 'muted', 4.3],
    ['primary', 'card', 4.5],
    ['primary-foreground', 'primary', 4.5],
    ['secondary-foreground', 'secondary', 4.5],
    ['foreground', 'accent', 4.5], // hover:bg-accent keeps the normal text colour
    ['success', 'card', 4.5],
    ['warning', 'card', 4.5],
    ['destructive', 'card', 3],
    ['destructive-foreground', 'destructive', 3],
  ])('%s on %s is readable', (text, surface, minimum) => {
    expect(contrast(color[text], color[surface])).toBeGreaterThanOrEqual(minimum);
  });
});
