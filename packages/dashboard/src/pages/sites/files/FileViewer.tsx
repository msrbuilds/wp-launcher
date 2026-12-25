import { useEffect, useRef, useState } from 'react';
import { basicSetup } from 'codemirror';
import { Compartment, EditorState, type Text } from '@codemirror/state';
import { indentUnit } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { openSearchPanel } from '@codemirror/search';
import { php } from '@codemirror/lang-php';
import { javascript } from '@codemirror/lang-javascript';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { json } from '@codemirror/lang-json';
import { oneDark } from '@codemirror/theme-one-dark';
import { ArrowLeft, Download, File, Save, Search, WrapText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTheme } from '@/context/ThemeContext';
import { decode, download, encode, preview, request } from './files';

export interface OpenFile {
  path: string;
  name: string;
  data: string;
  revision: string;
}

function language(name: string) {
  switch (name.split('.').pop()?.toLowerCase()) {
    case 'php': case 'phtml': return php();
    case 'js': case 'jsx': case 'mjs': return javascript({ jsx: true });
    case 'ts': case 'tsx': return javascript({ typescript: true, jsx: true });
    case 'css': return css();
    case 'html': case 'htm': return html();
    case 'json': return json();
    default: return [];
  }
}

interface Props {
  siteId: string;
  file: OpenFile;
  onBack: () => void;
  onDirty: (dirty: boolean) => void;
  onSaving: (saving: boolean) => void;
}

export default function FileViewer({ siteId, file, onBack, onDirty, onSaving }: Props) {
  const [{ text, image }] = useState(() => preview(file.name, file.data));
  const { resolved } = useTheme();
  const parent = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [revision, setRevision] = useState(file.revision);
  const saved = useRef<Text | null>(null);
  const [wrapping] = useState(() => new Compartment());
  const [wrap, setWrap] = useState(false);
  const [position, setPosition] = useState('Ln 1, Col 1');
  const newline = text?.includes('\r\n') ? '\r\n' : text?.includes('\r') ? '\r' : '\n';

  useEffect(() => {
    if (!parent.current || text === undefined) return;
    const editor = new EditorView({
      parent: parent.current,
      doc: text.replace(/\r\n?/g, '\n'),
      extensions: [
        basicSetup, language(file.name), resolved === 'dark' ? oneDark : [],
        wrapping.of([]),
        EditorState.tabSize.of(4),
        indentUnit.of(file.name.endsWith('.php') ? '\t' : '  '),
        EditorView.contentAttributes.of({ 'aria-label': 'Editing ' + file.name }),
        EditorView.theme({
          '&': { height: '100%', fontSize: '14px' },
          '.cm-scroller': { overflow: 'auto', fontFamily: 'var(--font-mono)' },
          '.cm-content': { padding: '12px 0' },
          '.cm-line': { padding: '0 12px' },
        }),
        EditorView.updateListener.of(update => {
          if (update.selectionSet || update.docChanged) {
            const head = update.state.selection.main.head;
            const line = update.state.doc.lineAt(head);
            setPosition(`Ln ${line.number}, Col ${head - line.from + 1}`);
          }
          if (!update.docChanged) return;
          const changed = !saved.current?.eq(update.state.doc);
          setDirty(changed);
          onDirty(changed);
        }),
      ],
    });
    view.current = editor;
    saved.current = editor.state.doc;
    editor.focus();
    return () => editor.destroy();
    // Keep this document and its undo history mounted until the viewer closes.
  }, []);

  function currentText() {
    return view.current!.state.doc.sliceString(0, undefined, newline);
  }

  async function save() {
    if (saving || !dirty || !view.current) return;
    const document = view.current.state.doc;
    setSaving(true);
    onSaving(true);
    setError('');
    try {
      const bytes = new TextEncoder().encode(document.sliceString(0, undefined, newline));
      if (bytes.length > 2 * 1024 * 1024) throw new Error('Edits are limited to 2 MB. Download your changes instead.');
      const result = await request<{ revision: string }>(siteId, {
        action: 'save', path: file.path, data: encode(bytes), revision,
      });
      saved.current = document;
      setRevision(result.revision);
      const changed = !document.eq(view.current.state.doc);
      setDirty(changed);
      onDirty(changed);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
      onSaving(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void save();
      }
    }}>
      <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-3 py-2">
        <Button variant="ghost" size="sm" disabled={saving} onClick={onBack}><ArrowLeft /> Files</Button>
        <span className="min-w-24 flex-1 truncate font-mono text-sm" title={file.path}>{file.name}</span>
        {text !== undefined && <>
          <span className="text-xs text-muted-foreground" role="status">{dirty ? 'Unsaved' : revision !== file.revision ? 'Saved' : 'UTF-8'}</span>
          <Button title="Wrap lines" size="icon-sm" variant={wrap ? 'secondary' : 'ghost'} aria-pressed={wrap}
            onClick={() => {
              view.current?.dispatch({ effects: wrapping.reconfigure(wrap ? [] : EditorView.lineWrapping) });
              setWrap(!wrap);
            }}><WrapText /></Button>
          <Button title="Find and replace" size="icon-sm" variant="ghost" onClick={() => openSearchPanel(view.current!)}><Search /></Button>
        </>}
        <Button size="icon-sm" variant="ghost" title={dirty ? 'Download edits' : 'Download'}
          onClick={() => download(file.name, text === undefined ? decode(file.data) : new TextEncoder().encode(currentText()))}>
          <Download />
        </Button>
        {text !== undefined && <Button size="sm" disabled={!dirty || saving} onClick={save} title="Save (Ctrl/⌘ + S)">
          <Save /> {saving ? 'Saving…' : 'Save'}
        </Button>}
      </div>
      {error && <div role="alert" className="border-b p-3 text-sm text-destructive">{error}</div>}
      {text !== undefined
        ? <>
            <div className="min-h-0 flex-1 overflow-hidden" ref={parent} />
            <footer className="flex items-center gap-4 border-t bg-muted/30 px-4 py-2 text-xs text-muted-foreground">
              <span className="tabular-nums">{position}</span>
              <span className="ml-auto">UTF-8</span>
              <span>{newline === '\r\n' ? 'CRLF' : newline === '\r' ? 'CR' : 'LF'}</span>
            </footer>
          </>
        : <div className="grid min-h-0 flex-1 place-items-center overflow-auto bg-muted/20 p-6">
            {image ? <img className="max-h-full max-w-full object-contain" src={image} alt={file.name} />
              : <div className="text-center text-sm text-muted-foreground">
                  <File className="mx-auto mb-4 size-12" />
                  The editor supports UTF-8 text up to 2 MB. Download this file to open it locally.
                </div>}
          </div>}
    </div>
  );
}
