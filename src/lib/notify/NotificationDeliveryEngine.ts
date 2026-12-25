/**
 * NotificationDeliveryEngine
 *
 * The only code path that sends notifications. deliverAlerts() takes a DailyAlertsResult and
 * deliverMessage() a free-form message; both format via NotificationPayloadAdapter,
 * dispatch to configured providers, and write NotificationDeliveryLog.
 *
 * Design principles:
 * - Providers are pluggable; adding a new channel requires only a new provider class
 * - Formatting logic stays in NotificationPayloadAdapter, NOT here
 * - All failures are logged; none are silently swallowed
 * - Degraded mode: missing config → status "skipped"; provider error → status "failed"
 * - Never fabricates a "success" when delivery was not attempted
 */

import { prisma } from '@/lib/prisma';
import type { DailyAlertsResult } from './DailyAlertEngine';
import {
  formatAsPlainText,
  formatAsMarkdown,
  formatAsStructured,
  formatMessageAsPlainText,
  formatMessageAsMarkdown,
  formatMessageAsStructured,
  type NotificationMessage,
} from './NotificationPayloadAdapter';

// ─── Provider Interface ───────────────────────────────────────────

export interface DeliveryResult {
  success: boolean;
  statusCode?: number;
  error?: string;
  responseBody?: string;
  /** false when another attempt cannot change the result (e.g. a rejected token) */
  retryable?: boolean;
}

export interface DeliveryProvider {
  readonly channel: string;
  readonly payloadType: 'structured' | 'markdown' | 'plainText';
  /** Returns null if provider is not configured (will be logged as "skipped") */
  readonly target: string | null;
  send(payload: string): Promise<DeliveryResult>;
}

// ─── Webhook Provider ─────────────────────────────────────────────

export class WebhookDeliveryProvider implements DeliveryProvider {
  readonly channel = 'webhook';
  readonly payloadType = 'structured' as const;
  readonly target: string | null;

  private headers: Record<string, string>;
  private timeoutMs: number;

  constructor(options?: { url?: string; headers?: Record<string, string>; timeoutMs?: number }) {
    this.target = options?.url ?? (process.env.NOTIFY_WEBHOOK_URL || null);
    this.headers = options?.headers ?? this.defaultHeaders();
    this.timeoutMs = options?.timeoutMs ?? 10_000;
  }

  private defaultHeaders(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    const secret = process.env.NOTIFY_WEBHOOK_SECRET;
    if (secret) h['X-Notify-Secret'] = secret;
    return h;
  }

  async send(payload: string): Promise<DeliveryResult> {
    if (!this.target) {
      return { success: false, error: 'NOTIFY_WEBHOOK_URL not configured' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(this.target, {
        method: 'POST',
        headers: this.headers,
        body: payload,
        signal: controller.signal,
      });

      clearTimeout(timer);
      const body = await res.text().catch(() => '');

      if (!res.ok) {
        return { success: false, statusCode: res.status, error: `HTTP ${res.status}`, responseBody: body.slice(0, 500) };
      }
      return { success: true, statusCode: res.status, responseBody: body.slice(0, 200) };
    } catch (err) {
      clearTimeout(timer);
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  }
}

// ─── Email Provider ───────────────────────────────────────────────
// Re-export NodemailerEmailProvider as EmailDeliveryProvider so that
// all existing callers (API routes, tests) continue to work unchanged.

export { NodemailerEmailProvider as EmailDeliveryProvider } from './EmailProvider';
import { NodemailerEmailProvider as EmailDeliveryProvider } from './EmailProvider';

// ─── LINE Provider ────────────────────────────────────────────────

export { LineMessagingProvider as LineTextDeliveryProvider } from './LineProvider';
import { LineMessagingProvider as LineTextDeliveryProvider } from './LineProvider';

// ─── Delivery Engine ──────────────────────────────────────────────

export interface DeliveryEngineOptions {
  providers?: DeliveryProvider[];
  maxRetries?: number;
  retryDelayMs?: number;
  /** If true, send even when alerts array is empty (sends summary-only) */
  sendWhenEmpty?: boolean;
  /** Min alerts required before sending; ignored when sendWhenEmpty=true */
  minAlerts?: number;
}

export interface ChannelDeliveryReport {
  channel: string;
  target: string;
  payloadType: string;
  status: 'success' | 'failed' | 'skipped';
  retryCount: number;
  error?: string;
  logId?: number;
}

export interface DeliveryEngineResult {
  reportDate: string;
  alertCount: number;
  channels: ChannelDeliveryReport[];
  skippedReason?: string;
  generatedAt: string;
}

function countDeliverableAlerts(result: DailyAlertsResult): number {
  const autonomousAlertCount = result.autonomousAlerts?.shouldAttach
    ? result.autonomousAlerts.alerts.length
    : 0;
  return result.alerts.length + autonomousAlertCount;
}

type PayloadType = DeliveryProvider['payloadType'];

/** What one delivery sends and logs, independent of where the content came from. */
interface Dispatch {
  reportDate: string;
  alertCount: number;
  metadata: Record<string, unknown>;
  buildPayload: (type: PayloadType) => string;
}

export async function deliverAlerts(
  alertsResult: DailyAlertsResult,
  options?: DeliveryEngineOptions,
): Promise<DeliveryEngineResult> {
  const sendWhenEmpty = options?.sendWhenEmpty ?? false;
  const minAlerts = options?.minAlerts ?? 0;
  const alertCount = countDeliverableAlerts(alertsResult);

  // Skip delivery if no alerts and not forced
  if (!sendWhenEmpty && alertCount < minAlerts) {
    return {
      reportDate: alertsResult.reportDate,
      alertCount,
      channels: [],
      skippedReason: `Alert count ${alertCount} below minimum threshold ${minAlerts}`,
      generatedAt: new Date().toISOString(),
    };
  }

  return dispatchToChannels(
    {
      reportDate: alertsResult.reportDate,
      alertCount,
      metadata: {
        overallSeverity: alertsResult.overallSeverity,
        comparisonAvailable: alertsResult.comparisonAvailable,
        summarySnippet: alertsResult.summary.slice(0, 100),
      },
      buildPayload: (type) => {
        if (type === 'structured') return JSON.stringify(formatAsStructured(alertsResult));
        if (type === 'markdown') return formatAsMarkdown(alertsResult).body;
        return formatAsPlainText(alertsResult).text;
      },
    },
    options,
  );
}

/** Sends a free-form message (price alerts, watchdog, briefing, test) to every configured channel. */
export async function deliverMessage(
  message: NotificationMessage,
  options?: Pick<DeliveryEngineOptions, 'providers' | 'maxRetries' | 'retryDelayMs'>,
): Promise<DeliveryEngineResult> {
  return dispatchToChannels(
    {
      reportDate: message.reportDate,
      alertCount: message.alertCount ?? 1,
      metadata: {
        kind: message.kind,
        overallSeverity: message.severity ?? 'info',
        summarySnippet: message.title.slice(0, 100),
        ...message.metadata,
      },
      buildPayload: (type) => {
        if (type === 'structured') return JSON.stringify(formatMessageAsStructured(message));
        if (type === 'markdown') return formatMessageAsMarkdown(message);
        return formatMessageAsPlainText(message);
      },
    },
    options,
  );
}

/** True when at least one channel confirmed the send; "skipped" never counts. */
export function wasDelivered(result: DeliveryEngineResult): boolean {
  return result.channels.some(c => c.status === 'success');
}

/** One-line reason why no channel succeeded, or null when one did. */
export function describeDeliveryFailure(result: DeliveryEngineResult): string | null {
  if (wasDelivered(result)) return null;
  const failed = result.channels.filter(c => c.status === 'failed');
  if (failed.length === 0) return '尚未設定任何通知管道';
  return failed.map(c => `${c.channel}: ${c.error ?? 'unknown error'}`).join('；');
}

async function dispatchToChannels(
  dispatch: Dispatch,
  options?: DeliveryEngineOptions,
): Promise<DeliveryEngineResult> {
  const maxRetries = options?.maxRetries ?? 2;
  const retryDelayMs = options?.retryDelayMs ?? 2_000;
  const providers = options?.providers ?? buildDefaultProviders();
  const channels: ChannelDeliveryReport[] = [];

  for (const provider of providers) {
    const report = await sendThroughProvider(provider, dispatch, maxRetries, retryDelayMs);
    channels.push(report);
    const logEntry = await writeDeliveryLog(dispatch, report);
    if (logEntry) report.logId = logEntry.id;
  }

  return {
    reportDate: dispatch.reportDate,
    alertCount: dispatch.alertCount,
    channels,
    generatedAt: new Date().toISOString(),
  };
}

async function sendThroughProvider(
  provider: DeliveryProvider,
  dispatch: Dispatch,
  maxRetries: number,
  retryDelayMs: number,
): Promise<ChannelDeliveryReport> {
  const base = { channel: provider.channel, payloadType: provider.payloadType };

  if (provider.target === null) {
    return {
      ...base,
      target: 'unconfigured',
      status: 'skipped',
      retryCount: 0,
      error: `Channel not configured (env var missing)`,
    };
  }

  let payload: string;
  try {
    payload = dispatch.buildPayload(provider.payloadType);
  } catch (fmtErr) {
    return {
      ...base,
      target: provider.target,
      status: 'failed',
      retryCount: 0,
      error: `Payload format error: ${fmtErr instanceof Error ? fmtErr.message : String(fmtErr)}`,
    };
  }

  let lastResult: DeliveryResult = { success: false, error: 'No attempt made' };
  let attempt = 0;
  while (attempt <= maxRetries) {
    lastResult = await provider.send(payload);
    if (lastResult.success || lastResult.retryable === false) break;
    attempt++;
    if (attempt <= maxRetries) await sleep(retryDelayMs * attempt);
  }

  return {
    ...base,
    target: provider.target,
    status: lastResult.success ? 'success' : 'failed',
    retryCount: attempt,
    error: lastResult.success ? undefined : lastResult.error,
  };
}

// ─── Log Writer ───────────────────────────────────────────────────

async function writeDeliveryLog(dispatch: Dispatch, report: ChannelDeliveryReport) {
  try {
    return await prisma.notificationDeliveryLog.create({
      data: {
        channel: report.channel,
        target: report.target,
        payloadType: report.payloadType,
        status: report.status,
        errorMessage: report.error ?? null,
        retryCount: report.retryCount,
        alertCount: dispatch.alertCount,
        reportDate: dispatch.reportDate,
        metadata: JSON.stringify(dispatch.metadata),
      },
    });
  } catch (dbErr) {
    // Log write failure must not crash delivery engine
    console.error('[DeliveryEngine] Failed to write delivery log:', dbErr);
    return null;
  }
}

// ─── Helpers ──────────────────────────────────────────────────────

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/** Returns default providers based on env config (for external use) */
export function buildDefaultProviders(): DeliveryProvider[] {
  return [
    new WebhookDeliveryProvider(),
    new EmailDeliveryProvider(),
    new LineTextDeliveryProvider(),
  ];
}
