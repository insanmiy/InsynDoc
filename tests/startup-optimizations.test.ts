import { afterEach, describe, expect, it, vi } from 'vitest';
import { blankDocumentBytes } from '@docx-editor.dev/core/editor';
import { strFromU8, unzipSync } from 'fflate';
import { readStartupInit, type DesktopBridge } from '../src/bridge';
import { blankDocumentParts, createBlankDocument } from '../src/blank-document';
import { DocumentSession, type DocumentAdapter } from '../src/document-session';
import { headingFontSize } from '../src/paragraph-styles';
import {
  catalogDirection,
  chromeDirection,
  createT,
  deepMerge,
  en,
  localeDirection,
  locales,
  localizeDisabledReason
} from '../src/i18n-en';

function setGlobalWindow(value: unknown): () => void {
  const original = (globalThis as { window?: unknown }).window;
  if (value === undefined) delete (globalThis as { window?: unknown }).window;
  else (globalThis as { window?: unknown }).window = value;
  return () => {
    if (original === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = original;
  };
}

describe('Startup optimizations', () => {
  let restoreWindow: (() => void) | null = null;

  afterEach(() => {
    restoreWindow?.();
    restoreWindow = null;
  });

  it('Reads valid startup init payload and rejects missing or malformed values', () => {
    restoreWindow = setGlobalWindow(undefined);
    expect(readStartupInit()).toBeNull();

    restoreWindow();
    restoreWindow = setGlobalWindow({ __INSYNDOC_INIT__: { hasStartupDocument: 'yes' } });
    expect(readStartupInit()).toBeNull();

    restoreWindow();
    restoreWindow = setGlobalWindow({
      __INSYNDOC_INIT__: {
        hasStartupDocument: false,
        capsLock: true,
        initialTitle: 'Untitled.docx | InsynDoc',
        systemDark: true
      }
    });
    expect(readStartupInit()).toEqual({
      hasStartupDocument: false,
      capsLock: true,
      initialTitle: 'Untitled.docx | InsynDoc',
      systemDark: true
    });
  });

  it('Skips busy transition and IPC in openStartup when no startup document exists', async () => {
    restoreWindow = setGlobalWindow({
      __INSYNDOC_INIT__: {
        hasStartupDocument: false,
        capsLock: false,
        initialTitle: 'Untitled.docx | InsynDoc',
        systemDark: false
      }
    });
    const openStartup = vi.fn(async () => null);
    const bridge: DesktopBridge = {
      openStartup,
      open: async () => null,
      save: async () => null,
      close: async () => undefined
    };
    const adapter: DocumentAdapter = {
      validate: async () => undefined,
      load: async () => undefined,
      save: async () => new Uint8Array()
    };
    const session = new DocumentSession(bridge, async () => 'cancel');
    session.attach(adapter);
    const busyStates: boolean[] = [];
    session.subscribe(() => busyStates.push(session.getSnapshot().busy));

    await session.openStartup();

    expect(openStartup).not.toHaveBeenCalled();
    expect(busyStates).toEqual([]);
    expect(session.getSnapshot()).toMatchObject({ busy: false, ready: true });
  });

  it('Builds blank document parts identical to patched core blankDocumentBytes', () => {
    const reference = unzipSync(blankDocumentBytes());
    const expectedStyles = strFromU8(reference['word/styles.xml']).replace(
      /<w:style\b[^>]*w:styleId="(Heading[1-9])"[^>]*>[\s\S]*?<\/w:style>/g,
      (style: string, styleId: string) => {
        const size = headingFontSize(styleId);
        if (!size) return style;
        return style.replace(/<w:rPr>([\s\S]*?)<\/w:rPr>/, (_properties: string, properties: string) => {
          const retained = properties.replace(/<w:sz(?:Cs)?\b[^>]*\/>/g, '');
          return `<w:rPr>${retained}<w:sz w:val="${size * 2}"/><w:szCs w:val="${size * 2}"/></w:rPr>`;
        });
      }
    );

    const parts = blankDocumentParts();
    expect(strFromU8(parts['[Content_Types].xml'] as Uint8Array)).toBe(strFromU8(reference['[Content_Types].xml']));
    expect(strFromU8(parts['_rels/.rels'] as Uint8Array)).toBe(strFromU8(reference['_rels/.rels']));
    expect(strFromU8(parts['word/_rels/document.xml.rels'] as Uint8Array)).toBe(strFromU8(reference['word/_rels/document.xml.rels']));
    expect(strFromU8(parts['word/document.xml'] as Uint8Array)).toBe(strFromU8(reference['word/document.xml']));
    expect(strFromU8(parts['word/styles.xml'] as Uint8Array)).toBe(expectedStyles);

    const archive = unzipSync(createBlankDocument());
    expect(strFromU8(archive['word/styles.xml'])).toBe(expectedStyles);
  });

  it('Provides full English i18n runtime helpers without bundling other locales', () => {
    expect(Object.keys(locales)).toEqual(['en']);
    const t = createT(en);
    expect(t('formattingBar.bold')).toBe('Bold');
    expect(t('navigation.find.counter', { current: 2, total: 5 })).toBe('Result 2 of 5');
    expect(t('navigation.find.total', { total: 1 })).toBe('1 result');
    expect(t('navigation.find.total', { total: 3 })).toBe('3 results');
    expect(localizeDisabledReason('nothing to undo', t)).toBe('There is nothing to undo');
    expect(localizeDisabledReason('custom reason', t)).toBe('custom reason');
    expect(localizeDisabledReason(null, t)).toBeNull();
    expect(localeDirection('ar-EG')).toBe('rtl');
    expect(localeDirection('en-US')).toBe('ltr');
    expect(catalogDirection({ _lang: 'he' })).toBe('rtl');
    expect(chromeDirection(undefined, { _lang: 'en' }, 'ltr')).toBe('ltr');
    expect(deepMerge({ a: { b: 1, c: 2 } }, { a: { b: null, c: 3 } })).toEqual({ a: { b: 1, c: 3 } });
  });
});
