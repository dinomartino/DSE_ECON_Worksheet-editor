import { create } from 'zustand';
import type { McpClient } from '@/platform/mcp';

/**
 * What the Settings pane and the chip show: off, listening, who is connected, or why it
 * could not start. Written only by the host (`host.ts`).
 */
export type McpProblem = 'otherWindow' | 'failed';

export interface McpStatus {
  running: boolean;
  /** This app's executable path, once the relay has started (for the Connect steps). */
  binary?: string;
  clients: McpClient[];
  problem?: McpProblem;
  /** The platform's words for `failed`, shown small under the message. */
  detail?: string;
}

export const OFF: McpStatus = { running: false, clients: [] };

export const useMcpStatus = create<McpStatus>(() => OFF);
