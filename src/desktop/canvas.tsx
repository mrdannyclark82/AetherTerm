// AetherTerm v0.3: Milla Workspace canvas. Live, sandboxed previews of what Milla builds,
// with versions, re-run, source editing, revise-with-Milla and Comparison mode.
// UX follows candy/local-chat-shell-v2's Canvas (MIT, Danny Clark); see PLAN-canvas.md.
import React, { useEffect, useMemo, useState } from 'react';
import { Play, RotateCcw, Copy, Columns2, Code2, Eye, Globe, GlobeLock, Save, Trash2, Wand2, X } from 'lucide-react';
import { diffLines, previewDoc } from './canvas-util';

export type CanvasVersion = { id: string; n: number; title: string; html: string; source: string; at: number };
const KEY = 'aetherterm_canvas_versions';
const MAX = 20;

export function loadVersions(): CanvasVersion[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.slice(-MAX) : []; } catch { return []; }
}
export function saveVersions(v: CanvasVersion[]) {
  try { localStorage.setItem(KEY, JSON.stringify(v.slice(-MAX))); } catch {}
}
export function addVersion(list: CanvasVersion[], html: string, title: string, source: string): CanvasVersion[] {
  const n = (list.length ? Math.max(...list.map((v) => v.n)) : 0) + 1;
  return [...list, { id: `${Date.now()}-${n}`, n, title, html, source, at: Date.now() }].slice(-MAX);
}

/** One preview. sandbox="allow-scripts" only: opaque origin, no same-origin with the app,
 *  no top navigation, no popups, no forms. CSP is injected into the document. */
function Frame({ html, net, runKey, label }: { html: string; net: boolean; runKey: number; label: string }) {
  const doc = useMemo(() => previewDoc(html, net), [html, net]);
  return <iframe key={runKey} title={label} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={doc}
    className="w-full h-full border-0 bg-black" data-testid="canvas-frame" />;
}

type Props = {
  versions: CanvasVersion[];
  setVersions: (v: CanvasVersion[]) => void;
  activeId: string | null; setActiveId: (id: string | null) => void;
  onRevise: (html: string, request: string) => void; revising: boolean;
  onClose: () => void;
};

export function Canvas({ versions, setVersions, activeId, setActiveId, onRevise, revising, onClose }: Props) {
  const active = versions.find((v) => v.id === activeId) || versions[versions.length - 1];
  const [tab, setTab] = useState<'preview' | 'source' | 'compare'>('preview');
  const [runKey, setRunKey] = useState(0);
  const [net, setNet] = useState(false);
  const [draft, setDraft] = useState(active?.html || '');
  const [ask, setAsk] = useState('');
  const [aId, setAId] = useState<string | null>(null);
  const [bId, setBId] = useState<string | null>(null);
  useEffect(() => { setDraft(active?.html || ''); }, [active?.id]);
  useEffect(() => { (window as any).__aetherCanvas = { tab, setTab, rerun: () => setRunKey((k) => k + 1) }; }, [tab]);
  if (!active) return null;
  const A = versions.find((v) => v.id === aId) || versions[Math.max(0, versions.length - 2)];
  const B = versions.find((v) => v.id === bId) || active;
  const dirty = draft !== active.html;
  const tabBtn = (id: typeof tab, icon: React.ReactNode, label: string) => (
    <button type="button" onClick={() => setTab(id)} data-testid={`canvas-tab-${id}`}
      className={`px-2 py-1 rounded text-[11px] flex items-center gap-1 ${tab === id ? 'bg-purple-600 text-white' : 'text-gray-400 hover:bg-gray-800'}`}>{icon}{label}</button>
  );
  const btn = 'px-2 py-1 rounded text-[11px] flex items-center gap-1 text-gray-300 border border-gray-700 hover:bg-gray-800 disabled:opacity-40';

  return (
    <div className="flex flex-col min-h-0 h-full border-b border-gray-800 bg-black" data-testid="canvas">
      <div className="flex items-center gap-1 px-2 py-1.5 border-b border-gray-800 bg-black flex-wrap">
        <span className="text-[10px] font-bold tracking-widest text-purple-300 mr-1">CANVAS</span>
        {tabBtn('preview', <Eye size={12} />, 'Preview')}
        {tabBtn('source', <Code2 size={12} />, 'Source')}
        {tabBtn('compare', <Columns2 size={12} />, 'Compare')}
        <span className="flex-1" />
        <button type="button" className={btn} onClick={() => setRunKey((k) => k + 1)} title="Re-run (fresh state)" data-testid="canvas-rerun"><RotateCcw size={12} /> Re-run</button>
        <button type="button" className={btn} onClick={() => navigator.clipboard?.writeText(active.html)} title="Copy source"><Copy size={12} /></button>
        <button type="button" className={`${btn} ${net ? 'border-amber-500/60 text-amber-300' : ''}`} onClick={() => setNet(!net)} data-testid="canvas-net"
          title={net ? 'Network ON: https: only (CDNs). Your local server stays blocked.' : 'Network OFF: the preview cannot load or send anything.'}>
          {net ? <Globe size={12} /> : <GlobeLock size={12} />}{net ? 'https on' : 'offline'}
        </button>
        <button type="button" className="p-1 text-gray-500 hover:text-white" onClick={onClose} title="Hide canvas"><X size={14} /></button>
      </div>
      <div className="flex items-center gap-1 px-2 py-1 border-b border-gray-800 overflow-x-auto" data-testid="canvas-versions">
        {versions.map((v) => (
          <button type="button" key={v.id} onClick={() => setActiveId(v.id)} title={`${v.title} · ${v.source} · ${new Date(v.at).toLocaleTimeString()}`}
            className={`px-2 py-0.5 rounded text-[10px] whitespace-nowrap border ${v.id === active.id ? 'bg-purple-900/60 border-purple-500 text-purple-100' : 'border-gray-700 text-gray-400 hover:text-gray-200'}`}>
            v{v.n} {v.title}
          </button>
        ))}
        <button type="button" className="ml-auto p-1 text-gray-600 hover:text-red-400" title="Delete this version"
          onClick={() => { const rest = versions.filter((v) => v.id !== active.id); setVersions(rest); setActiveId(rest[rest.length - 1]?.id || null); }}><Trash2 size={11} /></button>
      </div>

      <div className="flex-1 min-h-0">
        {tab === 'preview' && <Frame html={active.html} net={net} runKey={runKey} label={`Preview v${active.n}`} />}
        {tab === 'source' && (
          <div className="h-full flex flex-col">
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} data-testid="canvas-source"
              className="flex-1 min-h-0 w-full resize-none bg-black text-gray-100 p-2 text-[11px] font-mono outline-none" />
            <div className="flex items-center gap-2 p-1.5 border-t border-gray-800">
              <button type="button" className={btn} disabled={!dirty} data-testid="canvas-save-version"
                onClick={() => { const next = addVersion(versions, draft, active.title, `edited v${active.n}`); setVersions(next); setActiveId(next[next.length - 1].id); setTab('preview'); }}>
                <Save size={12} /> Save as new version
              </button>
              <button type="button" className={btn} disabled={!dirty} onClick={() => setDraft(active.html)}>Discard edits</button>
              <span className="text-[10px] text-gray-500">{dirty ? 'Edited (not saved)' : `v${active.n} · ${active.source}`}</span>
            </div>
          </div>
        )}
        {tab === 'compare' && (
          <div className="h-full flex flex-col" data-testid="canvas-compare">
            <div className="flex items-center gap-2 px-2 py-1 text-[10px] text-gray-400 border-b border-gray-800">
              A <select className="bg-black border border-gray-700 rounded" value={A.id} onChange={(e) => setAId(e.target.value)}>
                {versions.map((v) => <option key={v.id} value={v.id}>v{v.n} {v.title}</option>)}</select>
              B <select className="bg-black border border-gray-700 rounded" value={B.id} onChange={(e) => setBId(e.target.value)}>
                {versions.map((v) => <option key={v.id} value={v.id}>v{v.n} {v.title}</option>)}</select>
            </div>
            <div className="flex-1 min-h-0 grid grid-cols-2 gap-px bg-gray-800">
              <div className="min-h-0 flex flex-col"><div className="text-[10px] px-1 bg-black text-gray-400">A · v{A.n}</div><div className="flex-1 min-h-0"><Frame html={A.html} net={net} runKey={runKey} label={`Compare A v${A.n}`} /></div></div>
              <div className="min-h-0 flex flex-col"><div className="text-[10px] px-1 bg-black text-gray-400">B · v{B.n}</div><div className="flex-1 min-h-0"><Frame html={B.html} net={net} runKey={runKey} label={`Compare B v${B.n}`} /></div></div>
            </div>
            <pre className="h-[28%] overflow-auto text-[10px] leading-tight p-1 bg-black border-t border-gray-800" data-testid="canvas-diff">
              {diffLines(A.html, B.html).filter((d, i, all) => d.op !== ' ' || all[i - 1]?.op !== ' ' || all[i + 1]?.op !== ' ').map((d, i) => (
                <div key={i} className={d.op === '+' ? 'text-emerald-300 bg-emerald-950/40' : d.op === '-' ? 'text-red-300 bg-red-950/40' : 'text-gray-500'}>{d.op} {d.line}</div>
              ))}
            </pre>
          </div>
        )}
      </div>

      <form className="flex gap-1.5 p-1.5 border-t border-gray-800 bg-black" onSubmit={(e) => { e.preventDefault(); if (ask.trim() && !revising) { onRevise(active.html, ask.trim()); setAsk(''); } }}>
        <input value={ask} onChange={(e) => setAsk(e.target.value)} disabled={revising} data-testid="canvas-revise-input"
          placeholder={revising ? 'Milla is revising…' : `Ask Milla to change v${active.n}…`}
          className="flex-1 bg-black text-gray-200 text-[11px] font-mono px-2 py-1 rounded outline-none border border-gray-800 focus:border-purple-500/50" />
        <button type="submit" disabled={revising || !ask.trim()} className="px-2 rounded bg-purple-700 text-white text-[11px] flex items-center gap-1 disabled:opacity-40"><Wand2 size={12} /> Revise</button>
        <button type="button" className={btn} onClick={() => { setTab('preview'); setRunKey((k) => k + 1); }}><Play size={12} /></button>
      </form>
    </div>
  );
}
