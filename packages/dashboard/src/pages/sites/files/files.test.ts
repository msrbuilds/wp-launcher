import { describe, expect, it } from 'vitest';
import { decode, encode, join, preview } from './files';

describe('File Manager', () => {
  it('constructs relative paths at the root and in nested folders', () => {
    expect(join('', '.htaccess')).toBe('.htaccess');
    expect(join('wp-content/plugins', 'my plugin')).toBe('wp-content/plugins/my plugin');
  });

  it('round trips binary uploads across encoder chunk boundaries', () => {
    const bytes = Uint8Array.from({ length: 33000 }, (_, i) => i % 256);
    expect(decode(encode(bytes))).toEqual(bytes);
    expect(() => encode(new Uint8Array(8 * 1024 * 1024 + 1))).toThrow(/8 MB/);
  });

  it('preserves Unicode, BOM and CRLF in editable text', () => {
    const text = '\ufeffHello 🌍\r\n';
    expect(preview('index.php', encode(new TextEncoder().encode(text)))).toEqual({ text });
  });

  it('keeps binary and invalid UTF-8 out of the editor', () => {
    expect(preview('binary', 'AA==')).toEqual({});
    expect(preview('invalid.txt', '/w==')).toEqual({});
    expect(preview('empty.txt', '')).toEqual({ text: '' });
  });

  it('previews raster images and opens markup as text', () => {
    expect(preview('photo.JPG', 'AAAA').image).toBe('data:image/jpeg;base64,AAAA');
    expect(preview('icon.svg', btoa('<svg/>'))).toEqual({ text: '<svg/>' });
  });
});
