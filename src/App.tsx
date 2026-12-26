import React, { useState, useEffect, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import { Terminal as TerminalIcon, Folder, File, Play, Pause, Volume2, VolumeX, Image as ImageIcon, Code, Users, Maximize2, Minimize2, Upload, CheckCircle2, Power, FileCode, Save, Mic, MicOff, Wifi, LogOut, Settings, Shield, Activity, Cpu, Layers, StopCircle, RefreshCw, Send, Sparkles, Bot, Copy, Check, Video, Wand2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { LocalExplorer, LocalToggle, LocalWorkspace, ModeSwitch, ModeBanner, useMode, isDesktop } from './desktop/local';
import { Canvas, CanvasVersion, loadVersions, saveVersions, addVersion } from './desktop/canvas';
import { asPreview, codeBlocks, htmlFromReply, langFromPath, runInCanvas, titleOf } from './desktop/canvas-util';
import { EditMenu } from './desktop/edit-menu';
// Local-only: no cloud accounts. The single user is Danny.
type User = { uid: string; displayName?: string | null; email?: string | null };

// Types
type VFSNode = { path: string, type: 'file' | 'directory', content?: string, children?: string[], ownerId?: string, updatedAt?: number };
type VFS = Record<string, VFSNode>;

type HistoryEntry = {
  id: string;
  type: 'command' | 'input' | 'output' | 'error' | 'image' | 'video' | 'sandbox';
  text?: string;
  url?: string;
  pip?: boolean;
  code?: string;
  timestamp: number;
  userId: string;
};

export default function App() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [vfs, setVfs] = useState<VFS>({});
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [input, setInput] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [user, setUser] = useState<User | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [rightPanel, setRightPanel] = useState<'sandbox' | 'editor' | 'sandbox-monitor' | 'gemini-chat' | null>(null);
  const [activeSandbox, setActiveSandbox] = useState<string | null>(null);
  // v0.3 canvas: everything Milla builds opens here (versions survive restarts).
  const [canvasVersions, setCanvasVersionsRaw] = useState<CanvasVersion[]>(() => loadVersions());
  const [canvasActive, setCanvasActive] = useState<string | null>(null);
  const [canvasOpen, setCanvasOpen] = useState(true);
  const [canvasRevising, setCanvasRevising] = useState(false);
  const setCanvasVersions = (v: CanvasVersion[]) => { setCanvasVersionsRaw(v); saveVersions(v); };
  const canvasRef = useRef<{ list: CanvasVersion[] }>({ list: canvasVersions });
  canvasRef.current.list = canvasVersions;
  const openInCanvas = (html: string, source: string, title?: string) => {
    const next = addVersion(canvasRef.current.list, html, title || titleOf(html), source);
    setCanvasVersions(next); setCanvasActive(next[next.length - 1].id); setCanvasOpen(true);
    setRightPanel('gemini-chat');
  };
  const openInCanvasRef = useRef(openInCanvas);
  openInCanvasRef.current = openInCanvas;
  const vfsRef = useRef<VFS>({});
  vfsRef.current = vfs;
  const lastCmdRef = useRef('');
  const pendingPreviewRef = useRef<{ path: string; source: string } | null>(null);
  const showPreview = (html: string, source: string, title?: string) => {
    openInCanvasRef.current(html, source, title || titleOf(html));
  };
  const previewPath = (path: string, source: string) => {
    const node = vfsRef.current[path];
    const html = node?.content ? asPreview(node.content, langFromPath(path)) : null;
    if (html) {
      pendingPreviewRef.current = null;
      showPreview(html, source, path.split('/').pop() || undefined);
      return;
    }
    pendingPreviewRef.current = { path, source };
  };
  const considerPreviewRef = useRef<(entry: any) => void>(() => {});
  considerPreviewRef.current = (entry: any) => {
    const type = String(entry?.type || '');
    const text = String(entry?.text || '');
    if (type === 'input' || type === 'command') {
      lastCmdRef.current = text.trim();
      return;
    }
    if (entry?.isChat) return;
    const cmd = lastCmdRef.current;
    if (entry?.code) {
      const html = asPreview(String(entry.code), 'html');
      if (html) showPreview(html, cmd || 'ran');
      return;
    }
    const sandboxUrl = String(entry?.sandboxUrl || '');
    if (sandboxUrl) {
      previewPath(sandboxUrl.replace(/^\/vfs/, ''), cmd || 'generate-app');
      return;
    }
    const cat = cmd.match(/^cat\s+(\S+)/);
    if (cat && langFromPath(cat[1])) {
      const html = asPreview(text, langFromPath(cat[1]));
      if (html) showPreview(html, cmd, cat[1].split('/').pop());
      return;
    }
    const ran = /^(generate-app|ask|local-ask|agent)\b/.test(cmd);
    if (!ran) return;
    const direct = asPreview(text, '');
    if (direct && (/^<!doctype html|^<html/i.test(text.trim()) || htmlFromReply(text))) {
      showPreview(direct, cmd);
      return;
    }
    const block = codeBlocks(text).find((b) => ['html', 'htm', 'svg', 'js', 'javascript', 'mjs', 'css'].includes(b.lang));
    if (block) {
      const html = asPreview(block.code, block.lang === 'javascript' || block.lang === 'mjs' ? 'js' : block.lang);
      if (html) showPreview(html, cmd);
    }
  };
  useEffect(() => {
    const pending = pendingPreviewRef.current;
    if (!pending) return;
    const node = vfs[pending.path];
    if (!node?.content) return;
    const html = asPreview(node.content, langFromPath(pending.path));
    pendingPreviewRef.current = null;
    if (html) showPreview(html, pending.source, pending.path.split('/').pop() || undefined);
  }, [vfs]);
  useEffect(() => { (window as any).__aetherOpenInCanvas = (html: string, source = 'test', title?: string) => openInCanvasRef.current(html, source, title); }, []);
  const [editorFile, setEditorFile] = useState<string | null>(null);
  const [editorContent, setEditorContent] = useState('');
  const [editorSaveStatus, setEditorSaveStatus] = useState('');
  const saveEditor = () => {
    if (!socket?.connected || !editorFile) { setEditorSaveStatus('Not connected; file not saved.'); return; }
    setEditorSaveStatus('Saving…');
    socket.timeout(5000).emit('vfs_save', { path: editorFile, content: editorContent }, (err: Error | null, result?: { ok: boolean; error?: string }) => {
      setEditorSaveStatus(err ? 'Save timed out; check the file before retrying.' : result?.ok ? 'Saved' : result?.error || 'Save failed.');
    });
  };
  const [commandHistory, setCommandHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const [showSetup, setShowSetup] = useState(false);
  const [isBooting, setIsBooting] = useState(true);
  const getInitialBootVideo = () => {
    const saved = localStorage.getItem('aetherterm_boot_video');
    if (!saved || saved.includes('TearsOfSteel.mp4')) {
      localStorage.setItem('aetherterm_boot_video', '/boot-video.mp4');
      return '/boot-video.mp4';
    }
    return saved;
  };
  const [bootVideo, setBootVideo] = useState(getInitialBootVideo());
  const [isListening, setIsListening] = useState(false);
  const [prediction, setPrediction] = useState('');
  const [isLocalMode, setIsLocalMode] = useState(false);
  const [sandboxMetrics, setSandboxMetrics] = useState<{ workspaceSize: string, processes: any[] }>({ workspaceSize: '0 KB', processes: [] });

  const [sessionId, setSessionId] = useState(() => {
    return new URLSearchParams(window.location.search).get('session') || 'lobby';
  });
  const mode = useMode(); // 'sandbox' | 'real' (v0.3; replaces the old cosmetic SANDBOX toggle)
  const [typingUser, setTypingUser] = useState<string | null>(null);
  const [millaTyping, setMillaTyping] = useState(false);

  // Gemini Workspace States
  const [geminiMode, setGeminiMode] = useState<'chat' | 'image' | 'video' | 'code'>('chat');
  const [geminiPrompt, setGeminiPrompt] = useState('');
  const [geminiChatHistory, setGeminiChatHistory] = useState<Array<{ role: 'user' | 'model', content: string, mediaUrl?: string, mediaType?: 'image' | 'video' }>>([]);
  const [geminiLoading, setGeminiLoading] = useState(false);
  const [videoOperationName, setVideoOperationName] = useState<string | null>(null);

  // Tab completion commands
  const ALL_COMMANDS = ['help', 'clear', 'ls', 'cat', 'mkdir', 'touch', 'echo', 'play', 'pip', 'view', 'ask', 'generate-app', 'generate-image', 'github', 'github-sync', 'agent', 'local-ask', 'ollama', 'set-boot', 'edit', 'nix', 'pkg', 'sandbox'];
  const [onlineUsers, setOnlineUsers] = useState<string[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [apiKeys, setApiKeys] = useState({
    openai: localStorage.getItem('aetherterm_openai_key') || '',
    anthropic: localStorage.getItem('aetherterm_anthropic_key') || '',
    gemini: localStorage.getItem('aetherterm_gemini_key') || '',
    ollamaUrl: localStorage.getItem('aetherterm_ollama_url') || 'http://127.0.0.1:11434',
  });
  const [ollamaModel, setOllamaModel] = useState(localStorage.getItem('aetherterm_ollama_model') || 'devmilla:latest');
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  // Tell the server which local model to use for Milla (picked in Settings).
  useEffect(() => { if (socket && ollamaModel) socket.emit('use_model', { model: ollamaModel }); }, [socket, ollamaModel]);
  const [ollamaModelError, setOllamaModelError] = useState('');
  const [defaultLlm, setDefaultLlm] = useState(localStorage.getItem('aetherterm_default_llm') || 'local');
  const bottomRef = useRef<HTMLDivElement>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const justSubmittedRef = useRef('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !socket) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      socket.emit('upload_file', { path: `/home/${file.name}`, content, vfs });
    };
    reader.readAsDataURL(file);
  };

  const handleMountLocal = async () => {
    try {
      // @ts-ignore - File System Access API
      const dirHandle = await window.showDirectoryPicker();
      const localRoot = `/local`;
      
      const newNodes: VFSNode[] = [];
      newNodes.push({ path: localRoot, type: 'directory', children: [], ownerId: user?.uid || 'local', updatedAt: Date.now() });

      const processHandle = async (handle: any, currentPath: string) => {
        if (handle.kind === 'file') {
          const file = await handle.getFile();
          try {
            const content = await file.text();
            newNodes.push({ path: currentPath, type: 'file', content, ownerId: user?.uid || 'local', updatedAt: Date.now() });
          } catch (e) {
            // Skip binary files
          }
          return currentPath;
        } else if (handle.kind === 'directory') {
          const children = [];
          for await (const entry of handle.values()) {
            const childPath = `${currentPath}/${entry.name}`;
            children.push(childPath);
            await processHandle(entry, childPath);
          }
          newNodes.push({ path: currentPath, type: 'directory', children, ownerId: user?.uid || 'local', updatedAt: Date.now() });
          return currentPath;
        }
      };

      await processHandle(dirHandle, localRoot);
      
      if (vfs['/']) {
        if (!vfs['/'].children?.includes(localRoot)) {
          newNodes.push({ ...vfs['/'], children: [...(vfs['/'].children || []), localRoot] });
        }
      }

      socket?.emit('sync_vfs_batch', { nodes: newNodes });
      setHistory(prev => [...prev, { id: Date.now().toString(), type: 'output', text: `Mounted local directory to /local`, timestamp: Date.now(), userId: user?.uid || 'local' }]);
      
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        setHistory(prev => [...prev, { id: Date.now().toString(), type: 'error', text: `Failed to mount local directory: ${err.message}`, timestamp: Date.now(), userId: user?.uid || 'local' }]);
      }
    }
  };

  useEffect(() => {
    setIsAuthReady(true);
  }, []);

  useEffect(() => {
    if (!isAuthReady) return;

    if (!user) {
      setIsLocalMode(true);
    } else {
      setIsLocalMode(false);
    }

    if (!localStorage.getItem('aetherterm_setup_complete')) {
      setShowSetup(true);
    }

    const newSocket = io();
    setSocket(newSocket);

    newSocket.on('connect', () => newSocket.emit('join', {
      username: user ? (user.displayName || user.email?.split('@')[0]) : 'Danny',
      sessionId
    }));

    let unsubscribeVfs = () => {};
    let unsubscribeHistory = () => {};

    {
      // Local Mode VFS
      const initialVfs: VFS = {
        '/': { path: '/', type: 'directory', children: ['/home', '/bin'], ownerId: 'local', updatedAt: Date.now() },
        '/home': { path: '/home', type: 'directory', children: [], ownerId: 'local', updatedAt: Date.now() },
        '/bin': { path: '/bin', type: 'directory', children: [], ownerId: 'local', updatedAt: Date.now() },
      };
      setVfs(initialVfs);
      setHistory([]);
    }

    newSocket.on('milla_typing', (on: boolean) => setMillaTyping(!!on));

    newSocket.on('sync_all_history', (serverHistory: HistoryEntry[]) => {
      setHistory(serverHistory);
    });

    newSocket.on('sync_all_vfs', (serverVfs: VFSNode[]) => {
      setVfs(Object.fromEntries(serverVfs.map(n => [n.path, n])));
    });

    newSocket.on('editor_change', (data: { path: string, content: string }) => {
      if (editorFile === data.path) {
        setEditorContent(data.content);
      }
    });

    newSocket.on('open_sandbox_monitor', () => {
      setRightPanel('sandbox-monitor');
    });

    newSocket.on('sandbox_metrics', (data: { workspaceSize: string, processes: any[] }) => {
      setSandboxMetrics(data);
    });

    newSocket.on('users_update', (users: string[]) => {
      setOnlineUsers(users);
    });

    newSocket.on('sync_vfs', (nodes: VFSNode[]) => {
      setVfs(prev => {
        const next = { ...prev };
        nodes.forEach(n => next[n.path] = n);
        return next;
      });
    });

    newSocket.on('purge_vfs_paths', (paths: string[]) => {
      setVfs(prev => {
        const next = { ...prev };
        paths.forEach(p => delete next[p]);
        return next;
      });
    });

    newSocket.on('sync_history', (entry: any) => {
      setHistory(prev => {
        const text = String(entry?.text || '');
        const echoed = (entry?.type === 'input' || entry?.type === 'command')
          && prev.some((e) => (e.type === 'command' || e.type === 'input') && e.text === text && Date.now() - (e.timestamp || 0) < 5000);
        if (echoed) return prev;
        return [...prev, entry];
      });
      considerPreviewRef.current(entry);
    });

    newSocket.on('open_editor', (data: { path: string, content: string }) => {
      setEditorFile(data.path);
      setEditorContent(data.content);
      setRightPanel('editor');
    });

    newSocket.on('request_ollama_models', async (data: { id: string }) => {
      try {
        const ollamaUrl = localStorage.getItem('aetherterm_ollama_url') || 'http://127.0.0.1:11434';
        const response = await fetch(`${ollamaUrl}/api/tags`);
        if (response.ok) {
          const result = await response.json();
          newSocket.emit(`response_ollama_models_${data.id}`, { models: result.models });
        } else {
          newSocket.emit(`response_ollama_models_${data.id}`, { error: `Ollama returned status ${response.status}` });
        }
      } catch (err: any) {
        newSocket.emit(`response_ollama_models_${data.id}`, { error: `Could not connect to Ollama.` });
      }
    });

    newSocket.on('set_ollama_model', (data: { model: string }) => {
      if (!data?.model) return;
      localStorage.setItem('aetherterm_ollama_model', data.model);
      setOllamaModel(data.model);
    });

    newSocket.on('ollama_defaults', (data: { model?: string; url?: string }) => {
      if (data?.model && !localStorage.getItem('aetherterm_ollama_model')) {
        localStorage.setItem('aetherterm_ollama_model', data.model);
        setOllamaModel(data.model);
      }
      if (data?.url && !localStorage.getItem('aetherterm_ollama_url')) {
        localStorage.setItem('aetherterm_ollama_url', data.url);
        setApiKeys(prev => ({ ...prev, ollamaUrl: data.url as string }));
      }
    });

    newSocket.on('request_local_llm', async (data: { id: string, prompt: string }) => {
      try {
        const ollamaUrl = localStorage.getItem('aetherterm_ollama_url') || 'http://127.0.0.1:11434';
        const model = localStorage.getItem('aetherterm_ollama_model') || 'devmilla:latest';
        const response = await fetch(`${ollamaUrl}/api/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: model,
            prompt: data.prompt,
            stream: false
          })
        });
        if (response.ok) {
          const result = await response.json();
          newSocket.emit(`response_local_llm_${data.id}`, { text: result.response });
        } else {
          newSocket.emit(`response_local_llm_${data.id}`, { error: `Ollama returned status ${response.status}` });
        }
      } catch (err: any) {
        newSocket.emit(`response_local_llm_${data.id}`, { error: `Could not connect to Ollama. Make sure it is running locally and CORS is configured.` });
      }
    });

    newSocket.on('sync_input', (data: { text: string, user: string }) => {
      if (data.text && data.text === justSubmittedRef.current) {
        justSubmittedRef.current = '';
        setInput('');
        setTypingUser(null);
        return;
      }
      setInput(data.text);
      if (data.user && data.user !== (user ? (user.displayName || user.email?.split('@')[0]) : 'Danny')) {
        setTypingUser(data.user);
      } else {
        setTypingUser(null);
      }
    });

    newSocket.on('gemini_chat_response', (data: any) => {
      setGeminiLoading(false);
      if (data.error) {
        setGeminiChatHistory(prev => [...prev, { role: 'model', content: `Error: ${data.error}` }]);
      } else {
        setGeminiChatHistory(prev => [...prev, { role: 'model', content: data.text }]);
      }
    });

    newSocket.on('gemini_generate_image_response', (data: any) => {
      setGeminiLoading(false);
      if (data.error) {
        setGeminiChatHistory(prev => [...prev, { role: 'model', content: `Error generating image: ${data.error}` }]);
      } else {
        setGeminiChatHistory(prev => [...prev, { role: 'model', content: `Generated successfully: [File: ${data.filepath}]`, mediaUrl: data.url, mediaType: 'image' }]);
      }
    });

    newSocket.on('gemini_generate_video_response', (data: any) => {
      if (data.error) {
        setGeminiLoading(false);
        setGeminiChatHistory(prev => [...prev, { role: 'model', content: `Error initiating video generation: ${data.error}` }]);
      } else {
        setVideoOperationName(data.operationName);
        setGeminiChatHistory(prev => [...prev, { role: 'model', content: `Working on your video...` }]);
      }
    });

    newSocket.on('gemini_get_video_status_response', (data: any) => {
      if (data.error) {
        setGeminiLoading(false);
        setVideoOperationName(null);
        setGeminiChatHistory(prev => [...prev, { role: 'model', content: `Error generating video: ${data.error}` }]);
      } else if (data.done) {
        setGeminiLoading(false);
        setVideoOperationName(null);
        setGeminiChatHistory(prev => [...prev, { role: 'model', content: `Video generated successfully! [File: ${data.filepath}]`, mediaUrl: data.url, mediaType: 'video' }]);
      }
    });

    newSocket.on('canvas_revise_response', (data: any) => {
      setCanvasRevising(false);
      if (data.error) setGeminiChatHistory(prev => [...prev, { role: 'model', content: `I couldn't revise it: ${data.error}` }]);
      else {
        openInCanvasRef.current(data.code, `revised: ${String(data.request || '').slice(0, 40)}`);
        setGeminiChatHistory(prev => [...prev, { role: 'model', content: `Done. The revision is a new version in the canvas.` }]);
      }
    });

    newSocket.on('gemini_generate_code_response', (data: any) => {
      setGeminiLoading(false);
      if (data.error) {
        setGeminiChatHistory(prev => [...prev, { role: 'model', content: `Error generating app: ${data.error}` }]);
      } else {
        openInCanvasRef.current(data.code, 'Generate App');
        setGeminiChatHistory(prev => [...prev, { role: 'model', content: `Built it. It's open in the canvas above. [File: ${data.filepath}]` }]);
      }
    });

    return () => {
      newSocket.close();
      unsubscribeVfs();
      unsubscribeHistory();
    };
  }, [user, isAuthReady]);

  useEffect(() => {
    if (!videoOperationName || !socket) return;
    
    const interval = setInterval(() => {
      socket.emit('gemini_get_video_status', { 
        operationName: videoOperationName,
        prompt: geminiChatHistory[geminiChatHistory.length - 1]?.content || ''
      });
    }, 4000);

    return () => clearInterval(interval);
  }, [videoOperationName, socket, geminiChatHistory]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [history]);

  const chatCount = history.reduce((n, entry) => n + ((entry as any).isChat ? 1 : 0), 0);
  useEffect(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [chatCount]);

  useEffect(() => {
    if (!showSettings) return;
    const url = (apiKeys.ollamaUrl || 'http://127.0.0.1:11434').replace(/\/$/, '');
    let cancelled = false;
    fetch(`${url}/api/tags`)
      .then(async (response) => {
        if (!response.ok) throw new Error(`Ollama returned ${response.status}`);
        return response.json();
      })
      .then((data) => {
        if (cancelled) return;
        const names = Array.from(new Set<string>(
          (data.models || []).map((m: { name?: string }) => m.name).filter((name: string | undefined): name is string => !!name)
        ));
        setOllamaModels(names);
        setOllamaModelError('');
      })
      .catch(() => {
        if (cancelled) return;
        setOllamaModels([]);
        setOllamaModelError('Could not list models from that URL. Ollama has to be running, and this page has to be allowed (OLLAMA_ORIGINS=*). You can still type a model name.');
      });
    return () => { cancelled = true; };
  }, [showSettings, apiKeys.ollamaUrl]);

  const handleCommand = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || !socket) return;

    const trimmedInput = input.trim();
    setCommandHistory(prev => [...prev, trimmedInput]);
    setHistoryIndex(-1);
    setPrediction('');
    const stamp = Date.now();
    if (trimmedInput !== 'clear') {
      setHistory(prev => [...prev, {
        id: `cmd-${stamp}`,
        type: 'command',
        text: trimmedInput,
        timestamp: stamp,
        userId: user?.uid || 'local',
      }]);
    }

    if (trimmedInput === 'clear') {
      setHistory([]);
      setInput('');
      return;
    }

    const [command, ...args] = trimmedInput.split(' ');

    if (command === 'set-boot') {
      const target = args[0];
      if (!target) return;
      let urlToSave = target;
      if (target.startsWith('/')) {
        const node = vfs[target];
        if (node && node.type === 'file' && node.content) {
          urlToSave = node.content;
        } else {
          setHistory(prev => [...prev, { id: Date.now().toString(), type: 'error', text: `File not found in VFS: ${target}`, timestamp: Date.now(), userId: user?.uid || 'local' }]);
          setInput('');
          return;
        }
      }
      
      try {
        localStorage.setItem('aetherterm_boot_video', urlToSave);
        setBootVideo(urlToSave);
        setHistory(prev => [...prev, { id: Date.now().toString(), type: 'output', text: `Boot clip stored. It does not play when the app opens.`, timestamp: Date.now(), userId: user?.uid || 'local' }]);
      } catch (err) {
        setHistory(prev => [...prev, { id: Date.now().toString(), type: 'error', text: `Failed to save boot video. The file is likely too large for local storage (limit ~5MB). Try a smaller file or an external URL.`, timestamp: Date.now(), userId: user?.uid || 'local' }]);
      }
      
      setInput('');
      return;
    }

    const text = (command === 'ask' && defaultLlm === 'local')
      ? `local-ask ${args.join(' ')}`
      : trimmedInput;
    justSubmittedRef.current = text;
    socket.emit('input', { text });
    setInput('');
    socket?.emit('input_change', { text: '', timestamp: Date.now() });
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || !socket) return;

    socket.emit('chat_message', {
      message: chatInput.trim()
    });
    setChatInput('');
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setInput(val);
    socket?.emit('input_change', { text: val, timestamp: Date.now() });
    if (!val) {
      setPrediction('');
      return;
    }

    const parts = val.split(' ');
    if (parts.length === 1) {
      const match = ALL_COMMANDS.find(c => c.startsWith(val));
      setPrediction(match ? match : '');
    } else {
      const lastPart = parts[parts.length - 1];
      const paths = Object.keys(vfs);
      const match = paths.find(p => p.startsWith(lastPart));
      if (match) {
        parts[parts.length - 1] = match;
        setPrediction(parts.join(' '));
      } else {
        setPrediction('');
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      if (prediction) {
        setInput(prediction);
        socket?.emit('input_change', { text: prediction, timestamp: Date.now() });
        setPrediction('');
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (commandHistory.length > 0) {
        const newIndex = historyIndex < commandHistory.length - 1 ? historyIndex + 1 : historyIndex;
        setHistoryIndex(newIndex);
        const txt = commandHistory[commandHistory.length - 1 - newIndex];
        setInput(txt);
        socket?.emit('input_change', { text: txt, timestamp: Date.now() });
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIndex > 0) {
        const newIndex = historyIndex - 1;
        setHistoryIndex(newIndex);
        const txt = commandHistory[commandHistory.length - 1 - newIndex];
        setInput(txt);
        socket?.emit('input_change', { text: txt, timestamp: Date.now() });
      } else if (historyIndex === 0) {
        setHistoryIndex(-1);
        setInput('');
        socket?.emit('input_change', { text: '', timestamp: Date.now() });
      }
    }
  };

  const toggleVoiceCommand = () => {
    if (isListening) return;
    
    // @ts-ignore - Web Speech API
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setHistory(prev => [...prev, { id: Date.now().toString(), type: 'error', text: 'Speech recognition is not supported in this browser.', timestamp: Date.now(), userId: user?.uid || 'local' }]);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = 'en-US';

    recognition.onstart = () => setIsListening(true);
    
    recognition.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript;
      setInput(transcript.toLowerCase().replace(/[.,?!]/g, ''));
    };

    recognition.onerror = (event: any) => {
      console.error('Speech recognition error', event.error);
      setIsListening(false);
    };

    recognition.onend = () => setIsListening(false);
    
    recognition.start();
  };

  const renderHistoryEntry = (entry: HistoryEntry) => {
    const resolveUrl = (url?: string) => {
      if (!url) return '';
      if (url.startsWith('/') && vfs[url] && vfs[url].content) {
        return vfs[url].content;
      }
      return url;
    };

    switch (entry.type) {
      case 'command':
      case 'input':
        return (
          <div key={entry.id} className="select-text whitespace-pre-wrap">
            <span className="text-cyan-500 font-bold">aether@term:~$ </span>
            <span className="text-gray-100">{entry.text}</span>
          </div>
        );
      case 'output':
        if ((entry as any).isChat) return null;
        if ((entry as any).mediaUrl) {
          const mu = resolveUrl((entry as any).mediaUrl);
          return (
            <div key={entry.id} className="my-2">
              {entry.text && <div className="text-gray-300 whitespace-pre-wrap mb-1">{entry.text}</div>}
              {(entry as any).mediaType === 'image'
                ? <img src={mu} alt="" className="max-w-md rounded border border-gray-700" referrerPolicy="no-referrer" />
                : <VideoPlayer url={mu} pip={(entry as any).mediaType === 'pip'} />}
            </div>
          );
        }
        return <div key={entry.id} className="text-gray-300 whitespace-pre-wrap select-text">{entry.text}</div>;
      case 'error':
        return <div key={entry.id} className="text-red-400 select-text">{entry.text}</div>;
      case 'image':
        return (
          <div key={entry.id} className="my-2">
            <img src={resolveUrl(entry.url)} alt="Terminal output" className="max-w-md rounded border border-gray-700" referrerPolicy="no-referrer" />
          </div>
        );
      case 'video':
        return (
          <div key={entry.id} className="my-2">
            <VideoPlayer url={resolveUrl(entry.url)} pip={entry.pip} />
          </div>
        );
      case 'sandbox':
        return (
          <div key={entry.id} className="my-2 p-4 border border-purple-500/30 bg-purple-500/10 rounded flex items-center justify-between">
            <div className="flex items-center gap-2 text-purple-300">
              <Code size={18} />
              <span>App Generated Successfully</span>
            </div>
            <button 
              onClick={() => {
                openInCanvas(entry.code!, 'terminal');
              }}
              className="px-3 py-1 bg-purple-600 hover:bg-purple-500 text-white rounded text-sm transition-colors"
            >
              Open Sandbox
            </button>
          </div>
        );
      default:
        return null;
    }
  };

  if (!isAuthReady) {
    return <div className="flex h-screen bg-[#070b10] items-center justify-center text-cyan-400 font-mono">Initializing Systems...</div>;
  }

  return (
    <div className="flex h-screen bg-[#05080c] text-gray-200 font-mono overflow-hidden relative p-2 gap-2">
      <EditMenu />
      {/* Boot Screen */}
      <AnimatePresence>
        {isBooting && (
          <motion.div 
            className="absolute inset-0 z-[100] bg-black flex items-center justify-center overflow-hidden"
            exit={{ opacity: 0, scale: 1.05 }}
            transition={{ duration: 0.8, ease: "easeInOut" }}
          >
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              className="flex flex-col items-center gap-8"
            >
              <div className="relative">
                <img src="/cat-stalk.png" alt="" className="h-24 w-auto relative z-10 select-none" />
                <div className="absolute inset-0 bg-cyan-500 blur-xl opacity-30" />
              </div>
              <button 
                onClick={() => setIsBooting(false)}
                className="px-8 py-3 bg-transparent border border-cyan-500/50 text-cyan-400 font-bold rounded hover:bg-cyan-900/30 hover:border-cyan-400 transition-all tracking-[0.2em] flex items-center gap-3 group"
              >
                <Power size={18} className="group-hover:text-white transition-colors" />
                ENTER
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Left Sidebar - VFS */}
      <div className="w-64 rounded-2xl border border-cyan-900/40 bg-black flex flex-col overflow-hidden">
        {(!isDesktop || mode === 'sandbox') && <div className="p-4 border-b border-gray-800 flex items-center justify-between text-cyan-400">
          <div className="flex items-center gap-2">
            <Folder size={18} />
            <span className="font-bold tracking-wider">FILE SYSTEM</span>
            {isDesktop && <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-900/40 text-amber-300 border border-amber-600/40">SANDBOX VFS</span>}
          </div>
          <div className="flex items-center gap-2">
            <button onClick={handleMountLocal} className="hover:text-cyan-300 transition-colors" title="Mount Local Folder">
              <Folder size={16} />
            </button>
            <button onClick={() => fileInputRef.current?.click()} className="hover:text-cyan-300 transition-colors" title="Upload File">
              <Upload size={16} />
            </button>
          </div>
          <input type="file" ref={fileInputRef} className="hidden" onChange={handleFileUpload} />
        </div>}
        {(!isDesktop || mode === 'sandbox') && <div className="flex-1 overflow-y-auto p-4" data-testid="vfs-tree">
          {Object.entries(vfs)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([path, node]: [string, VFSNode]) => {
              const depth = Math.max(0, path.split('/').length - 2);
              const name = path === '/' ? '/' : path.split('/').pop();
              return (
                <div 
                  key={path} 
                  className="flex items-center gap-2 py-1 text-sm hover:text-cyan-300 cursor-pointer transition-colors"
                  style={{ paddingLeft: `${depth * 16}px` }}
                  onClick={() => {
                    if (node.type === 'file') {
                      setEditorFile(path);
                      setEditorContent(node.content || '');
                      setRightPanel('editor');
                    }
                  }}
                >
                  {node.type === 'directory' ? <Folder size={14} className="text-yellow-500 shrink-0" /> : <File size={14} className="text-gray-400 shrink-0" />}
                  <span className="truncate">{name}</span>
                </div>
              );
          })}
        </div>}
        <LocalExplorer />
        <div className="p-4 border-t border-gray-800 flex items-center justify-between text-sm">
          <div className="flex items-center gap-2 text-gray-400">
            <Users size={14} />
            <span className="truncate max-w-[150px]">Danny · local</span>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => setShowSettings(true)} className="text-gray-500 hover:text-cyan-400 transition-colors" title="Settings">
              <Settings size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* Main Terminal Area */}
      <div className="flex-1 flex flex-col relative rounded-2xl border border-cyan-900/40 bg-[#070b10] overflow-hidden">
        <LocalWorkspace />
        <ModeBanner />
        <div className="p-4 border-b border-gray-800 flex items-center justify-between bg-[#0c141c] flex-wrap gap-2">
          <div className="flex items-center gap-3 text-cyan-400 flex-wrap">
            <TerminalIcon size={18} />
            <span className="font-bold tracking-wider">AETHER_TERM v2.0</span>
            <div className="h-4 w-px bg-gray-800" />
            <span className="text-xs text-purple-400 font-mono flex items-center gap-1 bg-purple-950/30 px-2 py-0.5 rounded border border-purple-500/20">
              <Users size={12} />
              Session: <span className="font-bold text-white uppercase">{sessionId}</span>
            </span>
            <button
              onClick={() => {
                let currentSession = new URLSearchParams(window.location.search).get('session');
                if (!currentSession) {
                  const randomCode = Math.random().toString(36).substring(2, 7);
                  currentSession = randomCode;
                  const newUrl = window.location.protocol + "//" + window.location.host + window.location.pathname + '?session=' + randomCode;
                  window.history.pushState({ path: newUrl }, '', newUrl);
                  setSessionId(randomCode);
                  socket?.emit('join', {
                    username: user ? (user.displayName || user.email?.split('@')[0]) : 'Danny',
                    sessionId: randomCode
                  });
                }
                const shareLink = window.location.href;
                navigator.clipboard.writeText(shareLink).then(() => {
                  setHistory(prev => [...prev, { id: Date.now().toString(), type: 'output', timestamp: Date.now(), userId: user?.uid || 'local', text: `[System]: Link copied to clipboard! Share it with collaborators to join room '${currentSession}': ${shareLink}` }]);
                });
              }}
              className="text-[11px] bg-cyan-950/50 text-cyan-400 hover:bg-cyan-900/60 border border-cyan-500/30 px-2.5 py-1 rounded transition-colors font-mono flex items-center gap-1"
              title="Copy session link to invite others"
            >
              <Copy size={11} />
              Invite Collaborators
            </button>
          </div>
          <div className="flex items-center gap-2">
            <LocalToggle />
            <button
              onClick={() => {
                setRightPanel(rightPanel === 'gemini-chat' ? null : 'gemini-chat');
              }}
              className={`px-3 py-1 rounded text-xs transition-all flex items-center gap-1.5 font-mono ${rightPanel === 'gemini-chat' ? 'bg-purple-600 hover:bg-purple-500 text-white shadow-lg shadow-purple-500/20' : 'bg-purple-950/40 text-purple-300 border border-purple-500/30 hover:bg-purple-900/40'}`}
            >
              <Sparkles size={13} className="animate-pulse" />
              Milla Workspace
            </button>
          </div>
        </div>

        <div id="terminal-history" className="flex-1 overflow-y-auto p-4 space-y-1 select-text">
          <div className="text-green-400 mb-4">
            <div className="flex items-end gap-4">
              <img src="/cat-stalk.png" alt="" className="h-16 w-auto select-none" />
              <div>
                <p className="text-cyan-300 text-lg tracking-wide">AetherTerm</p>
                <p className="mt-1 text-gray-400">Type <span className="text-cyan-400">help</span> to see available commands.</p>
              </div>
            </div>
            <p className="mt-1 text-gray-500 text-xs">Try: <span className="text-purple-400">view https://media.giphy.com/media/v1.Y2lkPTc5MGI3NjEx.../giphy.gif</span> or <span className="text-purple-400">generate-image a futuristic cyberpunk city</span></p>
          </div>
          
          {history.map(renderHistoryEntry)}
          {millaTyping && <TypingDots />}
          <div ref={bottomRef} />
        </div>

        <div id="terminal-footer-container" className="bg-[#0c141c] border-t border-gray-800 flex flex-col">
          {/* Terminal Command Input */}
          <form 
            id="terminal-command-form" 
            onSubmit={handleCommand} 
            className="px-4 py-2.5 flex items-center gap-3 relative border-b border-gray-900/80"
          >
            <span className="text-cyan-500 font-bold font-mono text-xs sm:text-sm whitespace-nowrap">aether@term:~$</span>
            <div className="flex-1 relative flex items-center">
              {prediction && prediction !== input && (
                <span className="absolute left-0 text-gray-600 pointer-events-none whitespace-pre text-xs sm:text-sm font-mono">
                  {input}<span className="opacity-50">{prediction.slice(input.length)}</span>
                </span>
              )}
              <input
                id="terminal-command-input"
                type="text"
                value={input}
                onChange={handleInputChange}
                onKeyDown={handleKeyDown}
                className="w-full bg-transparent outline-none text-gray-200 placeholder-gray-700 font-mono text-xs sm:text-sm relative z-10"
                placeholder="Enter command (e.g., help, play <url> or click mic)..."
                autoFocus
              />
              {typingUser && (
                <span className="absolute right-2 text-[10px] text-purple-400 font-mono italic animate-pulse bg-purple-950/40 px-2 py-0.5 rounded border border-purple-500/20 z-20">
                  {typingUser} is typing...
                </span>
              )}
            </div>
            <button 
              id="terminal-voice-btn"
              type="button"
              onClick={toggleVoiceCommand}
              className={`p-1.5 rounded transition-colors ${isListening ? 'bg-red-500/20 text-red-500 animate-pulse' : 'text-gray-500 hover:text-cyan-400 hover:bg-gray-800'}`}
              title="Voice Command"
            >
              {isListening ? <Mic size={16} /> : <MicOff size={16} />}
            </button>
            <ModeSwitch />
            <button 
              id="terminal-run-btn"
              type="submit"
              className={`p-1.5 rounded transition-all flex items-center justify-center ${input.trim() ? 'text-cyan-400 bg-cyan-950/30 hover:bg-cyan-900/40 border border-cyan-500/30' : 'text-gray-500 hover:text-cyan-400'}`}
              title="Run Command"
            >
              <Send size={16} />
            </button>
          </form>

        </div>
      </div>

      <aside className="order-1 w-80 shrink-0 rounded-2xl border border-cyan-900/40 bg-black flex flex-col overflow-hidden" data-testid="room-chat">
        <div className="px-3 py-2 border-b border-cyan-900/40 bg-black flex items-center justify-between text-cyan-300">
          <span className="text-[10px] uppercase tracking-wider font-bold font-mono">Chat</span>
          <span className="text-[10px] text-gray-400 font-mono flex items-center gap-1">
            <Wifi size={10} className={user ? "text-cyan-400" : "text-gray-500"} />
            {onlineUsers.length} online
          </span>
        </div>
        <div ref={chatScrollRef} className="flex-1 overflow-y-auto p-3 space-y-2 bg-black select-text">
          {history.filter((entry) => (entry as any).isChat).map((entry) => {
            const isMe = (entry as any).sender === (user ? (user.displayName || user.email?.split('@')[0]) : 'Danny');
            return (
              <div key={entry.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                <div className={`p-2.5 rounded-2xl max-w-[92%] border select-text ${isMe ? 'bg-cyan-950/50 border-cyan-500/30 text-cyan-100' : 'bg-[#2a2233] border-[#6d587f]/60 text-[#eadff3]'}`}>
                  <div className="flex items-center justify-between gap-3 mb-1">
                    <span className={`text-[10px] uppercase font-bold tracking-wider ${isMe ? 'text-cyan-300' : 'text-[#c9b0d6]'}`}>{(entry as any).sender || 'Anonymous'}</span>
                    <span className="text-[9px] text-gray-500 font-mono">{entry.timestamp ? new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</span>
                  </div>
                  <div className="text-xs break-words whitespace-pre-wrap select-text cursor-text">{entry.text}</div>
                </div>
              </div>
            );
          })}
        </div>
        <form id="terminal-chat-form" onSubmit={handleSendChat} className="p-3 border-t border-cyan-900/40 bg-black flex items-center gap-2">
          <input
            id="terminal-chat-input"
            type="text"
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            className="flex-1 bg-transparent outline-none text-gray-200 placeholder-gray-600 text-xs"
            placeholder="Message the room..."
          />
          <button id="terminal-chat-send-btn" type="submit" className="p-1.5 text-cyan-300" title="Send Chat Message">
            <Send size={15} />
          </button>
        </form>
      </aside>

      {/* Right Sidebar - Sandbox / Editor */}
      <AnimatePresence>
        {rightPanel === 'sandbox' && activeSandbox && (
          <motion.div 
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: '40%', opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            className="rounded-2xl border border-cyan-900/40 bg-white flex flex-col overflow-hidden"
          >
            <div className="p-4 bg-[#0c141c] border-b border-gray-800 flex items-center justify-between text-gray-200">
              <div className="flex items-center gap-2 text-purple-400">
                <Code size={18} />
                <span className="font-bold tracking-wider">SANDBOX</span>
              </div>
              <button 
                onClick={() => setRightPanel(null)}
                className="text-gray-400 hover:text-white transition-colors"
              >
                <Minimize2 size={18} />
              </button>
            </div>
            <div className="flex-1 bg-white relative">
              <iframe 
                srcDoc={activeSandbox} 
                className="w-full h-full border-none"
                title="Sandbox"
                sandbox="allow-scripts"
              />
            </div>
          </motion.div>
        )}

        {rightPanel === 'sandbox-monitor' && <div className="p-4 text-gray-300">Process monitoring and script execution are unavailable.</div>}

        {rightPanel === 'editor' && editorFile && (
          <motion.div 
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: '40%', opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            className="rounded-2xl border border-cyan-900/40 bg-[#121a22] flex flex-col overflow-hidden"
          >
            <div className="p-4 bg-[#0c141c] border-b border-gray-800 flex items-center justify-between text-gray-200">
              <div className="flex items-center gap-2 text-blue-400">
                <FileCode size={18} />
                <span className="font-bold tracking-wider truncate max-w-[120px]">{editorFile.split('/').pop()}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditorSaveStatus(runInCanvas(editorContent, editorFile))}
                  className="px-2.5 py-1 bg-cyan-800 hover:bg-cyan-700 text-white rounded text-xs leading-none transition-colors flex items-center gap-1 font-mono font-medium whitespace-nowrap"
                  title="Run this file in the Milla workspace canvas"
                  data-testid="editor-run"
                >
                  <Play size={12} />
                  Run
                </button>
                <button 
                  onClick={() => {
                    saveEditor();
                  }}
                  className="px-2.5 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded text-xs leading-none transition-colors flex items-center gap-1 font-mono font-medium whitespace-nowrap"
                >
                  <Save size={12} />
                  Save
                </button>
                <button 
                  onClick={() => setRightPanel(null)}
                  className="text-gray-400 hover:text-white transition-colors"
                >
                  <Minimize2 size={18} />
                </button>
              </div>
            </div>
            <div className="flex-1 relative flex flex-col">
              <div role="status" className="px-4 text-xs text-gray-400">{editorSaveStatus}</div>
              <textarea
                value={editorContent}
                onChange={(e) => {
                  const newContent = e.target.value;
                  setEditorContent(newContent);
                  setEditorSaveStatus('Unsaved changes');
                  socket?.emit('editor_change', { path: editorFile, content: newContent });
                }}
                className="flex-1 w-full bg-transparent text-[#d4d4d4] p-4 font-mono text-sm outline-none resize-none"
                spellCheck={false}
              />
            </div>
          </motion.div>
        )}

        {rightPanel === 'gemini-chat' && (
          <motion.div 
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 384, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            className="rounded-2xl border border-cyan-900/40 bg-black flex flex-col overflow-hidden w-96 shrink-0"
            data-testid="milla-workspace"
          >
            <div className="p-4 bg-black border-b border-gray-800 flex items-center justify-between text-gray-200">
              <div className="flex items-center gap-2 text-purple-400">
                <Sparkles size={18} className="animate-pulse" />
                <span className="font-bold tracking-wider font-mono text-sm">MILLA AI WORKSPACE</span>
              </div>
              <button 
                onClick={() => setRightPanel(null)}
                className="text-gray-400 hover:text-white transition-colors"
              >
                <Minimize2 size={18} />
              </button>
            </div>

            <div className="flex-1 min-h-0 flex flex-col" data-testid="workspace-canvas">
              {canvasVersions.length > 0 ? (
                <Canvas versions={canvasVersions} setVersions={setCanvasVersions} activeId={canvasActive} setActiveId={setCanvasActive}
                  revising={canvasRevising} onClose={() => setRightPanel(null)}
                  onRevise={(html, request) => { setCanvasRevising(true); setGeminiChatHistory(prev => [...prev, { role: 'user', content: `Revise the canvas: ${request}` }]); socket?.emit('canvas_revise', { html, request }); }} />
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center text-center p-6 font-mono text-gray-500">
                  <Code size={28} className="text-cyan-700 mb-3" />
                  <p className="text-cyan-200/80 text-xs">Nothing has run yet.</p>
                  <p className="text-[11px] max-w-[240px] mt-2">Run code in the terminal. HTML, JavaScript, and CSS show up here. <span className="text-cyan-400">generate-app</span> opens its preview in this panel.</p>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Setup Guide Modal */}
      <AnimatePresence>
        {showSetup && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/80 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="bg-[#0c141c] border border-cyan-500/30 rounded-lg p-6 max-w-2xl w-full shadow-2xl shadow-cyan-500/10"
            >
              <div className="flex items-center gap-3 mb-6 border-b border-gray-800 pb-4">
                <img src="/cat-stalk.png" alt="" className="h-12 w-auto" />
                <h2 className="text-2xl font-bold text-gray-100 tracking-wider">AetherTerm</h2>
              </div>
              
              <div className="space-y-4 text-gray-300 mb-8">
                <p>AetherTerm is the terminal. Here's what you can do:</p>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                  <div className="bg-black/50 p-4 rounded border border-gray-800">
                    <h3 className="text-cyan-400 font-bold flex items-center gap-2 mb-2"><Code size={16}/> AI Sandbox</h3>
                    <p className="text-sm">Type <code className="text-purple-400">generate-app a neon clock</code> to have Milla build a web app and run it instantly in the side panel.</p>
                  </div>
                  <div className="bg-black/50 p-4 rounded border border-gray-800">
                    <h3 className="text-cyan-400 font-bold flex items-center gap-2 mb-2"><Folder size={16}/> Virtual File System</h3>
                    <p className="text-sm">Upload files using the icon on the left, or clone repos with <code className="text-purple-400">github clone octocat/Hello-World</code>.</p>
                  </div>
                  <div className="bg-black/50 p-4 rounded border border-gray-800">
                    <h3 className="text-cyan-400 font-bold flex items-center gap-2 mb-2"><Play size={16}/> Rich Media</h3>
                    <p className="text-sm">Play videos inline with <code className="text-purple-400">play &lt;url&gt;</code> or view images with <code className="text-purple-400">view &lt;url&gt;</code>.</p>
                  </div>
                  <div className="bg-black/50 p-4 rounded border border-gray-800">
                    <h3 className="text-cyan-400 font-bold flex items-center gap-2 mb-2"><Users size={16}/> Multi-Agent</h3>
                    <p className="text-sm">Ask specialized agents for help: <code className="text-purple-400">agent coder how to reverse a string in python</code>.</p>
                  </div>
                </div>
                
                <div className="text-sm text-gray-500 mt-4 flex items-center gap-2">
                  <CheckCircle2 size={14} className="text-green-500" />
                  <span>Pro tip: Use the Up/Down arrow keys to cycle through your command history.</span>
                </div>
              </div>

              <div className="flex justify-end">
                <button 
                  onClick={() => {
                    localStorage.setItem('aetherterm_setup_complete', 'true');
                    setShowSetup(false);
                  }}
                  className="px-6 py-2 bg-cyan-600 hover:bg-cyan-500 text-white font-bold rounded transition-colors"
                >
                  INITIALIZE SYSTEM
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* Settings Modal */}
      <AnimatePresence>
        {showSettings && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="bg-[#0c141c] border border-gray-800 rounded-lg p-6 max-w-md w-full shadow-2xl"
            >
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-xl font-bold text-cyan-400 flex items-center gap-2">
                  <Settings size={20} />
                  System Settings
                </h2>
                <button onClick={() => setShowSettings(false)} className="text-gray-500 hover:text-white">
                  <span className="text-xl">&times;</span>
                </button>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-sm text-gray-400 mb-1">Default LLM Provider</label>
                  <select 
                    value={defaultLlm}
                    onChange={(e) => {
                      setDefaultLlm(e.target.value);
                      localStorage.setItem('aetherterm_default_llm', e.target.value);
                    }}
                    className="w-full bg-black border border-gray-700 rounded p-2 text-white focus:border-cyan-400 outline-none"
                  >
                    <option value="gemini">Gemini (cloud)</option>
                    <option value="openai">OpenAI</option>
                    <option value="anthropic">Anthropic</option>
                    <option value="local">Local (Ollama, default)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm text-gray-400 mb-1">Ollama model</label>
                  {ollamaModels.length > 0 ? (
                    <select
                      value={ollamaModel}
                      onChange={(e) => {
                        setOllamaModel(e.target.value);
                        localStorage.setItem('aetherterm_ollama_model', e.target.value);
                      }}
                      className="w-full bg-black border border-gray-700 rounded p-2 text-white focus:border-cyan-400 outline-none"
                    >
                      {!ollamaModels.includes(ollamaModel) && ollamaModel && (
                        <option value={ollamaModel}>{ollamaModel}</option>
                      )}
                      {ollamaModels.map((name) => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={ollamaModel}
                      onChange={(e) => {
                        setOllamaModel(e.target.value);
                        localStorage.setItem('aetherterm_ollama_model', e.target.value);
                      }}
                      placeholder="devmilla:latest"
                      className="w-full bg-black border border-gray-700 rounded p-2 text-white focus:border-cyan-400 outline-none text-sm"
                    />
                  )}
                  <p className="text-[10px] text-gray-600 mt-1">
                    Local chat and <span className="text-gray-400">local-ask</span> use this model. Terminal: <span className="text-gray-400">ollama list</span> then <span className="text-gray-400">ollama use name</span>.
                    {ollamaModelError ? ` ${ollamaModelError}` : ''}
                  </p>
                </div>

                <div className="pt-4 border-t border-gray-800">
                  <h3 className="text-sm font-semibold text-gray-300 mb-3">Bring Your Own Key (BYOK)</h3>
                  
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">OpenAI API Key</label>
                      <input 
                        type="password" 
                        value={apiKeys.openai}
                        onChange={(e) => {
                          setApiKeys(prev => ({ ...prev, openai: e.target.value }));
                          localStorage.setItem('aetherterm_openai_key', e.target.value);
                        }}
                        placeholder="sk-..."
                        className="w-full bg-black border border-gray-700 rounded p-2 text-white focus:border-cyan-400 outline-none text-sm"
                      />
                    </div>
                    
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">Anthropic API Key</label>
                      <input 
                        type="password" 
                        value={apiKeys.anthropic}
                        onChange={(e) => {
                          setApiKeys(prev => ({ ...prev, anthropic: e.target.value }));
                          localStorage.setItem('aetherterm_anthropic_key', e.target.value);
                        }}
                        placeholder="sk-ant-..."
                        className="w-full bg-black border border-gray-700 rounded p-2 text-white focus:border-cyan-400 outline-none text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-gray-500 mb-1">Custom Gemini API Key (Optional)</label>
                      <input 
                        type="password" 
                        value={apiKeys.gemini}
                        onChange={(e) => {
                          setApiKeys(prev => ({ ...prev, gemini: e.target.value }));
                          localStorage.setItem('aetherterm_gemini_key', e.target.value);
                        }}
                        placeholder="AIza..."
                        className="w-full bg-black border border-gray-700 rounded p-2 text-white focus:border-cyan-400 outline-none text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-gray-500 mb-1">Ollama URL (Local)</label>
                      <input 
                        type="text" 
                        value={apiKeys.ollamaUrl}
                        onChange={(e) => {
                          setApiKeys(prev => ({ ...prev, ollamaUrl: e.target.value }));
                          localStorage.setItem('aetherterm_ollama_url', e.target.value);
                        }}
                        placeholder="http://localhost:11434"
                        className="w-full bg-black border border-gray-700 rounded p-2 text-white focus:border-cyan-400 outline-none text-sm"
                      />
                      <p className="text-[10px] text-gray-600 mt-1">Requires Ollama running locally with OLLAMA_ORIGINS="*"</p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-6 flex justify-end">
                <button 
                  onClick={() => setShowSettings(false)}
                  className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded transition-colors"
                >
                  Save & Close
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function VideoPlayer({ url, pip }: { url: string, pip?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [progress, setProgress] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(true);

  useEffect(() => {
    if (pip && videoRef.current) {
      const video = videoRef.current;
      video.addEventListener('loadedmetadata', () => {
        if (document.pictureInPictureEnabled && !video.disablePictureInPicture) {
          video.requestPictureInPicture().catch(console.error);
        }
      });
    }
  }, [pip, url]);

  const togglePip = async () => {
    if (!videoRef.current) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await videoRef.current.requestPictureInPicture();
      }
    } catch (error) {
      console.error(error);
    }
  };

  const togglePlay = () => {
    if (videoRef.current) {
      if (isPlaying) videoRef.current.pause();
      else videoRef.current.play();
      setIsPlaying(!isPlaying);
    }
  };

  const handleTimeUpdate = () => {
    if (videoRef.current) {
      setProgress((videoRef.current.currentTime / videoRef.current.duration) * 100);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (videoRef.current) {
      const time = (parseFloat(e.target.value) / 100) * videoRef.current.duration;
      videoRef.current.currentTime = time;
      setProgress(parseFloat(e.target.value));
    }
  };

  const handleVolume = (e: React.ChangeEvent<HTMLInputElement>) => {
    const vol = parseFloat(e.target.value);
    setVolume(vol);
    if (videoRef.current) {
      videoRef.current.volume = vol;
      setIsMuted(vol === 0);
    }
  };

  const toggleMute = () => {
    if (videoRef.current) {
      videoRef.current.muted = !isMuted;
      setIsMuted(!isMuted);
      if (isMuted && volume === 0) setVolume(0.5);
    }
  };

  return (
    <div className="relative group inline-block max-w-md w-full rounded border border-gray-700 bg-black overflow-hidden">
      <video 
        ref={videoRef}
        src={url} 
        autoPlay 
        muted={isMuted}
        playsInline
        onTimeUpdate={handleTimeUpdate}
        onEnded={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        className="w-full h-auto block"
      />
      
      {/* Custom Controls Overlay */}
      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent p-3 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col gap-2">
        <input 
          type="range" 
          min="0" 
          max="100" 
          value={progress || 0} 
          onChange={handleSeek} 
          className="w-full h-1 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-400" 
        />
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={togglePlay} className="text-white hover:text-cyan-400 transition-colors">
              {isPlaying ? <Pause size={18} /> : <Play size={18} />}
            </button>
            <div className="flex items-center gap-2 group/vol">
              <button onClick={toggleMute} className="text-white hover:text-cyan-400 transition-colors">
                {isMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>
              <input 
                type="range" 
                min="0" 
                max="1" 
                step="0.05" 
                value={isMuted ? 0 : volume} 
                onChange={handleVolume} 
                className="w-0 opacity-0 group-hover/vol:w-16 group-hover/vol:opacity-100 transition-all duration-300 h-1 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-400" 
              />
            </div>
          </div>
          <button onClick={togglePip} className="text-white hover:text-cyan-400 transition-colors" title="Picture-in-Picture">
            <Maximize2 size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Neutral "Milla is replying" indicator: three animated dots, no text. */
function TypingDots() {
  return (
    <div className="flex items-center gap-1 px-3 py-2 w-fit rounded-2xl bg-purple-950/40 border border-purple-500/20" aria-label="Milla is replying" data-testid="typing-dots">
      {[0, 1, 2].map((i) => (
        <span key={i} className="w-1.5 h-1.5 rounded-full bg-purple-300 animate-bounce" style={{ animationDelay: `${i * 0.15}s` }} />
      ))}
    </div>
  );
}
