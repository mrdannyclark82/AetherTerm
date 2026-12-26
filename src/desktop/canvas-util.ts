// Canvas helpers, ported from candy/local-chat-shell-v2 packages/shell-next/src/canvas-util.mjs
// (MIT, Copyright (c) 2026 Danny Clark). Typed for AetherTerm; the preview CSP is stricter
// in network mode (https: only, so the app's own http://127.0.0.1 server stays unreachable).

const FENCE = /```([\w+#.-]*)[^\n]*\n([\s\S]*?)```/g;

export function codeBlocks(text: string): { lang: string; code: string }[] {
  const out: { lang: string; code: string }[] = [];
  for (const m of String(text || '').matchAll(FENCE)) out.push({ lang: (m[1] || '').toLowerCase(), code: m[2].replace(/\n$/, '') });
  return out;
}

/** The largest HTML-looking block in a reply, or null. */
export function htmlFromReply(text: string): string | null {
  const blocks = codeBlocks(text).filter((b) => ['html', 'htm', 'xhtml', 'svg'].includes(b.lang) || (!b.lang && /^\s*<(!doctype|html|body|div|svg)/i.test(b.code)));
  if (blocks.length) return blocks.reduce((a, c) => (c.code.length > a.code.length ? c : a)).code;
  const raw = String(text || '').trim();
  return /^<!doctype html|^<html/i.test(raw) ? raw : null;
}

export function langFromPath(path: string): string {
  const ext = (path.split('.').pop() || '').toLowerCase();
  if (ext === 'html' || ext === 'htm' || ext === 'xhtml') return 'html';
  if (ext === 'js' || ext === 'mjs' || ext === 'cjs' || ext === 'jsx') return 'js';
  if (ext === 'css') return 'css';
  if (ext === 'svg') return 'svg';
  return '';
}

/** Turn something that just ran into a sandboxed preview document, or null when it is not previewable. */
export function asPreview(code: string, lang = ''): string | null {
  const src = String(code || '').replace(/^\uFEFF/, '').trim();
  if (!src || src.length > 200_000) return null;
  const html = htmlFromReply(src);
  if (html) return html;
  const kind = lang.toLowerCase();
  if (kind === 'html' || kind === 'svg' || /^<(?:svg|!doctype|html)\b/i.test(src)) return src;
  if (kind === 'js' || kind === 'javascript') {
    const safe = src.replace(/<\/script/gi, '<\\/script');
    return `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#000;color:#d7f6ff;font:13px ui-monospace,monospace"><pre id="out" style="padding:12px;white-space:pre-wrap"></pre><script>
const out=document.getElementById('out');
const write=(...a)=>{out.textContent+=a.map(x=>typeof x==='string'?x:JSON.stringify(x,null,2)).join(' ')+'\\n'};
console.log=write;console.info=write;console.warn=write;console.error=write;
try { ${safe}\n } catch (e) { write(e && e.stack ? e.stack : String(e)); }
</script></body></html>`;
  }
  if (kind === 'css') {
    const safe = src.replace(/<\/style/gi, '<\\/style');
    return `<!doctype html><html><head><meta charset="utf-8"><style>${safe}</style></head><body><main><h1>Preview</h1><p>The stylesheet that just ran is painting this page.</p><button type="button">Button</button></main></body></html>`;
  }
  return null;
}

/** Preview the editor buffer in the Milla workspace. Returns a status line. */
export function runInCanvas(content: string, path: string): string {
  const html = asPreview(content, langFromPath(path));
  if (!html) return 'Run previews HTML, JavaScript, and CSS. This file is not one of those.';
  const open = (window as unknown as { __aetherOpenInCanvas?: (html: string, source?: string, title?: string) => void }).__aetherOpenInCanvas;
  if (!open) return 'The canvas is not ready yet.';
  open(html, `editor ${path}`, path.split('/').pop() || 'editor');
  return 'Running in the canvas.';
}

export function titleOf(html: string, fallback = 'App'): string {
  const t = html.match(/<title>([^<]*)<\/title>/i)?.[1] || html.match(/<h1[^>]*>([^<]*)<\/h1>/i)?.[1];
  return (t || fallback).trim().slice(0, 40) || fallback;
}

export function previewCsp(allowNetwork = false): string {
  return allowNetwork
    ? "default-src https: data: blob: 'unsafe-inline' 'unsafe-eval'; connect-src https:; form-action 'none'; base-uri 'none'"
    : "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'";
}

export function previewDoc(html: string, allowNetwork = false): string {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${previewCsp(allowNetwork)}">`;
  const src = String(html || '');
  if (/<head[^>]*>/i.test(src)) return src.replace(/<head[^>]*>/i, (h) => h + meta);
  if (/<html[^>]*>/i.test(src)) return src.replace(/<html[^>]*>/i, (h) => h + '<head>' + meta + '</head>');
  return `<!doctype html><html><head>${meta}</head><body>${src}</body></html>`;
}

export function diffLines(a: string, b: string): { op: ' ' | '-' | '+'; line: string }[] {
  const A = String(a ?? '').split('\n');
  const B = String(b ?? '').split('\n');
  if (A.length * B.length > 4e6) return [...A.map((line) => ({ op: '-' as const, line })), ...B.map((line) => ({ op: '+' as const, line }))];
  const L = Array.from({ length: A.length + 1 }, () => new Uint32Array(B.length + 1));
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: { op: ' ' | '-' | '+'; line: string }[] = [];
  let i = 0; let j = 0;
  while (i < A.length && j < B.length) {
    if (A[i] === B[j]) { out.push({ op: ' ', line: A[i++] }); j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) out.push({ op: '-', line: A[i++] });
    else out.push({ op: '+', line: B[j++] });
  }
  while (i < A.length) out.push({ op: '-', line: A[i++] });
  while (j < B.length) out.push({ op: '+', line: B[j++] });
  return out;
}
