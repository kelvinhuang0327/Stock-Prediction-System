/**
 * LineProvider.ts
 *
 * LINE Messaging API (push message) provider for NotificationDeliveryEngine.
 * LINE Notify was shut down on 2025-03-31 and its tokens do not work here.
 *
 * Configuration (environment variables, both required):
 *   LINE_CHANNEL_ACCESS_TOKEN — channel access token of a Messaging API channel
 *   LINE_TO_USER_ID           — user ID that receives the message (starts with "U")
 *
 * Contract (https://developers.line.biz/en/reference/messaging-api/#send-push-message):
 *   POST /v2/bot/message/push, Bearer token, body { to, messages: [{ type, text }] }.
 *   A retry carries the same X-Line-Retry-Key, so a request LINE already accepted
 *   answers 409 instead of sending twice. Other 4xx answers never change on retry.
 */

import { randomUUID } from 'node:crypto';
import type { DeliveryProvider, DeliveryResult } from './NotificationDeliveryEngine';

const LINE_PUSH_URL = 'https://api.line.me/v2/bot/message/push';
const MAX_TEXT_LENGTH = 5000;
const TRUNCATED_SUFFIX = '\n…（內容過長，已截斷）';

export interface LineConfigStatus {
  configured: boolean;
  /** Masked recipient; null until both variables are set. Safe to log and display. */
  targetMasked: string | null;
  /** Names of the variables that are still missing. */
  missing: string[];
}

function readLineConfig() {
  return {
    token: process.env.LINE_CHANNEL_ACCESS_TOKEN?.trim() || null,
    to: process.env.LINE_TO_USER_ID?.trim() || null,
  };
}

function maskUserId(id: string): string {
  return `${id.slice(0, 4)}***`;
}

export function getLineConfigStatus(): LineConfigStatus {
  const { token, to } = readLineConfig();
  const missing = [
    ...(token ? [] : ['LINE_CHANNEL_ACCESS_TOKEN']),
    ...(to ? [] : ['LINE_TO_USER_ID']),
  ];
  return {
    configured: missing.length === 0,
    targetMasked: token && to ? maskUserId(to) : null,
    missing,
  };
}

function fitText(text: string): string {
  if (text.length <= MAX_TEXT_LENGTH) return text;
  const cut = text
    .slice(0, MAX_TEXT_LENGTH - TRUNCATED_SUFFIX.length)
    .replace(/[\uD800-\uDBFF]$/, ''); // never leave half an emoji
  return cut + TRUNCATED_SUFFIX;
}

function describeError(status: number, body: string): string {
  let detail = '';
  try {
    detail = (JSON.parse(body) as { message?: string }).message ?? '';
  } catch {
    // Not JSON: the status code is all we can report.
  }
  return detail ? `LINE API ${status}: ${detail.slice(0, 200)}` : `LINE API ${status}`;
}

export class LineMessagingProvider implements DeliveryProvider {
  readonly channel = 'line_text';
  readonly payloadType = 'plainText' as const;
  /** Masked: the engine writes this value to NotificationDeliveryLog. */
  readonly target: string | null;

  private readonly token: string | null;
  private readonly to: string | null;
  private readonly timeoutMs: number;
  private pending: { payload: string; retryKey: string } | null = null;

  constructor(options?: { token?: string; to?: string; timeoutMs?: number }) {
    const env = readLineConfig();
    this.token = options?.token ?? env.token;
    this.to = options?.to ?? env.to;
    this.target = this.token && this.to ? maskUserId(this.to) : null;
    this.timeoutMs = options?.timeoutMs ?? 10_000;
  }

  async send(payload: string): Promise<DeliveryResult> {
    if (!this.token || !this.to) {
      return {
        success: false,
        retryable: false,
        error: 'LINE_CHANNEL_ACCESS_TOKEN and LINE_TO_USER_ID must both be configured',
      };
    }

    if (this.pending?.payload !== payload) {
      this.pending = { payload, retryKey: randomUUID() };
    }

    try {
      const res = await fetch(LINE_PUSH_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'application/json',
          'X-Line-Retry-Key': this.pending.retryKey,
        },
        body: JSON.stringify({ to: this.to, messages: [{ type: 'text', text: fitText(payload) }] }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      const body = await res.text().catch(() => '');

      // 409: LINE accepted an earlier attempt with this key, so the message is on its way.
      if (res.ok || res.status === 409) {
        this.pending = null;
        return { success: true, statusCode: res.status };
      }
      return {
        success: false,
        retryable: res.status >= 500,
        statusCode: res.status,
        error: describeError(res.status, body),
        responseBody: body.slice(0, 300),
      };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}
