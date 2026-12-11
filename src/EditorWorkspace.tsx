import { lazy, memo, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps } from 'react';
import { createPortal } from 'react-dom';
import { DocxEditor, useDocxEditor, useDocumentOutline, useDocumentSearch, useHeaderFooterState } from '@docx-editor.dev/react';
import { createT, en, type TranslationKey } from '@docx-editor.dev/i18n';
import { tableChromeIconPaths } from '@docx-editor.dev/core/editor';
import type { Editor } from '@docx-editor.dev/core/contracts/editor';
import '@docx-editor.dev/core/styles/editor.css';
import './styles.css';
import { createEditorAdapter, localFonts } from './editor-adapter';
import { observePageCount } from './page-count';
import { clearRecentDocuments, countDocumentText, exportPlainText, recentDocuments, type RecentDocument, type TextStatistics } from './bridge';
import { DocumentSession, type DocumentAdapter } from './document-session';
import type { Preferences } from './preferences';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { WritingTools, type WritingTool } from './WritingTools';
import { ParagraphStylePicker } from './ParagraphStylePicker';
import { replaceDocumentMatches } from './document-replacement';
import { Spelling } from './Spelling';
import { installAutoformat } from './autoformat';
import { createBlankDocument } from './blank-document';
import { paragraphTextOf } from '@docx-editor.dev/core/store';

const TemplateGallery = lazy(() => import('./DocumentPanels').then((module) => ({ default: module.TemplateGallery })));
const VersionHistory = lazy(() => import('./DocumentPanels').then((module) => ({ default: module.VersionHistory })));

const editorShortcuts = new Map<string, string>([
  ['history.undo', 'Ctrl+Z'],
  ['history.redo', 'Ctrl+Y'],
  ['text.bold', 'Ctrl+B'],
  ['text.italic', 'Ctrl+I'],
  ['text.underline', 'Ctrl+U'],
  ['alignment.left', 'Ctrl+L'],
  ['alignment.center', 'Ctrl+E'],
  ['alignment.right', 'Ctrl+R'],
  ['alignment.justify', 'Ctrl+J'],
  ['direction.ltr', 'Ctrl+Left Shift'],
  ['direction.rtl', 'Ctrl+Right Shift'],
  ['format.painter', 'Ctrl+Alt+C'],
  ['script.super', 'Ctrl+Shift+='],
  ['script.sub', 'Ctrl+='],
  ['insert.footnote', 'Ctrl+Alt+F'],
  ['insert.endnote', 'Ctrl+Alt+D'],
  ['insert.pageBreak', 'Ctrl+Enter'],
  ['review.paragraphMarks', 'Ctrl+Shift+8']
]);

const english = createT(en);
const translate = (key: string, params?: Record<string, string | number>): string => {
  if (key.startsWith('shortcut.')) return editorShortcuts.get(key.slice('shortcut.'.length)) ?? key;
  return english(key as TranslationKey, params);
};

function MenuAction(props: ComponentProps<typeof DocxEditor.Menu.Row>) {
  return <DocxEditor.Menu.Row {...props} onSelect={() => {
    const menu = document.querySelector('.main-menu-host [role="menu"]');
    menu?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    props.onSelect?.();
  }}/>;
}

interface WorkspaceProps {
  session: DocumentSession;
  theme: 'light' | 'dark';
  preferences: Preferences;
  onPreferences: (preferences: Preferences) => void;
  menuHost: HTMLElement | null;
  zoomHost: HTMLElement | null;
  onReady: (editor: Editor, adapter: DocumentAdapter) => void;
  onPageCount: (pages: number) => void;
  onStatistics: (statistics: TextStatistics) => void;
  onSettings: () => void;
  onWordCount: () => void;
  onGoToPage: () => void;
  onShortcuts: () => void;
  findOpen: boolean;
  replaceMode: boolean;
  findRequest: number;
  onFind: (replace?: boolean) => void;
  onCloseFind: () => void;
  focusMode: boolean;
  onFocusMode: () => void;
}

function Outline({ outline, onClose }: { outline: ReturnType<typeof useDocumentOutline>; onClose: () => void }) {
  return <aside className="document-outline" aria-label="Document outline">
    <div className="outline-title"><span>Document outline</span><button className="icon-button" aria-label="Hide outline" onClick={onClose}><Icon name="close" size={17}/></button></div>
    {outline.isEmpty ? <div className="outline-empty"><span className="outline-empty-lines"><i/><i/><i/></span><p>Your document, at a glance</p><span>Add headings to navigate your document here.</span></div>
      : <nav aria-label="Headings">{outline.items.map(({ heading, depth }) => <button key={heading.blockId} title={heading.text || 'Untitled heading'} aria-current={outline.selectedBlockId === heading.blockId ? 'location' : undefined} onClick={() => { outline.goTo(heading.blockId); if (matchMedia('(max-width: 1024px)').matches) onClose(); }} className={outline.selectedBlockId === heading.blockId ? 'selected' : ''} style={{ paddingLeft: 16 + depth * 14 }}>{heading.text || 'Untitled heading'}</button>)}</nav>}
  </aside>;
}

function FindPanel({ replaceMode, request, onClose }: { replaceMode: boolean; request: number; onClose: () => void }) {
  const editor = useDocxEditor();
  const search = useDocumentSearch();
  const input = useRef<HTMLInputElement>(null);
  const [replacement, setReplacement] = useState('');
  const [showReplace, setShowReplace] = useState(replaceMode);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setShowReplace(replaceMode); input.current?.focus(); }, [replaceMode, request]);

  function replace(all: boolean): void {
    if (!editor || !search.query || search.isPending || !search.matches.length) return;
    if (all && search.truncated) {
      setError('Narrow your search before replacing all matches.');
      return;
    }
    const matches = all ? [...search.matches].reverse() : [search.activeMatch ?? search.matches[0]];
    setError(replaceDocumentMatches(editor, matches, replacement));
    search.find(search.query, { matchCase: search.matchCase, wholeWord: search.wholeWord });
  }

  return <section className="find-panel" aria-label="Find and replace">
    <div className="find-panel-heading"><strong>Find in document</strong><button className="icon-button" onClick={onClose} aria-label="Close find"><Icon name="close" size={18}/></button></div>
    <div className="find-input-row"><Icon name="search" size={18}/><input ref={input} aria-label="Find text" placeholder="Search text" value={search.query} onChange={(event) => { search.setQuery(event.target.value); setError(null); }} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); if (event.shiftKey) search.previous(); else search.next(); } }}/><span className="match-count" aria-live="polite">{search.isPending ? '…' : `${search.activeIndex >= 0 ? `${search.activeIndex + 1} of ` : ''}${search.matches.length}${search.truncated ? '+' : ''}`}</span></div>
    <div className="find-options"><label><input type="checkbox" checked={search.matchCase} onChange={(event) => search.setMatchCase(event.target.checked)}/>Match case</label><label><input type="checkbox" checked={search.wholeWord} onChange={(event) => search.setWholeWord(event.target.checked)}/>Whole words</label><button className="icon-button" onClick={search.previous} disabled={!search.matches.length} aria-label="Previous match"><Icon name="arrowUp" size={18}/></button><button className="icon-button" onClick={search.next} disabled={!search.matches.length} aria-label="Next match"><Icon name="arrowDown" size={18}/></button></div>
    <button className="replace-toggle" aria-expanded={showReplace} onClick={() => setShowReplace((value) => !value)}><Icon name="chevronDown" size={15}/>Replace</button>
    {showReplace && <div className="replace-controls"><input aria-label="Replace with" placeholder="Replace with" value={replacement} onChange={(event) => setReplacement(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); replace(event.ctrlKey || event.metaKey); } }}/><div><button className="secondary-button" disabled={!search.matches.length || search.isPending} onClick={() => replace(false)}>Replace</button><button className="primary-button" disabled={!search.matches.length || search.isPending} onClick={() => replace(true)}>Replace all</button></div></div>}
    {error && <p role="alert" className="find-error">{error}</p>}
  </section>;
}

function WorkspaceContent(props: WorkspaceProps) {
  const editor = useDocxEditor();
  const furniture = useHeaderFooterState();
  const outline = useDocumentOutline();
  const state = useSyncExternalStore(props.session.subscribe, props.session.getSnapshot);
  const { preferences, onPreferences, session } = props;
  useLayoutEffect(() => {
    if (!editor || !state.ready || state.busy) return;
    return installAutoformat(editor, { smartPunctuation: preferences.smartPunctuation, snippets: preferences.snippetExpansions });
  }, [editor, state.ready, state.busy, state.token, preferences.smartPunctuation, preferences.snippetExpansions]);

  useEffect(() => {
    if (!preferences.autoRecovery || !state.ready) return;
    const timer = setInterval(() => {
      const snapshot = session.getSnapshot();
      if (snapshot.dirty && !snapshot.busy) void session.captureSnapshot();
    }, 120_000);
    return () => clearInterval(timer);
  }, [preferences.autoRecovery, state.ready, session]);

  useEffect(() => {
    if (!state.ready || state.busy || !state.token) return;
    let disposed = false;
    void session.snapshotStatus().then((status) => {
      if (disposed || !status?.latestCreatedAt || status.fileModifiedAt === null) return;
      if (status.latestCreatedAt <= status.fileModifiedAt) return;
      setNotice('A newer autosaved version exists for this document. Open version history to restore it.');
    }).catch(() => undefined);
    return () => { disposed = true; };
  }, [session, state.ready, state.busy, state.token]);
  const [narrowWindow, setNarrowWindow] = useState(() => matchMedia('(max-width: 1024px)').matches);
  const [outlineDrawerOpen, setOutlineDrawerOpen] = useState(false);
  const outlineVisible = preferences.showOutline && (!narrowWindow || outlineDrawerOpen);
  useEffect(() => {
    const media = matchMedia('(max-width: 1024px)');
    const update = () => { setNarrowWindow(media.matches); setOutlineDrawerOpen(false); };
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!narrowWindow || !outlineDrawerOpen || props.focusMode || props.findOpen) return;
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open], [role="menu"]')) return;
      event.preventDefault();
      setOutlineDrawerOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [narrowWindow, outlineDrawerOpen, props.focusMode, props.findOpen]);

  function toggleOutline(): void {
    if (narrowWindow) {
      if (!preferences.showOutline) onPreferences({ ...preferences, showOutline: true });
      setOutlineDrawerOpen(!outlineVisible);
      return;
    }
    onPreferences({ ...preferences, showOutline: !preferences.showOutline });
  }

  function closeOutline(): void {
    if (narrowWindow) { setOutlineDrawerOpen(false); return; }
    onPreferences({ ...preferences, showOutline: false });
  }

  const [recent, setRecent] = useState<RecentDocument[]>([]);
  const [recentError, setRecentError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [spellingRequest, setSpellingRequest] = useState(0);
  const [menuSearchOpen, setMenuSearchOpen] = useState(false);
  const [menuQuery, setMenuQuery] = useState('');
  const [writingTool, setWritingTool] = useState<WritingTool | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [chromeReady, setChromeReady] = useState(false);
  useEffect(() => {
    if (!editor || chromeReady) return;
    const frame = requestAnimationFrame(() => setChromeReady(true));
    return () => cancelAnimationFrame(frame);
  }, [editor, chromeReady]);
  useLayoutEffect(() => {
    if (!chromeReady) return;
    const menu = props.menuHost?.querySelector('[role="menubar"]');
    if (!menu) return;
    const wideWindow = matchMedia('(min-width: 1100px)');
    const updateOrientation = () => menu.setAttribute('aria-orientation', preferences.interfaceStyle === 'rail' && wideWindow.matches ? 'vertical' : 'horizontal');
    updateOrientation();
    wideWindow.addEventListener('change', updateOrientation);
    return () => wideWindow.removeEventListener('change', updateOrientation);
  }, [props.menuHost, preferences.interfaceStyle, chromeReady]);
  const toolSelection = useRef<{
    surface: NonNullable<NonNullable<ReturnType<typeof useDocxEditor>>['surface']>;
    selection: ReturnType<NonNullable<NonNullable<ReturnType<typeof useDocxEditor>>['surface']>['state']>['selection'];
    scope: ReturnType<Editor['getActiveScope']>;
  } | null>(null);

  function openToolFinder(): void {
    const surface = editor?.surface;
    surface?.flushPendingInput();
    toolSelection.current = surface && editor ? { surface, selection: surface.state().selection, scope: editor.getActiveScope() } : null;
    setMenuQuery('');
    setMenuSearchOpen(true);
  }

  function restoreToolSelection(): void {
    const saved = toolSelection.current;
    if (!editor || !saved || editor.surface !== saved.surface) return;
    editor.setActiveScope(saved.scope);
    saved.surface.setSelection(saved.selection);
  }

  function runMenuCommand(run: () => unknown): void {
    setMenuSearchOpen(false);
    requestAnimationFrame(() => {
      restoreToolSelection();
      run();
    });
  }

  function runFormattingCommand(command: Parameters<Editor['exec']>[0]): void {
    if (!editor) return;
    const result = editor.exec(command);
    if (!result.ok) { setNotice('This formatting cannot be applied at the current selection.'); return; }
    editor.focus();
  }


  const menuCommands = [
    { label: 'New document', shortcut: 'Ctrl+N', run: () => void session.newDocument() },
    { label: 'Open document', shortcut: 'Ctrl+O', run: () => void session.open() },
    { label: 'Save document', shortcut: 'Ctrl+S', run: () => void session.save() },
    { label: 'Save as', shortcut: '', run: () => void session.saveAs() },
    { label: 'Export DOCX', shortcut: 'Ctrl+Shift+S', run: () => void session.exportCopy() },
    { label: 'Check Spelling And Grammar', shortcut: 'Ctrl+Alt+X', run: () => setSpellingRequest((value) => value + 1) },
    { label: 'Find in document', shortcut: 'Ctrl+F', run: () => props.onFind() },
    { label: 'Find and replace', shortcut: 'Ctrl+Shift+I', run: () => props.onFind(true) },
    { label: 'Bold', shortcut: 'Ctrl+B', run: () => runFormattingCommand({ type: 'toggleMark', mark: 'bold' }) },
    { label: 'Italic', shortcut: 'Ctrl+I', run: () => runFormattingCommand({ type: 'toggleMark', mark: 'italic' }) },
    { label: 'Underline', shortcut: 'Ctrl+U', run: () => runFormattingCommand({ type: 'toggleMark', mark: 'underline' }) },
    { label: 'Strikethrough', shortcut: '', run: () => runFormattingCommand({ type: 'toggleMark', mark: 'strike' }) },
    { label: 'Superscript', shortcut: editorShortcuts.get('script.super') ?? '', run: () => runFormattingCommand({ type: 'toggleMark', mark: 'superscript' }) },
    { label: 'Subscript', shortcut: editorShortcuts.get('script.sub') ?? '', run: () => runFormattingCommand({ type: 'toggleMark', mark: 'subscript' }) },
    { label: 'Align left', shortcut: editorShortcuts.get('alignment.left') ?? '', run: () => runFormattingCommand({ type: 'setAlignment', align: 'left' }) },
    { label: 'Align center', shortcut: editorShortcuts.get('alignment.center') ?? '', run: () => runFormattingCommand({ type: 'setAlignment', align: 'center' }) },
    { label: 'Align right', shortcut: editorShortcuts.get('alignment.right') ?? '', run: () => runFormattingCommand({ type: 'setAlignment', align: 'right' }) },
    { label: 'Justify', shortcut: editorShortcuts.get('alignment.justify') ?? '', run: () => runFormattingCommand({ type: 'setAlignment', align: 'justify' }) },
    { label: 'Bulleted list', shortcut: '', run: () => runFormattingCommand({ type: 'toggleList', kind: 'bullet' }) },
    { label: 'Numbered list', shortcut: '', run: () => runFormattingCommand({ type: 'toggleList', kind: 'ordered' }) },
    { label: 'Increase indent', shortcut: 'Ctrl+M', run: () => runFormattingCommand({ type: 'adjustIndent', direction: 'increase' }) },
    { label: 'Decrease indent', shortcut: 'Ctrl+Shift+M', run: () => runFormattingCommand({ type: 'adjustIndent', direction: 'decrease' }) },
    { label: 'Clear formatting', shortcut: '', run: () => runFormattingCommand({ type: 'clearFormatting' }) },
    { label: 'Word count', shortcut: '', run: props.onWordCount },
    { label: 'Insert date and time', shortcut: '', run: () => setWritingTool('date') },
    { label: 'Special characters', shortcut: '', run: () => setWritingTool('symbols') },
    { label: 'Insert custom table', shortcut: '', run: () => setWritingTool('table') },
    { label: 'Math equation', shortcut: '', run: () => setWritingTool('math') },
    { label: 'Edit header', shortcut: '', run: () => editFurniture('header') },
    { label: 'Edit footer', shortcut: '', run: () => editFurniture('footer') },
    { label: 'Go to page', shortcut: 'Ctrl+G', run: props.onGoToPage },
    { label: 'Document outline', shortcut: '', run: toggleOutline },
    { label: 'Focus mode', shortcut: 'Ctrl+Shift+F', run: props.onFocusMode },
    { label: 'Settings', shortcut: 'Ctrl+,', run: props.onSettings },
    { label: 'Keyboard shortcuts', shortcut: 'Ctrl+/', run: props.onShortcuts }
  ].filter((command) => command.label.toLowerCase().includes(menuQuery.trim().toLowerCase()));

  function editFurniture(position: 'header' | 'footer'): void {
    if (!editor) return;
    const result = editor.exec({ type: 'editHeaderFooter', position });
    if (!result.ok) { setNotice('The header or footer cannot be edited at this location.'); return; }
    requestAnimationFrame(() => editor.focus());
  }

  useEffect(() => {
    const pasteInline = (event: ClipboardEvent): void => {
      if (!editor?.surface || !(event.target instanceof Element) || !event.target.closest('.document-stage') || event.target.closest('.find-panel')) return;
      const clipboard = event.clipboardData;
      const text = clipboard?.getData('text/plain');
      if (!clipboard || !text || clipboard.files.length > 0) return;
      const surface = editor.surface;
      surface.flushPendingInput();
      const scope = editor.getActiveScope();
      if (scope.kind !== 'body' && scope.kind !== 'headerFooter') return;
      const part = surface.session.partFor(scope);
      const selection = surface.state().selection;
      const paragraphs = surface.session.paragraphIdsIn(scope);
      const anchorIndex = paragraphs.indexOf(selection.anchor.paragraphId);
      const headIndex = paragraphs.indexOf(selection.head.paragraphId);
      const end = anchorIndex > headIndex || (anchorIndex === headIndex && selection.anchor.offset > selection.head.offset) ? selection.anchor : selection.head;
      const tailLength = part ? Math.max(0, (paragraphTextOf(part, end.paragraphId)?.length ?? 0) - end.offset) : 0;
      const followingParagraphs = paragraphs.slice(Math.max(anchorIndex, headIndex) + 1);
      const revision = surface.session.packageRevision();
      let html = clipboard.getData('text/html') || undefined;
      let pastedText = text;
      const singleLineText = text.replace(/[\r\n]+$/, '');
      if (html && !/[\r\n]/.test(singleLineText)) {
        const body = new DOMParser().parseFromString(html, 'text/html').body;
        const blockSelector = 'p,div,h1,h2,h3,h4,h5,h6,blockquote,pre';
        const blocks = Array.from(body.querySelectorAll(blockSelector));
        const textBlocks = blocks.filter((block) => block.textContent?.trim() && !block.querySelector(blockSelector));
        const hasStructuredContent = Boolean(body.querySelector('table,ul,ol,img,svg,math,hr,canvas'));
        const hasLineBreaks = textBlocks.some((block) => block.querySelector('br'));
        if (!hasStructuredContent && !hasLineBreaks && textBlocks.length <= 1) {
          let removedEmptyBlocks = false;
          for (const block of blocks.reverse()) {
            if (!block.textContent?.trim()) { block.remove(); removedEmptyBlocks = true; }
          }
          for (const fragment of body.querySelectorAll('[data-docx-fragment-end]')) {
            // A Single Copied Text Paragraph Must Not Insert Its Paragraph Ending.
            fragment.setAttribute('data-docx-fragment-end', 'open');
            if (removedEmptyBlocks) fragment.removeAttribute('data-docx-fragment');
          }
          pastedText = singleLineText;
          html = body.innerHTML;
        }
      }
      else if (!html && /^[^\r\n]+\r?\n$/.test(text) && selection.anchor.paragraphId === selection.head.paragraphId && Math.max(selection.anchor.offset, selection.head.offset) > 0) {
        pastedText = singleLineText;
      }
      // Complete Text Paste And Selection Placement In One Event, Before Further Typing.
      const result = editor.exec({ type: 'paste', text: pastedText, ...(html ? { html } : {}) });
      if (!result.ok) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!part || anchorIndex < 0 || headIndex < 0 || surface.session.packageRevision() === revision) return;
      const updated = surface.session.paragraphIdsIn(scope);
      const positions = new Map(updated.map((id, index) => [id, index]));
      const following = followingParagraphs.find((id) => positions.has(id));
      const lastIndex = following ? positions.get(following)! - 1 : updated.length - 1;
      const paragraphId = updated[lastIndex];
      if (!paragraphId) return;
      const updatedPart = surface.session.partFor(scope);
      if (!updatedPart) return;
      const length = paragraphTextOf(updatedPart, paragraphId)?.length;
      if (length === undefined || length < tailLength) return;
      const position = { paragraphId, offset: length - tailLength };
      surface.setSelection({ anchor: position, head: position });
      surface.revealPosition(position, { block: 'centerIfNeeded' });
    };
    window.addEventListener('paste', pasteInline, true);
    return () => window.removeEventListener('paste', pasteInline, true);
  }, [editor]);

  useEffect(() => {
    const searchMenus = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.code !== 'Slash' || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      openToolFinder();
    };
    window.addEventListener('keydown', searchMenus);
    return () => window.removeEventListener('keydown', searchMenus);
  }, [editor]);

  async function exportText(): Promise<void> {
    if (!editor || exporting) return;
    setExporting(true);
    try {
      const text = editor.query({ type: 'paragraphs' }).map((paragraph) => paragraph.text).join('\n');
      const filename = await exportPlainText(text, state.token);
      if (filename) setNotice(`Exported ${filename}`);
    } catch (error: unknown) { setNotice(error instanceof Error ? error.message : String(error)); }
    finally { setExporting(false); }
  }

  useEffect(() => {
    let disposed = false;
    let idleHandle: number | undefined;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      void recentDocuments()
        .then((files) => { if (!disposed) { setRecent(files); setRecentError(null); } })
        .catch(() => { if (!disposed) setRecentError('Recent files could not be loaded.'); });
    };
    if (typeof window.requestIdleCallback === 'function') {
      idleHandle = window.requestIdleCallback(refresh, { timeout: 1500 });
    } else {
      fallbackTimer = setTimeout(refresh, 1500);
    }
    window.addEventListener('insyndoc:recent-changed', refresh);
    return () => {
      disposed = true;
      if (idleHandle !== undefined && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idleHandle);
      if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
      window.removeEventListener('insyndoc:recent-changed', refresh);
    };
  }, []);

  useEffect(() => { if (props.focusMode) editor?.focus(); }, [props.focusMode, editor]);

  useEffect(() => {
    if (!editor) return;
    return observePageCount(editor, props.onPageCount);
  }, [editor, props.onPageCount]);

  useEffect(() => {
    if (!editor || !preferences.showWordCount) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let version = 0;
    let disposed = false;
    const scheduleStatistics = () => {
      const request = ++version;
      clearTimeout(timer);
      timer = setTimeout(() => {
        const text = editor.query({ type: 'paragraphs' }).map((paragraph) => paragraph.text).join('\n');
        if (text.length === 0) {
          if (!disposed && request === version) props.onStatistics({ words: 0, characters: 0, charactersWithoutSpaces: 0 });
          return;
        }
        void countDocumentText(text).then((statistics) => {
          if (!disposed && request === version) props.onStatistics(statistics);
        }).catch(() => undefined);
      }, 300);
    };
    scheduleStatistics();
    const stopChange = editor.on('change', scheduleStatistics);
    return () => { disposed = true; clearTimeout(timer); stopChange(); };
  }, [editor, props.onStatistics, preferences.showWordCount]);

  const menus = <div className={`docx-editor docs-menu ${props.theme === 'dark' ? 'dark' : ''}`} onKeyDownCapture={(event) => {
    if (preferences.interfaceStyle !== 'rail' || !matchMedia('(min-width: 1100px)').matches) return;
    if (!(event.target instanceof HTMLElement) || !event.target.classList.contains('docx-menubar__trigger')) return;
    const mappedKey = event.key === 'ArrowDown' ? 'ArrowRight' : event.key === 'ArrowUp' ? 'ArrowLeft' : null;
    if (!mappedKey) return;
    event.preventDefault();
    event.stopPropagation();
    // The Editor Menu Exposes Horizontal Keyboard Navigation Only.
    event.target.dispatchEvent(new KeyboardEvent('keydown', { key: mappedKey, bubbles: true }));
  }}>
    <DocxEditor.Menu preset={false} t={translate} reportIssue={false} overflow={preferences.interfaceStyle !== 'rail'}>
      <DocxEditor.Menu.File preset={false} icon={<Icon name="document" size={18}/>}>
        <MenuAction icon={<Icon name="newDocument" size={18}/>} onSelect={() => void session.newDocument()} shortcut="Ctrl+N">New</MenuAction>
        <MenuAction icon={<Icon name="folder" size={18}/>} onSelect={() => void session.open()} shortcut="Ctrl+O">Open</MenuAction>
        <DocxEditor.Menu.Submenu label="Open recent" paths={tableChromeIconPaths('file_upload')}>
          {recentError && <DocxEditor.Menu.Row disabled>{recentError}</DocxEditor.Menu.Row>}
          {recent.length === 0 && !recentError && <DocxEditor.Menu.Row disabled>No recent documents</DocxEditor.Menu.Row>}
          {recent.map((file) => <MenuAction icon={<Icon name="document" size={18}/>} key={file.token} disabled={!file.available} title={!file.available ? 'This file was moved or is unavailable.' : undefined}
            onSelect={() => void session.openRecent(file.token)}><span className="recent-document"><strong>{file.name}</strong><small>{file.path}</small></span></MenuAction>)}
          {recent.length > 0 && <><DocxEditor.Menu.Separator/><MenuAction icon={<Icon name="trash" size={18}/>} onSelect={() => {
            void clearRecentDocuments().then(() => { setRecent([]); setRecentError(null); }).catch(() => setRecentError('Recent files could not be cleared.'));
          }}>Clear recent files</MenuAction></>}
        </DocxEditor.Menu.Submenu>
        <DocxEditor.Menu.Separator/>
        <MenuAction icon={<Icon name="save" size={18}/>} onSelect={() => void session.save()} shortcut="Ctrl+S">Save</MenuAction>
        <MenuAction icon={<Icon name="save" size={18}/>} onSelect={() => void session.saveAs()}>Save as...</MenuAction>
        <MenuAction icon={<Icon name="download" size={18}/>} onSelect={() => void session.exportCopy()} shortcut="Ctrl+Shift+S">Export DOCX</MenuAction>
        <MenuAction icon={<Icon name="document" size={18}/>} disabled={exporting} onSelect={() => void exportText()}>Export plain text</MenuAction>
        <DocxEditor.Menu.Separator/>
        <MenuAction icon={<Icon name="document" size={18}/>} onSelect={() => setTemplatesOpen(true)}>Templates</MenuAction>
        <MenuAction icon={<Icon name="pages" size={18}/>} onSelect={() => setHistoryOpen(true)}>Version history</MenuAction>
        <DocxEditor.Menu.Separator/><DocxEditor.Menu.PageSetup/>
      </DocxEditor.Menu.File>
      <DocxEditor.Menu.Menu id="edit" label="Edit" preset={false} icon={<Icon name="edit" size={18}/>}>
        <DocxEditor.Menu.Item slotId="history.undo" labelKey="formattingBar.undo" shortcutKey="shortcut.history.undo"/><DocxEditor.Menu.Item slotId="history.redo" labelKey="formattingBar.redo" shortcutKey="shortcut.history.redo"/>
        <DocxEditor.Menu.Separator/><MenuAction icon={<Icon name="selectAll" size={18}/>} onSelect={() => editor?.exec({ type: 'selectAll' })} shortcut="Ctrl+A">Select all</MenuAction>
        <MenuAction icon={<Icon name="search" size={18}/>} onSelect={() => props.onFind()} shortcut="Ctrl+F">Find</MenuAction>
        <MenuAction icon={<Icon name="replace" size={18}/>} onSelect={() => props.onFind(true)} shortcut="Ctrl+Shift+I">Find and replace</MenuAction>
      </DocxEditor.Menu.Menu>
      <DocxEditor.Menu.Menu id="view" label="View" preset={false} icon={<Icon name="monitor" size={18}/>}>
        <MenuAction icon={<Icon name="pages" size={18}/>} active={state.view === 'pages'} onSelect={() => session.setView('pages')}>Separate pages</MenuAction>
        <MenuAction icon={<Icon name="page" size={18}/>} active={state.view === 'continuous'} onSelect={() => session.setView('continuous')}>Continuous</MenuAction>
        <DocxEditor.Menu.Separator/>
        <MenuAction icon={<Icon name="outline" size={18}/>} active={outlineVisible} onSelect={toggleOutline}>Document outline</MenuAction>
        <MenuAction icon={<Icon name="ruler" size={18}/>} active={preferences.showRuler} onSelect={() => onPreferences({ ...preferences, showRuler: !preferences.showRuler })}>Show ruler</MenuAction>
        <DocxEditor.Menu.Item slotId="review.paragraphMarks" shortcutKey="shortcut.review.paragraphMarks"/>
        <DocxEditor.Menu.Item slotId="review.bookmarks"/>
        <MenuAction icon={<Icon name="focus" size={18}/>} active={props.focusMode} onSelect={props.onFocusMode} shortcut="Ctrl+Shift+F">Focus mode</MenuAction>
        <DocxEditor.Menu.Separator/><MenuAction icon={<Icon name="goToPage" size={18}/>} onSelect={props.onGoToPage} shortcut="Ctrl+G">Go to page</MenuAction>
      </DocxEditor.Menu.Menu>
      <DocxEditor.Menu.Insert icon={<Icon name="table" size={18}/>}>
        <DocxEditor.Menu.Item slotId="insert.footnote" shortcutKey="shortcut.insert.footnote"/>
        <DocxEditor.Menu.Item slotId="insert.endnote" shortcutKey="shortcut.insert.endnote"/>
        <DocxEditor.Menu.Item slotId="insert.pageBreak" shortcutKey="shortcut.insert.pageBreak"/>
        <DocxEditor.Menu.Separator/>
        <MenuAction icon={<Icon name="calendar" size={18}/>} onSelect={() => setWritingTool('date')}>Date and time</MenuAction>
        <MenuAction icon={<Icon name="symbols" size={18}/>} onSelect={() => setWritingTool('symbols')}>Special characters</MenuAction>
        <MenuAction icon={<Icon name="math" size={18}/>} onSelect={() => setWritingTool('math')}>Math equation</MenuAction>
        <MenuAction icon={<Icon name="table" size={18}/>} onSelect={() => setWritingTool('table')}>Custom table</MenuAction>
        <DocxEditor.Menu.Submenu label="Headers and footers" paths={tableChromeIconPaths('vertical_align_top')}>
          <MenuAction icon={<Icon name="header" size={18}/>} onSelect={() => editFurniture('header')}>Edit header</MenuAction>
          <MenuAction icon={<Icon name="footer" size={18}/>} onSelect={() => editFurniture('footer')}>Edit footer</MenuAction>
          <MenuAction icon={<Icon name="document" size={18}/>} disabled={!furniture?.editing} onSelect={() => editor?.exec({ type: 'exitHeaderFooter' })}>Return to document</MenuAction>
        </DocxEditor.Menu.Submenu>
        <DocxEditor.Menu.Submenu label="Page number fields" paths={tableChromeIconPaths('format_list_numbered')}>
          <DocxEditor.Menu.Item slotId="insert.pageNumber"/>
          <DocxEditor.Menu.Item slotId="insert.totalPages"/>
          <DocxEditor.Menu.Item slotId="insert.pageXofY"/>
        </DocxEditor.Menu.Submenu>
      </DocxEditor.Menu.Insert>
      <DocxEditor.Menu.Format icon={<Icon name="ruler" size={18}/>}>
        <DocxEditor.Menu.Item slotId="text.bold" labelKey="formattingBar.bold" shortcutKey="shortcut.text.bold"/>
        <DocxEditor.Menu.Item slotId="text.italic" labelKey="formattingBar.italic" shortcutKey="shortcut.text.italic"/>
        <DocxEditor.Menu.Item slotId="text.underline" labelKey="formattingBar.underline" shortcutKey="shortcut.text.underline"/>
        <DocxEditor.Menu.Item slotId="alignment.left" shortcutKey="shortcut.alignment.left"/>
        <DocxEditor.Menu.Item slotId="alignment.center" shortcutKey="shortcut.alignment.center"/>
        <DocxEditor.Menu.Item slotId="alignment.right" shortcutKey="shortcut.alignment.right"/>
        <DocxEditor.Menu.Item slotId="alignment.justify" shortcutKey="shortcut.alignment.justify"/>
        <DocxEditor.Menu.Item slotId="direction.ltr" shortcutKey="shortcut.direction.ltr"/>
        <DocxEditor.Menu.Item slotId="direction.rtl" shortcutKey="shortcut.direction.rtl"/>
        <DocxEditor.Menu.Item slotId="format.painter" labelKey="formattingBar.formatPainter" shortcutKey="shortcut.format.painter"/>
        <DocxEditor.Menu.Separator/>
        <DocxEditor.Menu.Submenu label="Text position" paths={tableChromeIconPaths('superscript')}>
          <DocxEditor.Menu.Item slotId="script.super" labelKey="formattingBar.superscript" shortcutKey="shortcut.script.super"/>
          <DocxEditor.Menu.Item slotId="script.sub" labelKey="formattingBar.subscript" shortcutKey="shortcut.script.sub"/>
        </DocxEditor.Menu.Submenu>
      </DocxEditor.Menu.Format>
      <DocxEditor.Menu.Menu id="tools" label="Tools" preset={false} icon={<Icon name="spelling" size={18}/>}>
        <MenuAction icon={<Icon name="spelling" size={18}/>} onSelect={() => setSpellingRequest((value) => value + 1)} shortcut="Ctrl+Alt+X" disabled={!preferences.checkSpelling}>Check Spelling And Grammar</MenuAction>
        <MenuAction icon={<Icon name="wordCount" size={18}/>} onSelect={props.onWordCount}>Word count</MenuAction>
        <MenuAction icon={<Icon name="keyboard" size={18}/>} onSelect={props.onShortcuts} shortcut="Ctrl+/">Keyboard shortcuts</MenuAction>
        <MenuAction icon={<Icon name="replace" size={18}/>} onSelect={() => props.onFind(true)} shortcut="Ctrl+Shift+I">Find and replace</MenuAction>
        <DocxEditor.Menu.Separator/><MenuAction icon={<Icon name="settings" size={18}/>} onSelect={props.onSettings} shortcut="Ctrl+,">Settings</MenuAction>
      </DocxEditor.Menu.Menu>
      <DocxEditor.Menu.Menu id="help" label="Help" preset={false} icon={<Icon name="info" size={18}/>}>
        <MenuAction icon={<Icon name="search" size={18}/>} onSelect={() => { openToolFinder(); }} shortcut="Alt+/">Search the menus</MenuAction>
        <MenuAction icon={<Icon name="keyboard" size={18}/>} onSelect={props.onShortcuts} shortcut="Ctrl+/">Keyboard shortcuts</MenuAction>
      </DocxEditor.Menu.Menu>
    </DocxEditor.Menu>
  </div>;

  return <>
    {chromeReady && props.menuHost && createPortal(menus, props.menuHost)}
    <div className="toolbar-shell">{chromeReady ? <DocxEditor.Toolbar t={translate} className="docs-toolbar" onSave={() => void session.save()}>
      {['history', 'zoom', 'styles', 'font', 'text', 'script', 'alignment', 'list', 'format', 'review'].map((id) => <DocxEditor.Toolbar.Group key={id} id={id} hidden/>)}
      <DocxEditor.Toolbar.Group id="docs-search" label="Search" pinned>
        <button className="toolbar-menu-search" aria-label="Menus" title="Search the menus (Alt+/)" onClick={() => { openToolFinder(); }}><Icon name="search" size={17}/></button>
      </DocxEditor.Toolbar.Group>
      <DocxEditor.Toolbar.Group id="docs-history" label="History" after="docs-search"><DocxEditor.Toolbar.Undo/><DocxEditor.Toolbar.Redo/><DocxEditor.Toolbar.Button slotId="format.painter"/></DocxEditor.Toolbar.Group>
      {props.zoomHost && createPortal(<DocxEditor.Toolbar.Zoom/>, props.zoomHost)}
      <DocxEditor.Toolbar.Group id="docs-style" label="Paragraph style" after="docs-history"><ParagraphStylePicker/></DocxEditor.Toolbar.Group>
      <DocxEditor.Toolbar.Group id="docs-font" label="Font" after="docs-style"><DocxEditor.Toolbar.FontFamily/><DocxEditor.Toolbar.FontSize/></DocxEditor.Toolbar.Group>
      <DocxEditor.Toolbar.Group id="docs-text" label="Text formatting" after="docs-font"><DocxEditor.Toolbar.Bold/><DocxEditor.Toolbar.Italic/><DocxEditor.Toolbar.Underline/><DocxEditor.Toolbar.FontColor/><DocxEditor.Toolbar.Highlight/></DocxEditor.Toolbar.Group>
      <DocxEditor.Toolbar.Group id="docs-insert" label="Insert" after="docs-paragraph"><DocxEditor.Toolbar.Link/><DocxEditor.Toolbar.ImageInsert/><DocxEditor.Toolbar.TableInsert/></DocxEditor.Toolbar.Group>
      <DocxEditor.Toolbar.Group id="docs-paragraph" label="Paragraph formatting" after="docs-text"><DocxEditor.Toolbar.Alignment/><DocxEditor.Toolbar.LineSpacing/><DocxEditor.Toolbar.BulletList/><DocxEditor.Toolbar.NumberedList/><DocxEditor.Toolbar.Outdent/><DocxEditor.Toolbar.Indent/><DocxEditor.Toolbar.ClearFormatting/></DocxEditor.Toolbar.Group>
      <DocxEditor.Toolbar.Group id="docs-script" label="More text formatting" after="docs-insert"><DocxEditor.Toolbar.Strike/><DocxEditor.Toolbar.Superscript/><DocxEditor.Toolbar.Subscript/></DocxEditor.Toolbar.Group>
    </DocxEditor.Toolbar> : <div className="docs-toolbar" aria-hidden="true"/>}<div className="toolbar-end">
      {!props.focusMode && <button className={`icon-button ${outlineVisible ? 'active' : ''}`} aria-label="Toggle document outline" aria-pressed={outlineVisible} title="Document outline" onClick={toggleOutline}><Icon name="outline" size={18}/></button>}
      <button className="icon-button" aria-label="Hide menus" title="Hide menus (Ctrl+Shift+F)" onClick={props.onFocusMode}><Icon name="arrowUp" size={18}/></button>
    </div></div>
    <Modal open={menuSearchOpen} title="Search the menus" onClose={() => setMenuSearchOpen(false)} className="menu-search-modal">
      <div className="menu-search-input"><Icon name="search" size={19}/><input autoFocus aria-label="Search the menus" placeholder="Search for a tool or action" value={menuQuery} onChange={(event) => setMenuQuery(event.target.value)} onKeyDown={(event) => {
        if (event.key === 'ArrowDown') { event.preventDefault(); document.querySelector<HTMLButtonElement>('.menu-search-results button')?.focus(); return; }
        if (event.key !== 'Enter' || !menuCommands.length) return;
        event.preventDefault(); runMenuCommand(menuCommands[0].run);
      }}/><kbd>Alt+/</kbd></div>
      <div className="menu-search-results" onKeyDown={(event) => {
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
        const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
        let next: number;
        if (event.key === 'ArrowDown') next = (current + 1) % buttons.length;
        else if (event.key === 'ArrowUp') next = (current - 1 + buttons.length) % buttons.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = buttons.length - 1;
        else return;
        event.preventDefault();
        buttons[next]?.focus();
      }}>{menuCommands.map((command) => <button key={command.label} onClick={() => { runMenuCommand(command.run); }}><span>{command.label}</span><kbd>{command.shortcut}</kbd></button>)}{menuCommands.length === 0 && <p>No matching tools. Try another search.</p>}</div>
    </Modal>
    {chromeReady && <Spelling preferences={preferences} onPreferences={onPreferences} request={spellingRequest} documentKey={`${state.token}:${state.busy}`}/>}
    <WritingTools tool={writingTool} onClose={() => setWritingTool(null)}/>
    {templatesOpen && <Suspense fallback={null}><TemplateGallery session={session} onClose={() => setTemplatesOpen(false)}/></Suspense>}
    {historyOpen && <Suspense fallback={null}><VersionHistory session={session} onClose={() => setHistoryOpen(false)}/></Suspense>}
    {furniture?.editing && <div className="header-footer-strip"><span>Editing {furniture.editing === 'header' ? 'header' : 'footer'}</span><span>Insert page numbers from the insert menu.</span><button onClick={() => editor?.exec({ type: 'exitHeaderFooter' })}>Return to document</button></div>}
    {props.findOpen && <FindPanel replaceMode={props.replaceMode} request={props.findRequest} onClose={props.onCloseFind}/>}
    <div className="workspace-body">
      {outlineVisible && !props.focusMode && (chromeReady
        ? <><button className="outline-backdrop" aria-label="Close document outline" onClick={closeOutline}/><Outline outline={outline} onClose={closeOutline}/></>
        : <aside className="document-outline" aria-hidden="true"/>)}
      <div className="document-stage">
        {preferences.showRuler && <div className="ruler-wrap">{chromeReady && <DocxEditor.HorizontalRuler unit={preferences.rulerUnit}/>}</div>}
        <DocxEditor.Viewport className="document-viewport">
          <DocxEditor.Content/>
          {chromeReady && <><DocxEditor.HyperLink/><DocxEditor.ContentControl/><DocxEditor.Equation/><DocxEditor.ContextMenu/></>}
          <DocxEditor.OpenFailure/>
        </DocxEditor.Viewport>
      </div>
    </div>
    {notice && <div className="workspace-notice" role="status"><span>{notice}</span><button className="icon-button" aria-label="Dismiss notification" onClick={() => setNotice(null)}><Icon name="close" size={16}/></button></div>}
  </>;
}

function EditorWorkspace(props: WorkspaceProps) {
  const initialDocument = useMemo(() => {
    const startup = props.session.startupDocument();
    if (startup && !startup.importFormat) {
      const bytes = new Uint8Array(startup.bytes);
      if (bytes.byteLength > 0) {
        props.session.adoptStartupDocument(startup);
        return bytes;
      }
    }
    return createBlankDocument();
  }, [props.session]);
  return <div className={`docx-editor docs-editor ${props.theme === 'dark' ? 'dark' : ''}`}>
    <DocxEditor.Root document={initialDocument} fonts={localFonts} mode="edit" colorMode={props.theme} translate={translate}
      onReady={(editor) => props.onReady(editor, createEditorAdapter(editor))}
      onChange={(change) => { if (!change.source) props.session.changed(); }}>
      <WorkspaceContent {...props}/>
    </DocxEditor.Root>
  </div>;
}

export default memo(EditorWorkspace);
