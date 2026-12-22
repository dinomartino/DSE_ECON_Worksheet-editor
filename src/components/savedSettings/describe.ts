import type { Messages } from '@/i18n/catalogue';
import { DOCUMENT_SETTINGS_MESSAGES, MARGIN_PRESET_KEYS } from '@/components/editor/DocumentSettings.messages';
import { bodyTextSizeOf } from '@/model/fonts';
import { FONT_PRESETS } from '@/model/factories';
import { lineSpacingOf } from '@/model/lineSpacing';
import { isHeaderFooterActive, MARGIN_PRESETS } from '@/model/page';
import type { WorksheetSettings } from '@/model/worksheetSettings';
import type { SAVED_SETTINGS_MESSAGES } from './messages';

/** What a saved set holds, as one line: the kind of paper, its page, its type, and what prints around it. */
export function describeSettings(
  { shape, values }: WorksheetSettings,
  m: Messages<typeof SAVED_SETTINGS_MESSAGES>,
  setup: Messages<typeof DOCUMENT_SETTINGS_MESSAGES>,
): string {
  const parts: string[] = [shape === 'paper1' ? m.kindPaper1 : shape === 'lqMock' ? m.kindPaper2 : m.kindClassroom];
  const page = values.pageSetup;
  if (page) {
    parts.push(page.paper);
    // The exam papers' margins are fixed, so naming them says nothing.
    if (shape === 'classroom') {
      const preset = MARGIN_PRESETS.findIndex(({ margins }) =>
        (['top', 'right', 'bottom', 'left'] as const).every((edge) => margins[edge] === page.margins[edge]),
      );
      const key = MARGIN_PRESET_KEYS[preset];
      parts.push(key ? setup[key] : m.customMargins);
    }
  }
  const { fonts } = values;
  if (fonts) {
    const known = FONT_PRESETS.find((preset) => preset.latin === fonts.latin && preset.eastAsia === fonts.eastAsia);
    parts.push(known?.label ?? `${fonts.latin} / ${fonts.eastAsia}`);
  }
  parts.push(setup.textSizeOption(bodyTextSizeOf(values)));
  const spacing = lineSpacingOf(values);
  if (spacing !== 1) parts.push(m.lineSpacing(String(spacing)));
  if (values.watermark) parts.push(m.hasWatermark);
  if (values.header && shape !== 'lqMock' && isHeaderFooterActive(values.header)) parts.push(m.hasHeader);
  if (values.footer && isHeaderFooterActive(values.footer)) parts.push(m.hasFooter);
  if (values.cover) parts.push(m.hasCover);
  if (values.versions) parts.push(m.versions(values.versions.count));
  return parts.join(m.separator);
}
