jest.resetModules();

// Mock child_process so the test doesn't depend on runtime pylib/execution_policy.py state
jest.mock('node:child_process', () => {
  const mockStdout = JSON.stringify({
    allowed: true,
    mode: 'safe-run',
    scheduler_enabled: true,
    caller: 'ai_service',
    caller_context: 'background',
    provider: '',
    model: '',
    task_id: '',
    skip_reason: null,
    blocked_execution_count: 0,
    last_llm_call_at: null,
    state_path: '/tmp/state.json',
    event_log_path: '/tmp/events.jsonl',
    ok: true,
  });
  // Node's util.promisify checks for this custom symbol on execFile
  const customKey = Symbol.for('nodejs.util.promisify.custom');
  const mockExecFile = Object.assign(
    jest.fn((_cmd: string, _args: string[], _opts: unknown, cb?: (err: null, out: string, errOut: string) => void) => {
      if (typeof cb === 'function') cb(null, mockStdout, '');
    }),
    { [customKey]: jest.fn().mockResolvedValue({ stdout: mockStdout, stderr: '' }) },
  );
  return { execFile: mockExecFile };
});

import { execFile } from 'node:child_process';
import {
  evaluateExecutionPolicy,
  getPolicySkipMessage,
  recordLlmExecution,
} from '../../src/lib/agent-orchestrator/llmExecutionPolicy';

test('evaluateExecutionPolicy parses python JSON output', async () => {
  const res = await evaluateExecutionPolicy({ caller: 'ai_service' });
  expect(res).toHaveProperty('allowed', true);
  expect(res).toHaveProperty('mode', 'safe-run');
  expect(res).toHaveProperty('caller', 'ai_service');
});

test('getPolicySkipMessage returns expected messages', () => {
  expect(getPolicySkipMessage(null)).toBe('SCHEDULER_DISABLED — skip execution');
  expect(getPolicySkipMessage('GLOBAL_HARD_OFF')).toBe('GLOBAL_HARD_OFF — skip execution');
  expect(getPolicySkipMessage('SAFE_RUN_BLOCK')).toBe('SAFE_RUN_BLOCK — skip execution');
});

// recordLlmExecution also uses the same execFile mock; ensure it returns parsed output shape
test('recordLlmExecution returns ok field', async () => {
  const res = await recordLlmExecution({ caller: 'ai_service' });
  expect(res).toHaveProperty('ok');
});

// The policy script lives in the pylib package; it must be spawned as a module
// from the repo root (tests/test_pylib_imports.py runs the same command for real).
test('spawns the policy as `python3 -m pylib.execution_policy` from cwd', async () => {
  const promisified = (execFile as unknown as Record<symbol, jest.Mock>)[Symbol.for('nodejs.util.promisify.custom')];
  promisified.mockClear();
  await evaluateExecutionPolicy({ caller: 'ai_service' });
  const [cmd, args, opts] = promisified.mock.calls[0];
  expect(cmd).toBe('python3');
  expect(args.slice(0, 5)).toEqual(['-m', 'pylib.execution_policy', 'evaluate', '--project-root', process.cwd()]);
  expect(opts).toEqual({ cwd: process.cwd() });
});
