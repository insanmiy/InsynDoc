import { en } from '@docx-editor.dev/i18n/en';

export type LocaleStrings = typeof en;

export type LocaleCode = 'en' | 'ar' | 'de' | 'es' | 'fr' | 'he' | 'hi' | 'id' | 'ja' | 'pl' | 'pt-BR' | 'ru' | 'tr' | 'zh-CN';

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] | null;
};

export type PartialLocaleStrings = DeepPartial<LocaleStrings> & {
  _lang?: LocaleCode | (string & {});
  _dir?: 'ltr' | 'rtl' | (string & {});
};

export type Translations = PartialLocaleStrings;

type DotPath<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends Record<string, unknown> ? DotPath<T[K], `${Prefix}${K}.`> : `${Prefix}${K}`;
}[keyof T & string];

export type TranslationKey = DotPath<LocaleStrings>;
export type TFunction = (key: TranslationKey, vars?: Record<string, string | number>) => string;

type AnyRecord = Record<string, unknown>;

// Exact mapping from engine disabled reason strings to translation keys.
const DISABLED_REASON_KEYS: Readonly<Record<string, TranslationKey>> = Object.freeze({
  'editor is not ready': 'disabledReason.editorNotReady',
  'this content is locked': 'disabledReason.contentLocked',
  'this content is locked; only alignment, indents, spacing, and line and page breaks can change': 'disabledReason.lockedParagraphFormat',
  'not wired to an editor command': 'disabledReason.notWired',
  'this document was opened for viewing': 'disabledReason.viewing',
  'the document is open for viewing': 'disabledReason.viewing',
  'this document permits editing only as tracked changes': 'disabledReason.trackedOnly',
  'no document is loaded': 'disabledReason.noDocument',
  'no document is open': 'disabledReason.noDocument',
  'the document has no review authors': 'disabledReason.noReviewAuthors',
  'suggesting mode needs an author; configure author before enabling it': 'disabledReason.suggestingNeedsAuthor',
  'no content control at the selection': 'disabledReason.noContentControl',
  'no formatting has been copied': 'disabledReason.noCopiedFormatting',
  'there is nothing at the selection to copy': 'disabledReason.nothingToCopyFormatting',
  'the selection has nothing to paint': 'disabledReason.nothingToPaint',
  'no drawing is selected': 'disabledReason.noDrawing',
  'the drawing is locked': 'disabledReason.drawingLocked',
  'a comment needs a selected range': 'disabledReason.commentSelection',
  'no comment draft view is registered': 'disabledReason.noCommentDraftView',
  'no link view is registered': 'disabledReason.noLinkView',
  'no Go To view is registered': 'disabledReason.noGoToView',
  'no bookmark dialog is registered': 'disabledReason.noBookmarkDialog',
  'nothing to undo': 'disabledReason.nothingToUndo',
  'nothing to redo': 'disabledReason.nothingToRedo',
  'the selection is already at the outermost level': 'disabledReason.outermostLevel',
  'the selection cannot indent any further': 'disabledReason.cannotIndentFurther',
  'this content is bound to data and cannot change': 'disabledReason.boundParagraphFormat',
  'cell merge is not supported yet': 'disabledReason.mergeUnsupported',
  'cell split is not supported yet': 'disabledReason.splitUnsupported',
  'select two or more cells that form a rectangle to merge them': 'disabledReason.mergeNeedsRectangle',
  'select two or more cells to merge them': 'disabledReason.mergeNeedsSelection',
  'select one cell to split it': 'disabledReason.splitNeedsOneCell',
  'a merged cell splits only into a number of rows that divides its rows': 'disabledReason.splitRowsNotDivisor',
  'the cell is too narrow to split into that many columns': 'disabledReason.cellTooNarrow',
  'this table has no column grid, so the cell splits only into a divisor of its columns': 'disabledReason.splitNeedsGrid',
  'the cells have a tracked change; accept or reject it first': 'disabledReason.cellHasRevision',
  'suggesting cannot merge or split cells; stop suggesting to change the table structure': 'disabledReason.cellStructureSuggesting',
  'suggesting cannot delete a whole table; stop suggesting to delete it, or delete its rows one at a time': 'disabledReason.tableDeleteSuggesting',
  'suggesting cannot move a table; stop suggesting to move it': 'disabledReason.tableMoveSuggesting',
  'selecting a table row is not supported yet': 'disabledReason.selectTableRowUnsupported',
  'selecting a table column is not supported yet': 'disabledReason.selectTableColumnUnsupported',
  'this table uses a legacy horizontal merge the editor cannot change': 'disabledReason.legacyMerge',
  'this table has a cell the editor cannot place in the grid': 'disabledReason.tableGridUnplaceable',
  'image changes are not supported in suggesting mode': 'disabledReason.imageSuggesting',
  'compact linear editing cannot preserve this equation source formatting': 'disabledReason.equationSourceFormatting',
  'compact linear text cannot spell this equation': 'disabledReason.equationNoLinearForm',
  'equation replacement is not supported in suggesting mode': 'disabledReason.equationSuggesting',
  'in suggesting mode, remove the whole equation block rather than one equation': 'disabledReason.equationSuggestingDisplay',
  'a picture is selected; place the caret in text to insert a picture': 'disabledReason.pictureSelected',
  'this drawing is a chart; only delete applies, and it removes the whole chart': 'disabledReason.chartDrawing',
  'the selection contains a chart; a chart cannot be copied, cut or pasted': 'disabledReason.chartClipboard',
  'invalid table chrome value': 'disabledReason.invalidValue',
  'invalid value for toolbar command': 'disabledReason.invalidValue',
  'unsupported table command': 'disabledReason.unavailable',
  'a section break can only be inserted in the editable document body': 'disabledReason.bodyOnlySectionBreak',
  'a table of contents can only be inserted in the editable document body': 'disabledReason.bodyOnlyToc',
  'insertNote requires body scope': 'disabledReason.bodyOnlyNote',
  'insertPageField requires an open header or footer scope': 'disabledReason.furnitureOnlyPageField',
  'a section break that changes where the next section starts cannot be suggested; turn off suggesting to insert it': 'disabledReason.suggestingSectionBreak',
  'a section break cannot be inserted inside a table cell': 'disabledReason.tableCellSectionBreak',
  'a section break cannot change a section that a locked or linked content control holds': 'disabledReason.lockedSectionBreak',
  'a section break cannot be inserted in locked or linked content': 'disabledReason.lockedContentBreak',
  'no eligible selected changes to review': 'disabledReason.noReviewChanges',
  'these changes would also resolve changes the filter hides; clear the filter to review them first': 'disabledReason.reviewHiddenChanges',
  'these changes would also resolve changes the selection leaves out; decide each card': 'disabledReason.reviewOtherChanges',
  'none of the selected changes can be resolved': 'disabledReason.reviewUnresolvable',
  'some selected changes cannot be resolved': 'disabledReason.reviewSomeUnresolvable',
  'content controls lock every remaining change; remove the locks to decide them': 'disabledReason.reviewLockedChanges',
  'every remaining change is in a data-bound content control': 'disabledReason.reviewBoundChanges'
});

export function localizeDisabledReason(reason: string | null | undefined, t: TFunction): string | null {
  if (!reason) return null;
  const key = Object.prototype.hasOwnProperty.call(DISABLED_REASON_KEYS, reason) ? DISABLED_REASON_KEYS[reason] : undefined;
  return key ? t(key) : reason;
}

const RTL_LANGUAGES = new Set(['ar', 'he', 'iw', 'fa', 'ur', 'ps', 'sd', 'ug', 'yi', 'dv', 'ckb']);
const RTL_SCRIPTS = new Set(['arab', 'hebr', 'thaa', 'syrc', 'nkoo', 'adlm', 'rohg']);
const LTR_SCRIPTS = new Set(['latn', 'cyrl']);

export function localeDirection(tag: unknown): 'ltr' | 'rtl' {
  if (typeof tag !== 'string') return 'ltr';
  const parts = tag.toLowerCase().split(/[-_]/);
  const language = parts[0] ?? '';
  for (let index = 1; index < parts.length; index++) {
    const part = parts[index] ?? '';
    if (part.length !== 4) continue;
    if (RTL_SCRIPTS.has(part)) return 'rtl';
    if (LTR_SCRIPTS.has(part)) return 'ltr';
  }
  return RTL_LANGUAGES.has(language) ? 'rtl' : 'ltr';
}

export function catalogDirection(catalog: { readonly _lang?: unknown; readonly _dir?: unknown } | null | undefined): 'ltr' | 'rtl' | undefined {
  if (!catalog) return undefined;
  if (catalog._dir === 'rtl' || catalog._dir === 'ltr') return catalog._dir;
  return typeof catalog._lang === 'string' ? localeDirection(catalog._lang) : undefined;
}

export function chromeDirection(
  dir: 'ltr' | 'rtl' | undefined,
  catalog: { readonly _lang?: unknown; readonly _dir?: unknown } | null | undefined,
  inherited: 'ltr' | 'rtl' | undefined
): 'ltr' | 'rtl' | undefined {
  if (dir) return dir;
  if (catalog?._dir === 'ltr') return 'ltr';
  return catalogDirection(catalog) === 'rtl' ? 'rtl' : inherited;
}

const APPLE_PLATFORM = /mac|iphone|ipad|ipod/i;

export function isApplePlatform(): boolean {
  const agent = globalThis.navigator as (Navigator & { userAgentData?: { platform?: string } }) | undefined;
  if (!agent) return false;
  const declared = agent.userAgentData?.platform;
  if (typeof declared === 'string' && declared.length > 0) return APPLE_PLATFORM.test(declared);
  return APPLE_PLATFORM.test(agent.platform ?? '');
}

const ACCELERATOR = /Ctrl(?=\s*\+)/;
const APPLE_MODIFIERS: readonly [RegExp, string][] = [
  [/Ctrl(?=\s*\+)/g, '\u2318'],
  [/Alt(?=\s*\+)/g, 'Option']
];

export function platformShortcut(text: string): string {
  if (!ACCELERATOR.test(text) || !isApplePlatform()) return text;
  let next = text;
  for (const [pattern, replacement] of APPLE_MODIFIERS) next = next.replace(pattern, replacement);
  return next;
}

// Ship only English so Vite does not bundle unused community locales.
export const locales: Record<string, PartialLocaleStrings> = { en };

function isRecord(value: unknown): value is AnyRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function deepMerge(base: AnyRecord, override: AnyRecord | undefined): AnyRecord {
  if (!override) return base;
  const result: AnyRecord = { ...base };
  for (const key of Object.keys(override)) {
    const overVal = override[key];
    if (overVal === null) continue;
    if (isRecord(base[key]) && isRecord(overVal)) {
      result[key] = deepMerge(base[key], overVal);
    } else if (overVal !== undefined) {
      result[key] = overVal;
    }
  }
  return result;
}

function lookupKey(obj: unknown, path: string): string | undefined {
  let current: unknown = obj;
  for (const part of path.split('.')) {
    if (!isRecord(current)) return undefined;
    current = current[part];
  }
  return typeof current === 'string' ? current : undefined;
}

function parseBranches(branchStr: string): Record<string, string> {
  const parsed: Record<string, string> = {};
  const regex = /(=\d+|\w+)\s*\{([^}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(branchStr)) !== null) {
    parsed[match[1]] = match[2];
  }
  return parsed;
}

function formatMessage(template: string, vars: Record<string, string | number> | undefined, lang: string): string {
  if (!vars) return template;
  const result = template.replace(
    /\{(\w+),\s*plural,((?:[^{}]|\{[^{}]*\})*)\}/g,
    (full: string, varName: string, branchStr: string) => {
      const count = Number(vars[varName]);
      if (Number.isNaN(count)) return full;
      const parsed = parseBranches(branchStr);
      const exact = parsed[`=${count}`];
      if (exact !== undefined) return exact.replace(/#/g, String(count));
      let category: string;
      try {
        category = new Intl.PluralRules(lang || 'en').select(count);
      } catch {
        category = count === 1 ? 'one' : 'other';
      }
      const text = parsed[category] ?? parsed.other ?? '';
      return text.replace(/#/g, String(count));
    }
  );
  return result.replace(/\{(\w+)\}/g, (_match: string, key: string) => {
    const val = vars[key];
    return val !== undefined ? String(val) : `{${key}}`;
  });
}

export function createT(strings: LocaleStrings, lang = 'en'): TFunction {
  return (key, vars) => {
    const value = lookupKey(strings, key);
    return formatMessage(value ?? key, vars, lang);
  };
}

export { en };
