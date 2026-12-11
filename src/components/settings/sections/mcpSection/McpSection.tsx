'use client';

import { useEffect, useState } from 'react';
import { MCP_MESSAGES } from '@/components/mcp/messages';
import { useMessages } from '@/i18n/language';
import { clientLabel } from '@/mcp/clientNames';
import { CLIENT_IDS, CLIENT_NAMES, connectStep, osOf, type ConnectStep, type Os } from '@/mcp/connect';
import { ONE_CLICK, refusalOf, rowOf, type RowAction, type RowText } from '@/mcp/oneClick';
import { useMcpStatus, type McpStatus } from '@/mcp/status';
import {
  mcpClients,
  mcpConnect,
  mcpDisconnect,
  type McpClientStatus,
  type McpConnectRefusal,
  type OneClickClient,
} from '@/platform/mcp';
import { MCP_SETTINGS } from '@/settings/mcp';
import { useSettings } from '@/settings/store';
import type { SettingsSectionProps } from '@/settings/sections';

/**
 * Settings → AI → Your AI app (k-0759; a part of the AI tab since k-0765): the "Let my AI app
 * use Econ Studio" switch with its state beside it, and, while on, one row per AI app: Connect
 * writes our entry into its config file (phase 3, u-ql9k), with the entry to paste by hand
 * beside it. Claude Code is a command to run. While off: what turning it on gives, nothing more.
 */

type Messages = ReturnType<typeof useMessages<typeof MCP_MESSAGES>>;

function currentOs(): Os {
  if (typeof navigator === 'undefined') return 'mac';
  return osOf(`${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`);
}

/**
 * The switch's state comes first: on but not running is "starting" or the reason, never "Off",
 * which read as the switch having turned itself off (u-fs32).
 */
export function statusLine(status: McpStatus, m: Messages, enabled: boolean): string {
  if (status.problem === 'otherWindow') return m.otherWindow;
  if (status.problem === 'failed') return m.failed;
  if (!enabled) return m.statusOff;
  if (!status.running) return m.statusStarting;
  if (!status.clients.length) return m.statusWaiting;
  return m.statusConnected([...new Set(status.clients.map((c) => clientLabel(c.name)))].join(', '));
}

function CopyButton({ text }: { text: string }) {
  const m = useMessages(MCP_MESSAGES);
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => undefined);
  };
  return (
    <button type="button" onClick={copy} className={SMALL_BUTTON}>
      {copied ? m.copied : m.copy}
    </button>
  );
}

const SMALL_BUTTON =
  'rounded-md border border-line px-2 py-0.5 text-xs text-ink hover:bg-surface-hover disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

function Snippet({ text }: { text: string }) {
  return (
    <pre className="mt-1.5 overflow-x-auto whitespace-pre rounded-md bg-surface-hover p-2 font-mono text-[11px] leading-snug text-ink">
      {text}
    </pre>
  );
}

function Step({ step }: { step: ConnectStep }) {
  const m = useMessages(MCP_MESSAGES);
  return (
    <li className="rounded-lg border border-line bg-surface p-3">
      <div className="flex items-center gap-2">
        <span className="text-sm font-medium text-ink">{CLIENT_NAMES[step.client]}</span>
        <span className="ml-auto">
          <CopyButton text={step.snippet} />
        </span>
      </div>
      <p className="mt-1 text-[11px] text-ink-muted">{step.file ? m.fileAt(step.file) : m.runLabel}</p>
      <Snippet text={step.snippet} />
    </li>
  );
}

const ROW_TEXT: Record<RowText, (m: Messages) => string> = {
  notInstalled: (m) => m.rowNotInstalled,
  absent: (m) => m.rowAbsent,
  connected: (m) => m.rowConnected,
  other: (m) => m.rowOther,
  otherGone: (m) => m.rowOtherGone,
  unreadable: (m) => m.rowUnreadable,
};

export function refusalText(refusal: McpConnectRefusal, m: Messages): string {
  switch (refusal.code) {
    case 'notInstalled':
      return m.rowNotInstalled;
    case 'unreadable':
      return m.rowUnreadable;
    case 'appLocation':
      return m.refusedLocation;
    case 'io':
      return m.refusedIo(refusal.message);
  }
}

export interface OneClickProps {
  clients?: readonly McpClientStatus[];
  busy?: OneClickClient;
  refusals?: Partial<Record<OneClickClient, McpConnectRefusal>>;
  onAction?: (client: OneClickClient, action: Exclude<RowAction, 'none'>) => void;
}

function OneClickRow({
  step,
  status,
  busy,
  refusal,
  onAction,
}: {
  step: ConnectStep;
  status?: McpClientStatus;
  busy: boolean;
  refusal?: McpConnectRefusal;
  onAction: (action: Exclude<RowAction, 'none'>) => void;
}) {
  const m = useMessages(MCP_MESSAGES);
  const row = rowOf(status);
  const label = { connect: m.connectButton, update: m.updateButton, disconnect: m.disconnect };
  const ok = row.text === 'connected';
  return (
    <li className="rounded-lg border border-line bg-surface p-3" data-mcp-client={step.client}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-ink">{CLIENT_NAMES[step.client]}</span>
        <span className="ml-auto flex gap-1.5">
          {row.action !== 'none' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onAction(row.action as Exclude<RowAction, 'none'>)}
              className={
                row.action === 'disconnect'
                  ? SMALL_BUTTON
                  : 'rounded-md bg-accent px-2.5 py-0.5 text-xs font-medium text-on-accent hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
              }
            >
              {busy ? m.working : label[row.action]}
            </button>
          )}
          {row.canDisconnect && (
            <button type="button" disabled={busy} onClick={() => onAction('disconnect')} className={SMALL_BUTTON}>
              {m.disconnect}
            </button>
          )}
        </span>
      </div>
      <p className={`mt-1 text-xs ${ok ? 'text-ink' : 'text-ink-muted'}`}>{ROW_TEXT[row.text](m)}</p>
      {refusal && (
        <p role="alert" className="mt-1 text-xs text-danger-ink">
          {refusalText(refusal, m)}
        </p>
      )}
      {status && status.state !== 'notInstalled' && (
        <p className="mt-1 text-[11px] text-ink-muted">
          <span className="block break-all">{m.fileAt(status.file)}</span>
          <span className="block">{m.backupNote(`${status.file.split(/[\\/]/).pop()}.econ-studio.bak`)}</span>
        </p>
      )}
      <details className="mt-1.5">
        <summary className="cursor-pointer text-[11px] text-ink-muted hover:text-ink">{m.byHand}</summary>
        <div className="mt-1 flex items-center gap-2">
          <span className="text-[11px] text-ink-muted">{step.file ? m.fileAt(step.file) : m.runLabel}</span>
          <span className="ml-auto">
            <CopyButton text={step.snippet} />
          </span>
        </div>
        <Snippet text={step.snippet} />
      </details>
    </li>
  );
}

/** Each app's state from Rust, and Connect / Update / Disconnect with what refused. */
function useOneClick(binary: string | undefined): OneClickProps {
  const [clients, setClients] = useState<McpClientStatus[]>();
  const [busy, setBusy] = useState<OneClickClient>();
  const [refusals, setRefusals] = useState<Partial<Record<OneClickClient, McpConnectRefusal>>>({});
  useEffect(() => {
    if (!binary) return;
    let live = true;
    mcpClients()
      .then((list) => live && setClients(list))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [binary]);
  const onAction = (client: OneClickClient, action: Exclude<RowAction, 'none'>) => {
    setBusy(client);
    setRefusals((r) => ({ ...r, [client]: undefined }));
    (action === 'disconnect' ? mcpDisconnect(client) : mcpConnect(client))
      .then((next) => setClients((list) => list?.map((c) => (c.client === client ? next : c))))
      .catch((error: unknown) => setRefusals((r) => ({ ...r, [client]: refusalOf(error) })))
      .finally(() => setBusy(undefined));
  };
  return { clients, busy, refusals, onAction };
}

export default function McpSection({ env }: Pick<SettingsSectionProps, 'env'>) {
  const [{ enabled }, update] = useSettings(MCP_SETTINGS);
  const status = useMcpStatus();
  const oneClick = useOneClick(status.binary);
  return (
    <McpSectionView
      desktop={env.desktop}
      enabled={enabled}
      onEnabled={(next) => update({ enabled: next })}
      status={status}
      {...oneClick}
    />
  );
}

export function McpSectionView({
  desktop,
  enabled,
  onEnabled,
  status,
  clients,
  busy,
  refusals,
  onAction,
}: {
  desktop: boolean;
  enabled: boolean;
  onEnabled: (next: boolean) => void;
  status: McpStatus;
} & OneClickProps) {
  const m = useMessages(MCP_MESSAGES);
  const os = currentOs();
  if (!desktop) return <p className="text-sm text-ink-muted">{m.desktopOnly}</p>;
  // A problem is a sentence of its own under the switch; the short states sit beside it.
  const problem = status.problem !== undefined;
  const line = statusLine(status, m, enabled);
  return (
    <div className="space-y-5">
      <div>
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            role="switch"
            checked={enabled}
            onChange={(e) => onEnabled(e.target.checked)}
            className="peer sr-only"
          />
          <span
            aria-hidden
            className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-150 ease-out-soft peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-surface ${
              enabled ? 'bg-accent' : 'bg-line-strong'
            }`}
          >
            <span
              className={`absolute left-0.5 size-4 rounded-full bg-surface shadow-sm transition-transform duration-150 ease-out-soft ${
                enabled ? 'translate-x-4' : ''
              }`}
            />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <span className="text-sm font-medium text-ink">{m.enable}</span>
              {!problem && (
                <span role="status" className={`text-xs ${enabled && status.clients.length ? 'text-ink' : 'text-ink-muted'}`}>
                  {line}
                </span>
              )}
            </span>
            <span className="mt-0.5 block text-xs text-ink-muted">{m.enableNote}</span>
            {!enabled && !problem && !status.binary && <span className="mt-1.5 block text-xs text-ink-muted">{m.connectNeedsOn}</span>}
          </span>
        </label>
        {problem && (
          <div role="status" className="mt-2 pl-12">
            <p className="text-xs text-danger-ink">{line}</p>
            {status.problem === 'failed' && status.detail && (
              <p className="mt-0.5 break-words text-[11px] text-ink-muted">{m.failedDetail(status.detail)}</p>
            )}
          </div>
        )}
      </div>
      {status.binary && (
        <section>
          <h3 className="text-sm font-semibold text-ink">{m.connectHeading}</h3>
          <p className="mt-1 text-xs text-ink-muted">{m.connectIntro}</p>
          <ul className="mt-3 space-y-2">
            {CLIENT_IDS.map((client) => {
              const step = connectStep(client, status.binary!, os);
              const oneClick = ONE_CLICK.find((c) => c === client);
              // Until Rust has said where each app keeps its config, the steps to paste.
              if (!oneClick || !clients) return <Step key={client} step={step} />;
              return (
                <OneClickRow
                  key={client}
                  step={step}
                  status={clients.find((c) => c.client === oneClick)}
                  busy={busy === oneClick}
                  refusal={refusals?.[oneClick]}
                  onAction={(action) => onAction?.(oneClick, action)}
                />
              );
            })}
          </ul>
          <div className="mt-4">
            <h4 className="text-xs font-semibold text-ink">{m.tryHeading}</h4>
            <ul className="mt-1 space-y-0.5 text-xs text-ink-muted">
              <li>{m.try1}</li>
              <li>{m.try2}</li>
              <li>{m.try3}</li>
            </ul>
            <p className="mt-1.5 text-[11px] text-ink-muted">{m.allowNote}</p>
          </div>
        </section>
      )}
    </div>
  );
}
