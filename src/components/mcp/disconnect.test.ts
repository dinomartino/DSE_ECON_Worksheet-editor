import { afterEach, describe, expect, it } from 'vitest';
import { MCP_SETTINGS } from '@/settings/mcp';
import { appSettings } from '@/settings/store';
import { useNoticeStore } from '@/store/notices';
import { disconnectAiApp } from './disconnect';

afterEach(() => {
  appSettings.write(MCP_SETTINGS, { enabled: false });
  useNoticeStore.setState({ notices: [] });
});

// u-fs32: the chip's ✕ and the connected notice's Disconnect turned the switch off without a
// word, so the teacher later found it off "by itself".
describe('Disconnect', () => {
  it('turns the switch off and says so, with Turn on again', () => {
    appSettings.write(MCP_SETTINGS, { enabled: true });
    disconnectAiApp();
    expect(appSettings.read(MCP_SETTINGS).enabled).toBe(false);
    const [notice] = useNoticeStore.getState().notices;
    expect(notice?.body).toContain('is now off in Settings');
    const again = notice?.actions?.[0];
    expect(again?.label).toBe('Turn on again');
    again?.run();
    expect(appSettings.read(MCP_SETTINGS).enabled).toBe(true);
    expect(again?.live?.()).toBe(false);
  });

  it('does nothing when it is already off', () => {
    disconnectAiApp();
    expect(useNoticeStore.getState().notices).toEqual([]);
  });
});
