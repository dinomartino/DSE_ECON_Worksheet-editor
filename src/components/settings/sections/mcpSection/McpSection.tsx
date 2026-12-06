'use client';

import { useState } from 'react';
import { MCP_MESSAGES } from '@/components/mcp/messages';
import { useMessages } from '@/i18n/language';
import { clientLabel } from '@/mcp/clientNames';
import { CLIENT_IDS, CLIENT_NAMES, connectStep, osOf, type ConnectStep, type Os } from '@/mcp/connect';
import { useMcpStatus, type McpStatus } from '@/mcp/status';
import { MCP_SETTINGS } from '@/settings/mcp';
import { useSettings } from '@/settings/store';
import type { SettingsSectionProps } from '@/settings/sections';

/**
 * Settings → Your AI app (k-0759): "Let my AI app use Econ Studio", who is connected, and
 * the entry to paste into each AI app (with this computer's path to the app).
 */

function currentOs(): Os {
  if (typeof navigator === 'undefined') return 'mac';
  return osOf(`${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`);
}

export function statusLine(status: McpStatus, m: ReturnType<typeof useMessages<typeof MCP_MESSAGES>>): string {
  if (status.problem === 'otherWindow') return m.otherWindow;
  if (status.problem === 'failed') return m.failed;
  if (!status.running) return m.statusOff;
  if (!status.clients.length) return m.statusWaiting;
  return m.statusConnected([...new Set(status.clients.map((c) => clientLabel(c.name)))].join(', '));
}

function Step({ step }: { step: ConnectStep }) {
  const m = useMessages(MCP_MESSAGES);
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard
      ?.writeText(step.snippet)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => undefined);
  };
  return (
    <li className="rounded-lg border border-line bg-surface p-3">
      <div className="flex items-center gap-2">
        <span className="text-sm font-medium text-ink">{CLIENT_NAMES[step.client]}</span>
        <button
          type="button"
          onClick={copy}
          className="ml-auto rounded-md border border-line px-2 py-0.5 text-xs text-ink hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {copied ? m.copied : m.copy}
        </button>
      </div>
      <p className="mt-1 text-[11px] text-ink-muted">
        {step.file ? m.fileAt(step.file) : m.runLabel}
      </p>
      <pre className="mt-1.5 overflow-x-auto whitespace-pre rounded-md bg-surface-hover p-2 font-mono text-[11px] leading-snug text-ink">
        {step.snippet}
      </pre>
    </li>
  );
}

export default function McpSection({ env }: Pick<SettingsSectionProps, 'env'>) {
  const [{ enabled }, update] = useSettings(MCP_SETTINGS);
  const status = useMcpStatus();
  return <McpSectionView desktop={env.desktop} enabled={enabled} onEnabled={(next) => update({ enabled: next })} status={status} />;
}

export function McpSectionView({
  desktop,
  enabled,
  onEnabled,
  status,
}: {
  desktop: boolean;
  enabled: boolean;
  onEnabled: (next: boolean) => void;
  status: McpStatus;
}) {
  const m = useMessages(MCP_MESSAGES);
  const os = currentOs();
  if (!desktop) return <p className="text-sm text-ink-muted">{m.desktopOnly}</p>;
  return (
    <div className="space-y-5">
      <label className="flex cursor-pointer items-start gap-2.5">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => onEnabled(e.target.checked)}
          className="mt-0.5 size-4 accent-[var(--accent)]"
        />
        <span>
          <span className="block text-sm font-medium text-ink">{m.enable}</span>
          <span className="block text-xs text-ink-muted">{m.enableNote}</span>
        </span>
      </label>
      <p role="status" className={`text-xs ${status.problem ? 'text-danger-ink' : 'text-ink-muted'}`}>
        {statusLine(status, m)}
      </p>
      <section>
        <h3 className="text-sm font-semibold text-ink">{m.connectHeading}</h3>
        {status.binary ? (
          <>
            <p className="mt-1 text-xs text-ink-muted">{m.connectIntro}</p>
            <ul className="mt-3 space-y-2">
              {CLIENT_IDS.map((client) => (
                <Step key={client} step={connectStep(client, status.binary!, os)} />
              ))}
            </ul>
          </>
        ) : (
          <p className="mt-1 text-xs text-ink-muted">{m.connectNeedsOn}</p>
        )}
      </section>
    </div>
  );
}
