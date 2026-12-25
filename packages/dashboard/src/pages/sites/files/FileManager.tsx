import { Fragment, lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  ArrowUp, ChevronRight, ClipboardPaste, Copy, Eye, EyeOff, FilePlus2, FolderOpen,
  FolderPlus, FolderTree, HardDrive, Images, Loader2, Paintbrush, Puzzle, RefreshCw,
  Scissors, Search, Trash2, Upload, X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useConfirm } from '@/components/ConfirmDialog';
import { cn } from '@/lib/utils';
import type { Site } from '../types';
import FileList from './FileList';
import type { OpenFile } from './FileViewer';
import { decode, download, encode, type Entry, join, request } from './files';

const FileViewer = lazy(() => import('./FileViewer'));
const shortcuts = [
  ['Site root', '', HardDrive],
  ['wp-content', 'wp-content', FolderOpen],
  ['Plugins', 'wp-content/plugins', Puzzle],
  ['Themes', 'wp-content/themes', Paintbrush],
  ['Uploads', 'wp-content/uploads', Images],
] as const;

type Naming = { action: 'create' | 'mkdir' | 'rename'; entry?: Entry };
type Clipboard = { action: 'move' | 'copy'; source: string; entries: Entry[] };

export default function FileManager({ site, onClose }: { site: Site; onClose: () => void }) {
  const confirm = useConfirm();
  const uploadInput = useRef<HTMLInputElement>(null);
  const [folder, setFolder] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [selected, select] = useState<Entry[]>([]);
  const [clipboard, setClipboard] = useState<Clipboard | null>(null);
  const [naming, setNaming] = useState<Naming | null>(null);
  const [name, setName] = useState('');
  const [filter, setFilter] = useState('');
  const [hidden, setHidden] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [file, setFile] = useState<OpenFile | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const visible = entries.filter(entry => (hidden || !entry.name.startsWith('.'))
    && entry.name.toLowerCase().includes(filter.toLowerCase()));
  const parts = folder ? folder.split('/') : [];

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function close(back = false) {
    if (saving || busy) return;
    if (dirty && !await confirm({
      title: 'Discard unsaved changes?', description: file?.name, confirmText: 'Discard', variant: 'destructive',
    })) return;
    if (!back) return onClose();
    setDirty(false);
    setFile(null);
    navigate(folder);
  }

  async function run(label: string, work: () => Promise<void>) {
    if (busy) return;
    setError('');
    setNotice('');
    setBusy(label);
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  }

  async function load(path: string) {
    const result = await request<{ entries: Entry[] }>(site.id, { action: 'list', path });
    setEntries(result.entries);
    setFolder(path);
    select([]);
    if (path !== folder) setFilter('');
  }

  function navigate(path: string) {
    void run('Loading folder…', () => load(path));
  }

  useEffect(() => {
    // Defer to avoid duplicate Docker execs during Strict Mode's effect replay.
    const timer = setTimeout(() => navigate(''), 0);
    return () => clearTimeout(timer);
  }, []);

  function open(entry: Entry, downloadOnly = false) {
    const path = join(folder, entry.name);
    if (entry.type === 'folder') return navigate(path);
    void run('Reading file…', async () => {
      const result = await request<{ data: string; revision: string }>(site.id, { action: 'read', path });
      if (downloadOnly) download(entry.name, decode(result.data));
      else setFile({ ...result, name: entry.name, path });
    });
  }

  function promptName(action: Naming['action'], entry?: Entry) {
    setError('');
    setNaming({ action, entry });
    setName(entry?.name || '');
  }

  function submitName() {
    if (!naming) return;
    void run('Updating…', async () => {
      if (!name.trim() || /[\\/]/.test(name) || name === '.' || name === '..') throw new Error('Enter a single file or folder name.');
      const path = join(folder, name);
      if (naming.entry) await request(site.id, { action: 'move', path: join(folder, naming.entry.name), destination: path });
      else if (naming.action === 'mkdir') await request(site.id, { action: 'mkdir', path });
      else {
        const { revision } = await request<{ revision: string }>(site.id, { action: 'create', path, data: '' });
        setFile({ name, path, data: '', revision });
      }
      setNaming(null);
      setFilter('');
      if (name.startsWith('.')) setHidden(true);
      if (naming.action !== 'create') await load(folder);
    });
  }

  // Work sequentially to bound memory and refresh even on a partially completed batch.
  function batch<T>(label: string, items: T[], task: (item: T) => Promise<void>) {
    void run(label, async () => {
      let done = 0;
      try {
        for (const item of items) {
          setBusy(label + ' ' + (done + 1) + ' / ' + items.length);
          await task(item);
          done++;
        }
        setNotice(done === 1 ? '1 item updated' : done + ' items updated');
      } catch (e) {
        throw new Error((done ? done + ' completed. ' : '') + (e as Error).message);
      } finally {
        await load(folder);
      }
    });
  }

  async function remove(items: Entry[]) {
    if (!await confirm({
      title: items.length === 1 ? 'Delete “' + items[0].name + '”?' : 'Delete ' + items.length + ' items?',
      description: 'This permanently deletes the selected files and all contents of selected folders.',
      variant: 'destructive', confirmText: 'Delete permanently',
    })) return;
    batch('Deleting', items, entry => request(site.id, { action: 'delete', path: join(folder, entry.name) }));
  }

  function upload(files: FileList | null) {
    if (!files?.length || busy) return;
    setFilter('');
    setHidden(true);
    batch('Uploading', Array.from(files), async item => {
      if (item.size > 8 * 1024 * 1024) throw new Error(item.name + ' exceeds the 8 MB limit.');
      const data = encode(new Uint8Array(await item.arrayBuffer()));
      await request(site.id, { action: 'create', path: join(folder, item.name), data });
    });
  }

  function transfer(action: Clipboard['action'], items: Entry[]) {
    setClipboard({ action, source: folder, entries: items });
    select([]);
    setError('');
    setNotice('');
  }

  function paste() {
    if (!clipboard) return;
    const { source, entries: items, action } = clipboard;
    setClipboard(null);
    setFilter('');
    batch(action === 'move' ? 'Moving' : 'Copying', items, entry => {
      const duplicate = action === 'copy' && source === folder;
      const name = duplicate ? 'Copy of ' + entry.name : entry.name;
      return request(site.id, { action, path: join(source, entry.name), destination: join(folder, name) });
    });
  }

  const title = naming?.action === 'rename' ? 'Rename' : naming?.action === 'mkdir' ? 'New folder' : 'New file';
  return (
    <Dialog open onOpenChange={next => { if (!next) void close(); }}>
      <DialogContent
        className="flex h-dvh w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-[90dvh] sm:w-[94vw] sm:max-w-[1440px] sm:rounded-xl"
        onInteractOutside={event => event.preventDefault()}
        onEscapeKeyDown={event => {
          if (file) {
            event.preventDefault();
            if (!document.querySelector('.cm-search')) void close(true);
          }
        }}
      >
        <header className="flex items-center gap-3 border-b px-4 py-3 pr-12">
          <div className="rounded-lg bg-primary/10 p-2 text-primary"><FolderTree className="size-5" /></div>
          <div className="min-w-0">
            <DialogTitle className="text-base">File Manager</DialogTitle>
            <DialogDescription className="truncate text-xs">{site.url}{file ? '  /  ' + file.path : ''}</DialogDescription>
          </div>
        </header>
        {file ? (
          <Suspense fallback={<Loader2 className="m-auto animate-spin" />}>
            <FileViewer file={file} siteId={site.id} onBack={() => void close(true)} onDirty={setDirty} onSaving={setSaving} />
          </Suspense>
        ) : (
          <div className="relative flex min-h-0 flex-1 flex-col md:flex-row"
            onDragOver={e => { e.preventDefault(); if (!busy && e.dataTransfer.types.includes('Files')) setDragging(true); }}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }}
            onDrop={e => { e.preventDefault(); setDragging(false); upload(e.dataTransfer.files); }}>
            {dragging && <div className="pointer-events-none absolute inset-2 z-20 grid place-items-center rounded-xl border-2 border-dashed border-primary bg-background/95 text-sm font-medium">Drop files to upload here</div>}
            <aside className="flex shrink-0 gap-1 overflow-x-auto border-b bg-muted/30 p-2 md:w-48 md:flex-col md:border-r md:border-b-0 md:p-3">
              <div className="hidden px-3 pt-2 pb-3 text-xs font-medium tracking-wide text-muted-foreground uppercase md:block">Quick access</div>
              {shortcuts.map(([label, path, Icon]) => (
                <Button key={path} variant="ghost" size="sm" disabled={!!busy} onClick={() => navigate(path)}
                  className={cn('justify-start gap-2.5 text-sm font-normal', folder === path && 'bg-primary/15 font-medium text-foreground')}>
                  <Icon /> {label}
                </Button>
              ))}
              <div className="mt-auto hidden border-t px-2 pt-3 text-xs leading-5 text-muted-foreground md:block">
                Drop files to upload<br />8 MB per file
              </div>
            </aside>
            <section className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div className="flex items-center gap-1 border-b px-3 py-2">
                <Button variant="ghost" size="icon-sm" title="Up one folder" disabled={!folder || !!busy} onClick={() => navigate(parts.slice(0, -1).join('/'))}><ArrowUp /></Button>
                <Button variant="ghost" size="icon-sm" title="Refresh" disabled={!!busy} onClick={() => navigate(folder)}><RefreshCw /></Button>
                <nav aria-label="Current folder" className="flex min-w-0 flex-1 items-center overflow-x-auto px-1 text-sm whitespace-nowrap">
                  {['Site root', ...parts].map((part, i) => (
                    <Fragment key={i}>
                      {!!i && <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
                      <button disabled={!!busy} className="rounded px-2 py-1 hover:bg-muted last:font-semibold" onClick={() => navigate(parts.slice(0, i).join('/'))}>{part}</button>
                    </Fragment>
                  ))}
                </nav>
                <Button variant="ghost" size="icon-sm" title={hidden ? 'Hide dotfiles' : 'Show dotfiles'}
                  onClick={() => { setHidden(!hidden); select([]); }}>{hidden ? <Eye /> : <EyeOff />}</Button>
              </div>
              <div className="flex flex-wrap items-center gap-2 border-b p-3">
                {selected.length ? <>
                  <Button variant="ghost" size="sm" onClick={() => select([])}><X /> {selected.length} selected</Button>
                  <Button variant="outline" size="sm" onClick={() => transfer('move', selected)}><Scissors /> Cut</Button>
                  <Button variant="outline" size="sm" onClick={() => transfer('copy', selected)}><Copy /> Copy</Button>
                  <Button variant="destructive" disabled={!!busy} size="sm" onClick={() => remove(selected)}><Trash2 /> Delete</Button>
                </> : <>
                  <Button size="sm" disabled={!!busy} onClick={() => promptName('create')}><FilePlus2 /> New file</Button>
                  <Button size="sm" disabled={!!busy} variant="outline" onClick={() => promptName('mkdir')}><FolderPlus /> New folder</Button>
                  <Button size="sm" disabled={!!busy} variant="outline" onClick={() => uploadInput.current?.click()}><Upload /> Upload</Button>
                  <input ref={uploadInput} type="file" multiple hidden onChange={e => { upload(e.target.files); e.target.value = ''; }} />
                </>}
                <div className="relative ml-auto min-w-36 flex-1 sm:max-w-64">
                  <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input type="search" className="h-9 pl-9" aria-label="Filter this folder" placeholder="Filter this folder" value={filter}
                    onChange={e => { setFilter(e.target.value); select([]); }} />
                </div>
              </div>
              {clipboard && <div className="flex items-center gap-2 border-b bg-primary/5 px-3 py-1 text-sm">
                <span className="flex-1">{clipboard.action === 'copy' ? 'Copy' : 'Move'} {clipboard.entries.length} {clipboard.entries.length === 1 ? 'item' : 'items'}</span>
                <Button size="sm" variant="outline" disabled={!!busy || (clipboard.action === 'move' && clipboard.source === folder)} onClick={paste}><ClipboardPaste /> Paste here</Button>
                <Button size="icon-sm" variant="ghost" title="Cancel transfer" onClick={() => setClipboard(null)}><X /></Button>
              </div>}
              {!!error && !naming && <div role="alert" className="flex items-center justify-between gap-2 border-b bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {error}<Button size="icon-xs" variant="ghost" title="Dismiss" onClick={() => setError('')}><X /></Button>
              </div>}
              <div key={folder} className="min-h-0 flex-1 overflow-auto" inert={!!busy}>
                <FileList entries={visible} selected={selected} select={select} open={open} rename={entry => promptName('rename', entry)} remove={remove} transfer={transfer} />
                {!visible.length && !busy && !error && <div className="p-12 text-center text-sm text-muted-foreground">
                  <FolderOpen className="mx-auto mb-3 size-9" />
                  {filter || entries.length ? 'No matching items' : 'This folder is empty'}
                </div>}
              </div>
              <footer className="flex items-center gap-2 border-t bg-muted/30 px-4 py-2 text-xs text-muted-foreground" role="status">
                {busy && <Loader2 className="size-3 animate-spin" />}
                {busy || notice || (visible.length + (visible.length === 1 ? ' item' : ' items'))}
                <span className="ml-auto truncate font-mono">/var/www/html/{folder}</span>
              </footer>
            </section>
          </div>
        )}
        <Dialog open={!!naming} onOpenChange={open => { if (!open && !busy) { setNaming(null); setError(''); } }}>
          <DialogContent>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className="break-all">/var/www/html/{folder}</DialogDescription>
            <form className="space-y-4" onSubmit={event => { event.preventDefault(); submitName(); }}>
              <Input autoFocus required maxLength={255} aria-label="Name" value={name} onChange={e => setName(e.target.value)} onFocus={e => e.target.select()} />
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <DialogFooter>
                <Button type="button" disabled={!!busy} variant="outline" onClick={() => { setNaming(null); setError(''); }}>Cancel</Button>
                <Button disabled={!!busy || !name.trim() || name === naming?.entry?.name}>{naming?.entry ? 'Rename' : 'Create'}</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}
