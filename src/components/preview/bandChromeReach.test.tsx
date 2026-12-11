import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createBand, createTextField } from '@/model/bands';
import { createPageNumberField } from '@/model/page';
import { bi } from '@/model/text';
import type { BandFieldSide } from '@/model/types';
import { BandEditor } from './BandEditor';
import { MAX_COUNTER_SCALE, counterScale } from './PageBreakMarker';

/**
 * A header/footer control revealed by its field or row can be reached and pressed (k-0828,
 * u-e36v). The field's ✕ sat outside the field and was revealed with `display`, so the pointer
 * crossing the gap hid it before it could be clicked; on a touch screen (where Tailwind's
 * `hover` never applies) it never showed at all. jsdom-free: the pointer walk, the taps and the
 * Delete key are proven in a browser by `scripts/band-chrome-reach-verify.mjs`; this pins the
 * markup those rely on.
 */
const noop = () => {};
const name = createTextField(bi('Name: ______', ''));
const pageNo = createPageNumberField('longForm');
const bands = () => [createBand({ left: [name], right: [pageNo] }), createBand({ left: [createTextField(bi('Class:', ''))] })];

const render = (selected?: { fieldId: string; side: BandFieldSide }) =>
  renderToStaticMarkup(
    <BandEditor
      bands={bands()}
      kind="header"
      language="en"
      totalMarks={0}
      onMove={noop}
      onEditField={noop}
      onRemoveField={noop}
      onAddField={noop}
      onAddRow={noop}
      onRemoveRow={noop}
      label="Header"
      selection={{
        isSelected: (fieldId, side) => fieldId === selected?.fieldId && side === selected.side,
        onSelect: noop,
        onClear: noop,
      }}
    />,
  );

/** The opening tag of the element carrying `attr` inside the field `fieldId`. */
function tagIn(html: string, fieldId: string, attr: string): string {
  const start = html.indexOf(`data-field-id="${fieldId}"`);
  expect(start).toBeGreaterThan(-1);
  const at = html.indexOf(attr, start);
  const open = html.lastIndexOf('<', at);
  return html.slice(open, html.indexOf('>', at) + 1);
}
const classOf = (tag: string) => /class="([^"]*)"/.exec(tag)?.[1].split(/\s+/) ?? [];
const fieldTag = (html: string, fieldId: string) => {
  const at = html.indexOf(`data-field-id="${fieldId}"`);
  return html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1);
};
const removeButton = (html: string, fieldId: string) => {
  const strip = html.indexOf('data-field-remove', html.indexOf(`data-field-id="${fieldId}"`));
  const open = html.indexOf('<button', strip);
  return html.slice(open, html.indexOf('>', open) + 1);
};

describe("a header field's ✕ can be reached", () => {
  it('is revealed by opacity, never display, so the pointer can still land on it', () => {
    const button = classOf(removeButton(render(), name.id));
    expect(button).not.toContain('hidden');
    expect(button).toContain('opacity-0');
    expect(button).toContain('group-hover/field:opacity-100');
  });

  it('sits in a strip that holds the field hover across the gap, and only then takes the pointer', () => {
    const strip = classOf(tagIn(render(), name.id, 'data-field-remove'));
    // Never hit-testable on its own, so it cannot steal a click from the page beside a field…
    expect(strip).toContain('pointer-events-none');
    // …but part of the field while it is hovered, focused or selected.
    expect(strip).toContain('group-hover/field:pointer-events-auto');
    expect(strip).toContain('group-focus-within/field:pointer-events-auto');
    expect(strip).toContain('group-data-[selected]/field:pointer-events-auto');
    // The strip pads back to the field's edge (or past the side's `+`) with a mouse.
    expect(strip).toContain('pointer-fine:group-data-[remove=after]/field:pl-0.5');
    expect(strip).toContain('pointer-fine:group-data-[remove=before-plus]/field:pr-[12px]');
  });

  it('comes before the wording, so a side’s `+` paints over the strip and keeps its clicks', () => {
    const html = render();
    const field = html.indexOf(`data-field-id="${pageNo.id}"`);
    const strip = html.indexOf('data-field-remove', field);
    const plus = html.indexOf('data-affix-plus', field);
    expect(strip).toBeGreaterThan(field);
    expect(plus).toBeGreaterThan(strip);
  });

  it('stays shown while its field is selected or focused (the touch and keyboard routes)', () => {
    const button = classOf(removeButton(render(), name.id));
    expect(button).toContain('group-focus-within/field:opacity-100');
    expect(button).toContain('group-data-[selected]/field:opacity-100');
  });

  it('marks the selected field, by either side of a computed one', () => {
    expect(fieldTag(render({ fieldId: name.id, side: 'prefix' }), name.id)).toContain('data-selected=""');
    expect(fieldTag(render({ fieldId: pageNo.id, side: 'suffix' }), pageNo.id)).toContain('data-selected=""');
    expect(fieldTag(render({ fieldId: pageNo.id, side: 'suffix' }), name.id)).not.toContain('data-selected');
    expect(fieldTag(render(), pageNo.id)).not.toContain('data-selected');
  });

  it('is a 44 px target on a touch screen, kept at screen size through the page zoom', () => {
    const button = classOf(removeButton(render(), name.id));
    expect(button).toContain('pointer-coarse:size-[calc(44px*var(--sheet-counter,1))]');
    // Above the field, so it never covers the text a second tap opens.
    expect(classOf(tagIn(render(), name.id, 'data-field-remove'))).toContain('pointer-coarse:bottom-full');
  });

  it('is editing chrome that never prints', () => {
    expect(tagIn(render(), name.id, 'data-field-remove')).toContain('data-print-hide');
  });
});

describe("a header row's ✕ and the row controls", () => {
  const rowStrip = (html: string) => {
    const at = html.indexOf('data-row-remove');
    return classOf(html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1));
  };

  it('holds the row hover across the margin, and shows on focus and on touch', () => {
    const strip = rowStrip(render());
    expect(strip).toContain('group-hover/band:pointer-events-auto');
    expect(strip).toContain('group-focus-within/band:opacity-100');
    expect(strip).toContain('pointer-coarse:opacity-100');
  });

  it('is 44 px wide on a touch screen but one row tall, so two rows never share a target', () => {
    const html = render();
    const at = html.indexOf('<button', html.indexOf('data-row-remove'));
    const button = classOf(html.slice(at, html.indexOf('>', at) + 1));
    expect(button).toContain('pointer-coarse:w-[calc(44px*var(--sheet-counter,1))]');
    expect(button.some((name) => /^pointer-coarse:(h|size|min-h)-/.test(name))).toBe(false);
  });
});

describe("a header field's + never covers text (u-xgk9)", () => {
  const plusTag = (html: string, fieldId: string, side: 'prefix' | 'suffix') => {
    const start = html.indexOf(`data-field-id="${fieldId}"`);
    const at = html.indexOf(`data-affix-plus="${side}"`, start);
    if (at < 0) return undefined;
    return html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1);
  };

  it('is never placed over the field: beside it, or not shown on hover', () => {
    for (const side of ['prefix', 'suffix'] as const) {
      const classes = classOf(plusTag(render(), pageNo.id, side) ?? '');
      // The old fallback drew it over the field's own edge on a white patch.
      expect(classes.some((name) => /:(left-0|right-0|bg-\[#ffffff\])$/.test(name))).toBe(false);
      expect(classes).toContain(side === 'prefix' ? 'group-data-[room-before=out]/field:right-full' : 'group-data-[room-after=out]/field:left-full');
      expect(classes).toContain(side === 'prefix' ? 'group-data-[room-before=none]/field:hidden' : 'group-data-[room-after=none]/field:hidden');
    }
  });

  it('takes the pointer only while its field is hovered or focused', () => {
    const classes = classOf(plusTag(render(), pageNo.id, 'suffix') ?? '');
    expect(classes).toContain('pointer-events-none');
    expect(classes).toContain('group-hover/field:pointer-events-auto');
    expect(classes).toContain('group-focus-within/field:pointer-events-auto');
    expect(classes).toContain('opacity-0');
    expect(classes).toContain('group-hover/field:opacity-100');
  });

  it('turns inline on both sides once the field is selected, and the row’s tabs count it', () => {
    const html = render({ fieldId: pageNo.id, side: 'prefix' });
    expect(plusTag(html, pageNo.id, 'prefix')).toBeUndefined();
    expect(plusTag(html, pageNo.id, 'suffix')).toBeUndefined();
    const field = html.slice(html.indexOf(`data-field-id="${pageNo.id}"`));
    expect(field.match(/data-inline-plus=""/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    // Another field keeps its positioned `+` (none here has empty sides but the page number).
    expect(render().includes('data-inline-plus')).toBe(false);
    const row = readFileSync('src/components/preview/bandRow.tsx', 'utf8');
    expect(row).toContain("!node.parentElement.closest('[data-inline-plus]')");
  });

  it('a ✕ with no room beside the field shows only while it is selected', () => {
    const css = readFileSync('src/app/globals.css', 'utf8');
    expect(css).toContain("[data-field-id][data-remove='above']:not([data-selected]) > [data-field-remove] {\n  visibility: hidden;");
  });
});

describe('the sheet counter-scale', () => {
  it('scales chrome back to its screen size, capped, and leaves 100% alone', () => {
    expect(counterScale(1)).toBe(1);
    expect(counterScale(0.5)).toBe(2);
    expect(counterScale(0.25)).toBe(4);
    expect(counterScale(0.05)).toBe(MAX_COUNTER_SCALE);
    expect(counterScale(2)).toBe(0.5);
    expect(counterScale(0)).toBe(1);
  });

  it('is published on the sheet stack as --sheet-counter', () => {
    const source = readFileSync('src/components/preview/Preview.tsx', 'utf8');
    expect(source).toMatch(/\["--sheet-counter" as string\]: counterScale\(scale\)/);
  });
});

describe('no editor control is revealed by display on hover', () => {
  /*
   * A control shown by `group-hover:inline` (or `block`, `flex`, `visible`) is gone the
   * moment the pointer leaves its parent, so one placed outside the parent can never be
   * reached: the field ✕ of k-0828. Reveal with opacity, and keep the gap part of the parent.
   */
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((entry) => {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) return files(path);
      return path.endsWith('.tsx') && !path.endsWith('.test.tsx') ? [path] : [];
    });

  it('finds none in src/components', () => {
    const display = /group-hover(?:\/[\w-]+)?:(?:inline|block|flex|inline-flex|inline-block|grid|visible)\b|(?<![\w-])hover:(?:inline|block|flex|visible)\b/;
    const offenders = files('src/components').filter((path) => display.test(readFileSync(path, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
