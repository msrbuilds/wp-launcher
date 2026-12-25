import { useState } from 'react';
import {
  ArrowDown, ArrowUp, Copy, Download, Ellipsis, File, FileArchive, FileCode2,
  FileImage, FileText, Folder, FolderOpen, Lock, Pencil, Scissors, Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { type Entry, sizeLabel } from './files';

type Sort = 'name' | 'size' | 'modified';
interface Props {
  entries: Entry[];
  selected: Entry[];
  select: (entries: Entry[]) => void;
  open: (entry: Entry, download?: boolean) => void;
  rename: (entry: Entry) => void;
  remove: (entries: Entry[]) => void;
  transfer: (action: 'move' | 'copy', entries: Entry[]) => void;
}

function icon(entry: Entry) {
  if (entry.type === 'folder') return <Folder className="fill-amber-300 text-amber-500 dark:fill-amber-400/80" />;
  if (entry.type === 'blocked') return <Lock className="text-muted-foreground" />;
  if (/\.(png|jpe?g|gif|webp|avif|ico|svg)$/i.test(entry.name)) return <FileImage className="text-emerald-500" />;
  if (/\.(php|css|[jt]sx?|json|html?|xml)$/i.test(entry.name)) return <FileCode2 className="text-blue-500" />;
  if (/\.(zip|tar|gz|rar|7z)$/i.test(entry.name)) return <FileArchive className="text-violet-500" />;
  if (/\.(md|txt|log)$/i.test(entry.name)) return <FileText className="text-sky-500" />;
  return <File className="text-muted-foreground" />;
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const names = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export default function FileList({ entries, selected, select, open, rename, remove, transfer }: Props) {
  const [sort, setSort] = useState<Sort>('name');
  const [desc, setDesc] = useState(false);
  const available = entries.filter(e => !e.protected);
  const ordered = [...entries].sort((a, b) => {
    const foldersFirst = Number(b.type === 'folder') - Number(a.type === 'folder');
    const diff = sort === 'name' ? 0 : (a[sort] ?? 0) - (b[sort] ?? 0);
    return foldersFirst || (diff || names.compare(a.name, b.name)) * (desc ? -1 : 1);
  });

  function heading(key: Sort, label: string, style: string) {
    const Arrow = desc ? ArrowDown : ArrowUp;
    return <th className={style} aria-sort={sort === key ? desc ? 'descending' : 'ascending' : 'none'}>
      <button className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => {
        setDesc(sort === key && !desc);
        setSort(key);
      }}>
        {label} {sort === key && <Arrow className="size-3" />}
      </button>
    </th>;
  }

  return (
    <table className="w-full table-fixed text-left text-sm">
      <thead className="sticky top-0 z-10 bg-muted text-xs text-muted-foreground [&_th]:font-medium">
        <tr>
          <th className="h-10 w-10 text-center">
            <input type="checkbox" aria-label="Select all visible items" className="align-middle accent-primary"
              disabled={!available.length} checked={!!available.length && selected.length === available.length}
              onChange={e => select(e.target.checked ? available : [])} />
          </th>
          {heading('name', 'Name', 'pl-1')}
          {heading('size', 'Size', 'hidden w-24 sm:table-cell')}
          {heading('modified', 'Modified', 'hidden w-48 lg:table-cell')}
          <th className="hidden w-24 xl:table-cell">Permissions</th>
          <th className="w-12"><span className="sr-only">Actions</span></th>
        </tr>
      </thead>
      <tbody>
        {ordered.map(entry => {
          const blocked = entry.type === 'blocked';
          const checked = selected.includes(entry);
          return (
            <tr key={entry.name} className={cn('border-b border-border/60 hover:bg-accent/50', checked && 'bg-primary/10')}>
              <td className="text-center">
                <input type="checkbox" disabled={entry.protected} aria-label={'Select ' + entry.name}
                  className="align-middle accent-primary" checked={checked}
                  onChange={() => select(checked ? selected.filter(e => e !== entry) : [...selected, entry])} />
              </td>
              <td className="pr-3 pl-1">
                <button className="flex h-11 w-full items-center gap-2.5 text-left hover:underline disabled:text-muted-foreground [&_svg]:size-[18px] [&_svg]:shrink-0"
                  title={blocked ? 'Protected or unsupported item' : entry.name} disabled={blocked} onClick={() => open(entry)}>
                  {icon(entry)} <span className="truncate">{entry.name}</span>
                </button>
              </td>
              <td className="hidden text-xs text-muted-foreground tabular-nums sm:table-cell">{sizeLabel(entry.size)}</td>
              <td className="hidden text-xs text-muted-foreground lg:table-cell">{entry.modified ? dateFormat.format(entry.modified * 1000) : '—'}</td>
              <td className="hidden font-mono text-xs text-muted-foreground xl:table-cell">{entry.mode ?? '—'}</td>
              <td>
                {entry.protected ? <Lock className="ml-2 size-4 text-muted-foreground" aria-label="Protected item" /> : <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="icon-sm" variant="ghost" aria-label={'Actions for ' + entry.name}><Ellipsis /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <DropdownMenuItem onSelect={() => open(entry)}><FolderOpen /> Open</DropdownMenuItem>
                    {entry.type === 'file' && <DropdownMenuItem onSelect={() => open(entry, true)}><Download /> Download</DropdownMenuItem>}
                    <DropdownMenuItem onSelect={() => rename(entry)}><Pencil /> Rename</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => transfer('move', [entry])}><Scissors /> Cut</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => transfer('copy', [entry])}><Copy /> Copy</DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onSelect={() => remove([entry])}><Trash2 /> Delete</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
