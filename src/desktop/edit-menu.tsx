import React, { useEffect, useRef, useState } from 'react';

type Pos = { x: number; y: number };

function fieldOf(target: EventTarget | null): HTMLInputElement | HTMLTextAreaElement | null {
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return target;
  const active = document.activeElement;
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return active;
  return null;
}

function writeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string, start: number, end: number) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.focus();
  el.setSelectionRange(start, end);
}

/** Right-click menu. Electron does not show one on its own. */
export function EditMenu() {
  const [pos, setPos] = useState<Pos | null>(null);
  const targetRef = useRef<EventTarget | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const open = (e: MouseEvent) => {
      e.preventDefault();
      targetRef.current = e.target;
      const width = 168;
      const height = 148;
      setPos({
        x: Math.max(8, Math.min(e.clientX, window.innerWidth - width - 8)),
        y: Math.max(8, Math.min(e.clientY, window.innerHeight - height - 8)),
      });
    };
    const close = () => setPos(null);
    const down = (e: MouseEvent) => {
      if (boxRef.current && e.target instanceof Node && boxRef.current.contains(e.target)) return;
      close();
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('contextmenu', open);
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('contextmenu', open);
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key);
    };
  }, []);

  if (!pos) return null;
  const el = fieldOf(targetRef.current);
  const hit = targetRef.current instanceof HTMLElement ? targetRef.current : null;
  const block = hit?.closest('[data-testid="room-chat"] .rounded-2xl, #terminal-history > div');
  const selected = el
    ? el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0)
    : (window.getSelection()?.toString() || block?.textContent?.trim() || '');

  const copy = async () => {
    const text = selected;
    if (text) await navigator.clipboard.writeText(text);
    else if (el) document.execCommand('copy');
    setPos(null);
  };
  const cut = async () => {
    if (!el) { setPos(null); return; }
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? start;
    const text = el.value.slice(start, end);
    if (text) await navigator.clipboard.writeText(text);
    writeValue(el, el.value.slice(0, start) + el.value.slice(end), start, start);
    setPos(null);
  };
  const paste = async () => {
    if (!el) { setPos(null); return; }
    let text = '';
    try { text = await navigator.clipboard.readText(); } catch { /* clipboard may refuse */ }
    if (!text && document.execCommand('paste')) { setPos(null); return; }
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    const next = el.value.slice(0, start) + text + el.value.slice(end);
    writeValue(el, next, start + text.length, start + text.length);
    setPos(null);
  };
  const selectAll = () => {
    if (el) { el.focus(); el.select(); }
    else {
      const root = (targetRef.current as HTMLElement | null)?.closest?.('#terminal-history, [data-testid="room-chat"]');
      const sel = window.getSelection();
      if (root && sel) {
        const range = document.createRange();
        range.selectNodeContents(root);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }
    setPos(null);
  };

  const item = (label: string, onClick: () => void, disabled = false) => (
    <button type="button" disabled={disabled} onClick={onClick}
      className="w-full text-left px-3 py-1.5 text-xs font-mono text-gray-200 hover:bg-cyan-950/60 disabled:text-gray-600 disabled:hover:bg-transparent">
      {label}
    </button>
  );

  return (
    <div ref={boxRef} role="menu" data-testid="edit-menu"
      className="fixed z-[200] w-40 rounded-xl border border-cyan-900/50 bg-black shadow-lg py-1"
      style={{ left: pos.x, top: pos.y }}>
      {item('Cut', cut, !el || !selected)}
      {item('Copy', copy, !selected)}
      {item('Paste', paste, !el)}
      <div className="my-1 border-t border-cyan-900/40" />
      {item('Select all', selectAll, !el && !(targetRef.current as HTMLElement | null)?.closest?.('#terminal-history, [data-testid="room-chat"]'))}
    </div>
  );
}
