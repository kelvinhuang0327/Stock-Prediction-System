/**
 * @jest-environment node
 *
 * react-hooks/set-state-in-effect flags a state setter called directly in an effect body,
 * but not one reached through a function the effect calls (`load()` that starts with
 * `setLoading(true)`, a `useCallback`, an async helper before its first `await`). This scan
 * follows those calls, so the whole class stays fixed: an effect sets state only from a
 * callback (promise, timer, subscription). Start `loading` as true, set it in the event
 * handler that changes the request, adjust it while rendering when a prop changes, or read
 * an external value with useSyncExternalStore.
 */
import fs from 'fs';
import path from 'path';
import ts from 'typescript';

const EFFECT_HOOKS = new Set(['useEffect', 'useLayoutEffect', 'useInsertionEffect']);
const STATE_HOOKS = new Set(['useState', 'useReducer']);
const FUNCTION_HOOKS = new Set(['useCallback', 'useEffectEvent']);
// Callbacks these run before returning, so a setter inside them runs synchronously too.
const SYNC_CALLBACK_METHODS = new Set(['forEach', 'map', 'flatMap', 'filter', 'reduce', 'some', 'every', 'find', 'findIndex', 'sort']);

type FunctionNode = ts.ArrowFunction | ts.FunctionExpression | ts.FunctionDeclaration;
interface Scope { setters: Set<string>; functions: Map<string, FunctionNode> }
interface SyncSetState { line: number; setter: string; via: string[] }

const isFunction = (node: ts.Node): node is FunctionNode =>
  ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node);

function hookName(callee: ts.Expression): string | null {
  if (ts.isIdentifier(callee)) return callee.text;
  if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && callee.expression.text === 'React') {
    return callee.name.text;
  }
  return null;
}

/** Setters and named functions declared directly in a function (not in nested functions). */
function scopeOf(owner: FunctionNode): Scope {
  const scope: Scope = { setters: new Set(), functions: new Map() };
  const visit = (node: ts.Node): void => {
    if (node !== owner && isFunction(node)) {
      if (ts.isFunctionDeclaration(node) && node.name) scope.functions.set(node.name.text, node);
      return;
    }
    if (ts.isVariableDeclaration(node) && node.initializer) {
      const init = node.initializer;
      if (isFunction(init) && ts.isIdentifier(node.name)) scope.functions.set(node.name.text, init);
      if (ts.isCallExpression(init)) {
        const hook = hookName(init.expression);
        const setter = ts.isArrayBindingPattern(node.name) ? node.name.elements[1] : undefined;
        if (hook && STATE_HOOKS.has(hook) && setter && ts.isBindingElement(setter) && ts.isIdentifier(setter.name)) {
          scope.setters.add(setter.name.text);
        }
        const callback = init.arguments[0];
        if (hook && FUNCTION_HOOKS.has(hook) && callback && isFunction(callback) && ts.isIdentifier(node.name)) {
          scope.functions.set(node.name.text, callback);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(owner);
  return scope;
}

function isAsync(fn: FunctionNode): boolean {
  return !!fn.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword);
}

/** Start of the first `await` in an async function: code from there on runs after the effect. */
function firstAwait(fn: FunctionNode): number {
  let first = Infinity;
  const visit = (node: ts.Node): void => {
    if (node !== fn && isFunction(node)) return;
    if (ts.isAwaitExpression(node) || (ts.isForOfStatement(node) && node.awaitModifier)) {
      first = Math.min(first, node.getStart());
    }
    ts.forEachChild(node, visit);
  };
  if (isAsync(fn) && fn.body) visit(fn.body);
  return first;
}

/** Setter calls that run synchronously when `fn` is called, following local function calls. */
function syncSetterCalls(
  fn: FunctionNode, outer: Scope[], source: ts.SourceFile, seen: Set<ts.Node>, via: string[],
): SyncSetState[] {
  if (seen.has(fn) || !fn.body) return [];
  seen.add(fn);
  const scopes = [scopeOf(fn), ...outer];
  const asyncFrom = firstAwait(fn);
  const lineOf = (node: ts.Node) => source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  const found: SyncSetState[] = [];

  const visit = (node: ts.Node): void => {
    if (node.getStart() >= asyncFrom) return;
    if (isFunction(node)) {
      // A nested function runs now only as an IIFE or a synchronous array callback.
      const parent = ts.isParenthesizedExpression(node.parent) ? node.parent.parent : node.parent;
      if (ts.isCallExpression(parent)) {
        const calledNow = parent.expression === node || parent.expression === node.parent;
        const callee = parent.expression;
        const syncCallback = ts.isPropertyAccessExpression(callee) && SYNC_CALLBACK_METHODS.has(callee.name.text);
        if (calledNow || syncCallback) {
          found.push(...syncSetterCalls(node, scopes, source, seen, [...via, `function@${lineOf(node)}`]));
        }
      }
      return;
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const name = node.expression.text;
      if (scopes.some((scope) => scope.setters.has(name))) {
        found.push({ line: lineOf(node), setter: name, via });
      } else {
        // A called function sees the scope it was declared in and every scope around that.
        const declaredIn = scopes.findIndex((scope) => scope.functions.has(name));
        const target = declaredIn >= 0 ? scopes[declaredIn].functions.get(name) : undefined;
        if (target) {
          found.push(...syncSetterCalls(target, scopes.slice(declaredIn), source, seen, [...via, `${name}()@${lineOf(node)}`]));
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(fn.body);
  return found;
}

/** Effects in one file whose body sets state synchronously, directly or through a local function. */
function findSyncSetStateInEffects(fileName: string, text: string): SyncSetState[] {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true,
    fileName.endsWith('.tsx') || fileName.endsWith('.jsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: SyncSetState[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && EFFECT_HOOKS.has(hookName(node.expression) ?? '')) {
      const owners: FunctionNode[] = [];
      for (let parent = node.parent; parent; parent = parent.parent) if (isFunction(parent)) owners.push(parent);
      const scopes = owners.map(scopeOf);
      const arg = node.arguments[0];
      const effect = arg && ts.isIdentifier(arg)
        ? scopes.find((scope) => scope.functions.has(arg.text))?.functions.get(arg.text)
        : arg && isFunction(arg) ? arg : undefined;
      if (effect) found.push(...syncSetterCalls(effect, scopes, source, new Set(), []));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const component = (body: string) => `
  import React, { useCallback, useEffect, useState } from 'react';
  export function Panel({ id }: { id: string }) {
    const [loading, setLoading] = useState(true);
    const [, dispatch] = React.useReducer((n: number) => n + 1, 0);
    ${body}
    return null;
  }
`;

describe('findSyncSetStateInEffects', () => {
  it.each<[string, string, string[]]>([
    ['direct call in the effect body', `useEffect(() => { setLoading(true); }, []);`, ['setLoading']],
    ['expression-bodied effect', `useEffect(() => setLoading(false), []);`, ['setLoading']],
    ['React.useLayoutEffect and a reducer dispatch', `React.useLayoutEffect(() => { dispatch(); }, []);`, ['dispatch']],
    ['inline async function before its first await',
      `useEffect(() => { const load = async () => { setLoading(true); await fetch(id); setLoading(false); }; void load(); }, [id]);`,
      ['setLoading']],
    ['inline function declaration', `useEffect(() => { function run() { setLoading(true); } run(); }, []);`, ['setLoading']],
    ['useCallback called from the effect',
      `const load = useCallback(async () => { setLoading(true); await fetch(id); }, [id]); useEffect(() => { load(); }, [load]);`,
      ['setLoading']],
    ['effect passed by name', `const sync = () => setLoading(true); useEffect(sync, []);`, ['setLoading']],
    ['chain of local functions', `useEffect(() => { const a = () => b(); const b = () => setLoading(true); a(); }, []);`, ['setLoading']],
    ['IIFE', `useEffect(() => { (async () => { setLoading(true); await fetch(id); })(); }, [id]);`, ['setLoading']],
    ['synchronous array callback', `useEffect(() => { [1].forEach(() => setLoading(true)); }, []);`, ['setLoading']],
    ['setter after the first await', `useEffect(() => { const load = async () => { await fetch(id); setLoading(false); }; load(); }, [id]);`, []],
    ['setter in promise callbacks',
      `useEffect(() => { fetch(id).then(() => setLoading(false)).finally(() => setLoading(false)); }, [id]);`, []],
    ['setter in a subscription or timer',
      `useEffect(() => { const on = () => setLoading(false); window.addEventListener('x', on); const t = setTimeout(() => setLoading(true)); return () => { clearTimeout(t); window.removeEventListener('x', on); }; }, []);`,
      []],
    ['local function defined but not called', `useEffect(() => { const reset = () => setLoading(true); return reset; }, []);`, []],
    ['setter adjusted while rendering, outside any effect',
      `const [seen, setSeen] = useState(id); if (seen !== id) { setSeen(id); setLoading(true); } useEffect(() => { fetch(id); }, [id]);`, []],
  ])('%s', (_name, body, setters) => {
    expect(findSyncSetStateInEffects('Panel.tsx', component(body)).map((hit) => hit.setter)).toEqual(setters);
  });
});

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(full);
    return /\.(tsx?|jsx?)$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [full] : [];
  });
}

describe('effects in src/', () => {
  it('set state only from callbacks, never synchronously in the effect body', () => {
    const root = path.resolve(__dirname, '../..');
    const offenders = sourceFiles(root).flatMap((file) => {
      const text = fs.readFileSync(file, 'utf8');
      if (!/use(Layout|Insertion)?Effect\b/.test(text)) return [];
      return findSyncSetStateInEffects(file, text).map(({ line, setter, via }) =>
        `${path.relative(root, file)}:${line} ${setter}()${via.length ? ` via ${via.join(' -> ')}` : ''}`);
    });
    expect(offenders).toEqual([]);
  });
});
