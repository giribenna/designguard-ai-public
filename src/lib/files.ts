import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import * as D from './db';
import { saveFile } from './store';
import type { Screen, StoredFile } from './types';
import { blobToBase64, uid } from './util';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_PDF_PAGES = 10;
export const ACCEPT_DESIGNS = 'image/png,image/jpeg,application/pdf,.png,.jpg,.jpeg,.pdf';

async function sniff(file: Blob): Promise<'png' | 'jpeg' | 'pdf' | null> {
  const b = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'pdf';
  return null;
}

async function dims(blob: Blob) {
  const bmp = await createImageBitmap(blob);
  const r = { width: bmp.width, height: bmp.height };
  bmp.close();
  return r;
}

export interface ImportResult { files: StoredFile[]; errors: string[] }

/** Validates and stores uploaded design files. PDFs are rendered page-by-page into PNG screens (locally, no upload). */
export async function importDesignFiles(list: FileList | File[], onProgress?: (msg: string) => void): Promise<ImportResult> {
  const out: StoredFile[] = []; const errors: string[] = [];
  for (const file of Array.from(list)) {
    if (file.size > MAX_FILE_BYTES) { errors.push(`${file.name}: larger than 25 MB.`); continue; }
    const kind = await sniff(file);
    if (!kind) { errors.push(`${file.name}: not a PNG, JPEG or PDF file.`); continue; }
    try {
      if (kind === 'pdf') {
        onProgress?.(`Rendering ${file.name}…`);
        const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
        const n = Math.min(doc.numPages, MAX_PDF_PAGES);
        if (doc.numPages > MAX_PDF_PAGES) errors.push(`${file.name}: only the first ${MAX_PDF_PAGES} of ${doc.numPages} pages were imported.`);
        for (let i = 1; i <= n; i++) {
          const page = await doc.getPage(i);
          const base = page.getViewport({ scale: 1 });
          const scale = Math.min(2, 2400 / Math.max(base.width, base.height));
          const vp = page.getViewport({ scale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
          await page.render({ canvas, viewport: vp }).promise;
          const blob = await new Promise<Blob>((r, j) => canvas.toBlob((b) => (b ? r(b) : j(new Error('render failed'))), 'image/png'));
          const f: StoredFile = { id: uid('fil_'), name: `${file.name.replace(/\.pdf$/i, '')} – page ${i}`, mime: 'image/png', size: blob.size, width: canvas.width, height: canvas.height, blob, createdAt: Date.now(), origin: 'pdf-page', sourceName: file.name };
          await saveFile(f); out.push(f);
        }
      } else {
        const { width, height } = await dims(file);
        const f: StoredFile = { id: uid('fil_'), name: file.name, mime: kind === 'png' ? 'image/png' : 'image/jpeg', size: file.size, width, height, blob: file, createdAt: Date.now(), origin: 'upload' };
        await saveFile(f); out.push(f);
      }
    } catch (e) {
      errors.push(`${file.name}: could not be read (${(e as Error).message}).`);
    }
  }
  return { files: out, errors };
}

export async function storeBase64Png(b64: string, name: string, origin: StoredFile['origin']) {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const blob = new Blob([bytes], { type: 'image/png' });
  const { width, height } = await dims(blob);
  const f: StoredFile = { id: uid('fil_'), name, mime: 'image/png', size: blob.size, width, height, blob, createdAt: Date.now(), origin };
  await saveFile(f);
  return f;
}

export function toScreen(f: StoredFile): Screen { return { fileId: f.id, name: f.name, width: f.width, height: f.height, scale: f.width >= 2000 ? 2 : 1 }; }

const urlCache = new Map<string, string>();
export async function fileUrl(id: string): Promise<string | null> {
  if (urlCache.has(id)) return urlCache.get(id)!;
  const f = await D.get('files', id);
  if (!f) return null;
  const u = URL.createObjectURL(f.blob);
  urlCache.set(id, u);
  return u;
}

export async function loadImage(id: string): Promise<HTMLImageElement> {
  const u = await fileUrl(id);
  if (!u) throw new Error('File missing from local storage.');
  const img = new Image();
  img.src = u;
  await img.decode();
  return img;
}

/** Downscale to ≤1568px on the long edge (Claude's recommended size) and encode for the API. */
export async function toAIImage(id: string, name: string) {
  const img = await loadImage(id);
  const k = Math.min(1, 1568 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d')!.drawImage(img, 0, 0, w, h);
  let blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'));
  let mediaType: 'image/png' | 'image/jpeg' = 'image/png';
  if (blob.size > 3_500_000) { blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.9)); mediaType = 'image/jpeg'; }
  return { id, name, mediaType, dataBase64: await blobToBase64(blob), width: w, height: h };
}

/** Extract plain text from a guideline document (PDF, DOCX, TXT/MD) entirely in the browser. */
export async function extractDocumentText(file: File): Promise<string> {
  const lower = file.name.toLowerCase();
  if (file.size > MAX_FILE_BYTES) throw new Error('File is larger than 25 MB.');
  if (lower.endsWith('.pdf')) {
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const lines: string[] = [];
    for (let i = 1; i <= Math.min(doc.numPages, 200); i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      let line = ''; let lastY: number | null = null;
      for (const it of tc.items as { str: string; transform: number[]; hasEOL?: boolean }[]) {
        const y = it.transform?.[5];
        if (lastY !== null && y !== undefined && Math.abs(y - lastY) > 2) { lines.push(line); line = ''; }
        line += it.str; lastY = y ?? lastY;
        if (it.hasEOL) { lines.push(line); line = ''; lastY = null; }
      }
      if (line) lines.push(line);
    }
    return lines.join('\n');
  }
  if (lower.endsWith('.docx')) {
    const mammoth = await import('mammoth');
    const r = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return r.value;
  }
  if (/\.(txt|md|markdown)$/.test(lower) || file.type.startsWith('text/')) return file.text();
  throw new Error('Unsupported document type. Use PDF, DOCX, TXT or MD.');
}
