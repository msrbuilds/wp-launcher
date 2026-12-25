import { apiFetch } from '../../../utils/api';

export interface Entry {
  name: string;
  type: 'folder' | 'file' | 'blocked';
  protected: boolean;
  size: number | null;
  modified: number | null;
  mode: string | null;
}

export type Operation =
  | { action: 'list' | 'read' | 'mkdir' | 'delete'; path: string }
  | { action: 'create'; path: string; data: string }
  | { action: 'save'; path: string; data: string; revision: string }
  | { action: 'copy' | 'move'; path: string; destination: string };

export async function request<T = void>(siteId: string, operation: Operation): Promise<T> {
  const response = await apiFetch(`/api/sites/${siteId}/files`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/vnd.wpl.files+json' },
    body: JSON.stringify(operation),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new Error(body?.error || 'Could not complete the file operation.');
  return body;
}

export const join = (folder: string, name: string) => folder ? folder + '/' + name : name;

export function sizeLabel(bytes: number | null) {
  if (bytes === null) return '—';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1024 ** 2).toFixed(1) + ' MB';
}

export function encode(bytes: Uint8Array) {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('Files are limited to 8 MB each.');
  const parts = [];
  for (let i = 0; i < bytes.length; i += 16384) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 16384)));
  }
  return btoa(parts.join(''));
}

export function decode(data: string) {
  return Uint8Array.from(atob(data), ch => ch.charCodeAt(0));
}

export function download(name: string, bytes: Uint8Array<ArrayBuffer>) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
}

export function preview(name: string, data: string) {
  const image = /\.(png|jpe?g|gif|webp|avif|bmp|ico)$/i.exec(name);
  if (image) return { image: 'data:image/' + image[1].toLowerCase().replace(/^jpg$/, 'jpeg') + ';base64,' + data };
  const bytes = decode(data);
  if (bytes.length > 2 * 1024 * 1024 || bytes.includes(0)) return {};
  try {
    // Keep a leading BOM and the file's newline convention when saving.
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    return { text };
  } catch {
    return {};
  }
}
