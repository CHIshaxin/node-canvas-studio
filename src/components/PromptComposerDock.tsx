import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import {
  AlignLeft,
  ArrowUp,
  Check,
  Copy,
  Image as ImageIcon,
  Maximize2,
  Mic,
  Minimize2,
  Play,
  Plus,
  Search,
  Sparkles,
  Upload,
  Video as VideoIcon,
  X,
} from 'lucide-react';
import { MODEL_OPTIONS, canCanvasNodesConnect, getDimensionsForAspectRatio } from '../data/presets';
import {
  AspectRatioOption,
  CanvasEdge,
  CanvasNode,
  NodeType,
  PromptToken,
  ViewportState,
} from '../types/canvas';

interface PromptComposerDockProps {
  selectedNode: CanvasNode;
  allNodes: CanvasNode[];
  edges: CanvasEdge[];
  viewport: ViewportState;
  containerSize: { width: number; height: number };
  onUpdateNode: (
    id: string,
    updater: (node: CanvasNode) => CanvasNode,
    options?: { recordHistory?: boolean; historyLabel?: string }
  ) => void;
  onConnectEdge: (sourceId: string, targetId: string) => void;
  onCutEdge: (edgeId: string) => void;
  onUploadReferenceFiles?: (targetNodeId: string, files: FileList | File[]) => void;
  onGenerate: (nodeId: string, promptText: string, promptTokens?: PromptToken[]) => void;
}

const ASPECT_RATIOS: AspectRatioOption[] = ['1:1', '16:9', '9:16', '4:3', '3:4'];
const RATIO_ICON_RECTS: Record<
  AspectRatioOption,
  { x: number; y: number; width: number; height: number }
> = {
  '1:1': { x: 2.5, y: 2.5, width: 9, height: 9 },
  '16:9': { x: 1, y: 3.75, width: 12, height: 6.5 },
  '9:16': { x: 3.75, y: 1, width: 6.5, height: 12 },
  '4:3': { x: 1.5, y: 3, width: 11, height: 8 },
  '3:4': { x: 3, y: 1.5, width: 8, height: 11 },
};
const RESOLUTIONS: ('1K' | '2K' | '4K')[] = ['1K', '2K', '4K'];
const QUANTITIES = [1, 2, 3, 4];

const SLASH_COMMANDS = [
  { cmd: '/风格迁移', text: '保持主体结构不变，转换为东方水墨与暖金光影氛围' },
  { cmd: '/电影运镜', text: '慢速推进镜头，浅景深光斑，24fps 电影级质感' },
  { cmd: '/品牌文案', text: '提炼三组高级极简的视觉品牌口号与分镜描述' },
  { cmd: '/建筑光影', text: '极简清水混凝土空间，午后斜射暖阳与平静水面倒影' },
];

function createMentionChipElement(params: {
  nodeId: string;
  title: string;
  nodeType: NodeType;
  thumbnailUrl?: string;
}): HTMLSpanElement {
  const chip = document.createElement('span');
  chip.contentEditable = 'false';
  chip.dataset.mentionId = params.nodeId;
  chip.dataset.mentionTitle = params.title;
  chip.dataset.mentionType = params.nodeType;
  if (params.thumbnailUrl) {
    chip.dataset.mentionThumb = params.thumbnailUrl;
  }
  chip.className =
    'inline-flex items-center gap-1.5 px-1.5 py-0.5 mx-0.5 rounded-[6px] bg-[#5E8BFF]/14 border border-[#5E8BFF]/30 text-xs text-zinc-100 align-middle select-none';

  if ((params.nodeType === 'image' || params.nodeType === 'video') && params.thumbnailUrl) {
    const img = document.createElement('img');
    img.src = params.thumbnailUrl;
    img.className = 'w-4 h-4 rounded-[3px] object-cover';
    chip.appendChild(img);
  } else {
    const badge = document.createElement('span');
    badge.className = 'text-[10px] font-mono text-[#93B4FF]';
    badge.textContent =
      params.nodeType === 'text' ? '≡' : params.nodeType === 'image' ? '▣' : '▶';
    chip.appendChild(badge);
  }

  const label = document.createElement('span');
  label.textContent = params.title;
  chip.appendChild(label);

  return chip;
}

function appendTextWithLineBreaks(container: HTMLElement, text: string) {
  const lines = text.split('\n');
  lines.forEach((line, idx) => {
    if (line.length > 0) {
      container.appendChild(document.createTextNode(line));
    }
    if (idx < lines.length - 1) {
      container.appendChild(document.createElement('br'));
    }
  });
}

function serializePromptEditor(el: HTMLElement): { tokens: PromptToken[]; text: string } {
  const tokens: PromptToken[] = [];
  let tokenIdx = 0;

  const pushText = (raw: string) => {
    const cleaned = raw.replace(/\u200B/g, '').replace(/\u00A0/g, ' ');
    if (!cleaned) return;
    const prev = tokens[tokens.length - 1];
    if (prev && prev.kind === 'text') {
      prev.text += cleaned;
    } else {
      tokens.push({ id: `tok_${tokenIdx++}`, kind: 'text', text: cleaned });
    }
  };

  const walk = (node: ChildNode) => {
    if (node.nodeType === Node.TEXT_NODE) {
      pushText(node.textContent ?? '');
      return;
    }
    if (!(node instanceof HTMLElement)) return;

    if (node.dataset.mentionId) {
      const title = node.dataset.mentionTitle ?? node.textContent ?? '';
      const nodeType = (node.dataset.mentionType as NodeType | undefined) ?? 'image';
      tokens.push({
        id: `tok_${tokenIdx++}`,
        kind: 'mention',
        text: `@${title}`,
        nodeId: node.dataset.mentionId,
        nodeType,
        nodeTitle: title,
        thumbnailUrl: node.dataset.mentionThumb || undefined,
      });
      return;
    }

    if (node.tagName === 'BR') {
      pushText('\n');
      return;
    }

    const isBlock = node.tagName === 'DIV' || node.tagName === 'P';
    if (isBlock && tokens.length > 0) {
      const prev = tokens[tokens.length - 1];
      if (!(prev.kind === 'text' && prev.text.endsWith('\n'))) {
        pushText('\n');
      }
    }
    node.childNodes.forEach(walk);
  };

  el.childNodes.forEach(walk);

  const hasMention = tokens.some((t) => t.kind === 'mention');
  const plainText = tokens
    .map((t) => (t.kind === 'mention' ? `${t.text} ` : t.text))
    .join('')
    .trim();

  if (!plainText && !hasMention) {
    return { tokens: [], text: '' };
  }

  return { tokens, text: plainText };
}

export const PromptComposerDock: React.FC<PromptComposerDockProps> = ({
  selectedNode,
  allNodes,
  edges,
  viewport,
  containerSize,
  onUpdateNode,
  onConnectEdge,
  onCutEdge,
  onUploadReferenceFiles,
  onGenerate,
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const isComposingRef = useRef(false);

  const prefersReducedMotion = useReducedMotion();
  const copyTimerRef = useRef<number>(0);

  const [promptHasContent, setPromptHasContent] = useState(false);
  const [isComposing, setIsComposing] = useState(false);
  const dock = useRef<HTMLDivElement>(null);
  const [highlight, setHighlight] = useState(0);
  const [dockHeight, setDockHeight] = useState(196);
  React.useLayoutEffect(() => {
    const el = dock.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setDockHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const [showMentionMenu, setShowMentionMenu] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');
  const [showSlashMenu, setShowSlashMenu] = useState(false);
  const [showLinkPicker, setShowLinkPicker] = useState(false);
  const [showModelMenu, setShowModelMenu] = useState(false);
  const [showRatioMenu, setShowRatioMenu] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isCopied, setIsCopied] = useState(false);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = 0;
      }
    };
  }, []);

  useEffect(() => {
    if (!promptHasContent && isCopied) {
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = 0;
      }
      setIsCopied(false);
    }
  }, [promptHasContent, isCopied]);

  const incomingEdges = useMemo(
    () => edges.filter((e) => e.targetId === selectedNode.id),
    [edges, selectedNode.id]
  );

  const connectedNodes = useMemo(() => {
    const map = new Map(allNodes.map((n) => [n.id, n]));
    return incomingEdges
      .map((edge) => ({ edge, node: map.get(edge.sourceId) }))
      .filter(
        (item): item is { edge: CanvasEdge; node: CanvasNode } =>
          Boolean(item.node) && canCanvasNodesConnect(item.node!, selectedNode)
      );
  }, [incomingEdges, allNodes, selectedNode]);

  const unlinkedNodes = useMemo(() => {
    const connectedIds = new Set(connectedNodes.map((c) => c.node.id));
    return allNodes.filter(
      (n) =>
        canCanvasNodesConnect(n, selectedNode) &&
        n.id !== selectedNode.id &&
        !connectedIds.has(n.id)
    );
  }, [allNodes, connectedNodes, selectedNode]);

  const imageRefCount = connectedNodes.filter((c) => c.node.type === 'image').length;

  const syncPromptContentFlag = () => {
    if (!editorRef.current) return;
    const rawText = editorRef.current.innerText.replace(/\u200B/g, '').replace(/\r?\n/g, '');
    const hasChip = Boolean(editorRef.current.querySelector('[data-mention-id]'));
    setPromptHasContent(rawText.length > 0 || hasChip);
  };

  const persistEditorDraft = () => {
    if (!editorRef.current) return;
    const { tokens, text } = serializePromptEditor(editorRef.current);
    onUpdateNode(
      selectedNode.id,
      (prev) => {
        const sameText = (prev.data.promptText ?? '') === text;
        const prevTokens = prev.data.promptTokens ?? [];
        const sameTokens =
          prevTokens.length === tokens.length &&
          prevTokens.every(
            (pt, i) =>
              pt.kind === tokens[i].kind &&
              pt.text === tokens[i].text &&
              pt.nodeId === tokens[i].nodeId &&
              pt.nodeTitle === tokens[i].nodeTitle
          );
        if (sameText && sameTokens) return prev;
        return {
          ...prev,
          data: {
            ...prev.data,
            promptText: text || undefined,
            promptTokens: tokens.length > 0 ? tokens : undefined,
          },
        };
      },
      { recordHistory: false }
    );
  };

  // Hydrate saved prompt tokens / prompt text when selecting a node
  const allNodesRef = useRef(allNodes);
  allNodesRef.current = allNodes;
  const selectedNodeRef = useRef(selectedNode);
  selectedNodeRef.current = selectedNode;

  useEffect(() => {
    isComposingRef.current = false;
    setIsComposing(false);
    setShowMentionMenu(false);
    setShowSlashMenu(false);
    setShowLinkPicker(false);
    setShowModelMenu(false);
    setShowRatioMenu(false);
    setMentionQuery('');
    setIsExpanded(false);
    setIsCopied(false);
    if (copyTimerRef.current) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = 0;
    }

    const el = editorRef.current;
    if (!el) return;
    el.innerHTML = '';

    const node = selectedNodeRef.current;
    const savedTokens = node.data.promptTokens;
    const savedText = node.data.promptText;

    if (savedTokens && savedTokens.length > 0) {
      const nodeMap = new Map(allNodesRef.current.map((n) => [n.id, n]));
      savedTokens.forEach((tok) => {
        if (tok.kind === 'mention' && tok.nodeId) {
          const liveNode = nodeMap.get(tok.nodeId);
          const title = liveNode?.title ?? tok.nodeTitle ?? tok.text.replace(/^@/, '');
          const nodeType: NodeType = liveNode?.type ?? tok.nodeType ?? 'image';
          const thumbnailUrl = liveNode
            ? liveNode.type === 'image'
              ? liveNode.data.imageUrl
              : liveNode.type === 'video'
              ? liveNode.data.videoPosterUrl
              : undefined
            : tok.thumbnailUrl;
          el.appendChild(
            createMentionChipElement({
              nodeId: tok.nodeId,
              title,
              nodeType,
              thumbnailUrl,
            })
          );
        } else if (tok.text) {
          appendTextWithLineBreaks(el, tok.text);
        }
      });
    } else if (savedText) {
      appendTextWithLineBreaks(el, savedText);
    }

    syncPromptContentFlag();
  }, [selectedNode.id]);

  const dockWidth = Math.min(608, containerSize.width - 32);
  const nodeCenter = (selectedNode.x + selectedNode.width / 2) * viewport.k + viewport.x;
  const margin = dockWidth / 2 + 16;
  const anchorLeft = Math.max(margin, Math.min(containerSize.width - margin, nodeCenter));
  const below = (selectedNode.y + selectedNode.height) * viewport.k + viewport.y + 16;
  const anchorTop = Math.max(12, Math.min(below, containerSize.height - dockHeight - 68));
  const dismissMenus = () => {
    setShowModelMenu(false);
    setShowRatioMenu(false);
    setShowLinkPicker(false);
    setShowMentionMenu(false);
    setShowSlashMenu(false);
  };

  useEffect(() => setHighlight(0), [showMentionMenu, showSlashMenu, mentionQuery]);

  const filteredMentions = useMemo(() => {
    const q = mentionQuery.trim().toLowerCase();
    const list = connectedNodes.map((c) => c.node);
    if (!q) return list;
    return list.filter((n) => n.title.toLowerCase().includes(q));
  }, [connectedNodes, mentionQuery]);

  const insertMentionChip = (refNode: CanvasNode) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();

    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      if (range.startContainer.nodeType === Node.TEXT_NODE) {
        const txt = range.startContainer.textContent ?? '';
        const beforeCursor = txt.slice(0, range.startOffset);
        const atIndex = beforeCursor.lastIndexOf('@');
        if (atIndex !== -1) {
          range.setStart(range.startContainer, atIndex);
          range.deleteContents();
        }
      }
    }

    const chip = createMentionChipElement({
      nodeId: refNode.id,
      title: refNode.title,
      nodeType: refNode.type,
      thumbnailUrl:
        refNode.type === 'image'
          ? refNode.data.imageUrl
          : refNode.type === 'video'
          ? refNode.data.videoPosterUrl
          : undefined,
    });
    const space = document.createTextNode('\u00A0');

    const currentSel = window.getSelection();
    if (currentSel && currentSel.rangeCount > 0 && el.contains(currentSel.anchorNode)) {
      const r = currentSel.getRangeAt(0);
      r.deleteContents();
      r.insertNode(space);
      r.insertNode(chip);
      r.setStartAfter(space);
      r.collapse(true);
      currentSel.removeAllRanges();
      currentSel.addRange(r);
    } else {
      el.appendChild(chip);
      el.appendChild(space);
    }

    setShowMentionMenu(false);
    setMentionQuery('');
    syncPromptContentFlag();
    persistEditorDraft();
  };

  const handleInput = () => {
    syncPromptContentFlag();
    if (isComposingRef.current) return;
    persistEditorDraft();

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    const textBefore =
      range.startContainer.nodeType === Node.TEXT_NODE
        ? (range.startContainer.textContent ?? '').slice(0, range.startOffset)
        : '';

    const atMatch = textBefore.match(/@([^\s@]*)$/);
    if (atMatch) {
      setShowMentionMenu(true);
      setMentionQuery(atMatch[1]);
      setShowSlashMenu(false);
      return;
    } else {
      setShowMentionMenu(false);
    }

    if (textBefore.endsWith('/')) {
      setShowSlashMenu(true);
    } else {
      setShowSlashMenu(false);
    }
  };

  const handleSubmit = () => {
    if (!editorRef.current) return;
    const { tokens, text } = serializePromptEditor(editorRef.current);
    if (selectedNode.status !== 'generating') onGenerate(selectedNode.id, text, tokens);
  };

  const handleCopyPrompt = async () => {
    if (!editorRef.current || !promptHasContent) return;
    const { text } = serializePromptEditor(editorRef.current);
    if (!text) return;

    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      try {
        const helper = document.createElement('textarea');
        helper.value = text;
        helper.setAttribute('readonly', 'true');
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        helper.style.pointerEvents = 'none';
        document.body.appendChild(helper);
        helper.select();
        copied = document.execCommand('copy');
        document.body.removeChild(helper);
      } catch {
        copied = false;
      }
    }

    if (!copied) return;
    if (copyTimerRef.current) {
      window.clearTimeout(copyTimerRef.current);
    }
    setIsCopied(true);
    copyTimerRef.current = window.setTimeout(() => {
      setIsCopied(false);
      copyTimerRef.current = 0;
    }, 1600);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isComposingRef.current || e.nativeEvent.isComposing) return;
    if ((showSlashMenu || showMentionMenu) && !e.shiftKey) {
      const options = dock.current?.querySelectorAll<HTMLButtonElement>('[data-highlight]');
      const count = options?.length ?? 0;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (count) {
          const next = (highlight + (e.key === 'ArrowDown' ? 1 : -1) + count) % count;
          setHighlight(next);
          options?.[next]?.scrollIntoView({ block: 'nearest' });
        }
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        options?.[highlight]?.click();
        return;
      }
    }
    if (showMentionMenu) {
      const num = parseInt(e.key, 10);
      if (!Number.isNaN(num) && num >= 1 && num <= filteredMentions.length) {
        e.preventDefault();
        insertMentionChip(filteredMentions[num - 1]);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey && !isComposingRef.current) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleSimulateVoice = () => {
    if (isListening) {
      setIsListening(false);
      return;
    }
    setIsListening(true);
    window.setTimeout(() => {
      setIsListening(false);
      if (editorRef.current) {
        editorRef.current.focus();
        const sample =
          selectedNode.type === 'text'
            ? '帮我生成一组极简东方美学视觉分镜脚本'
            : selectedNode.type === 'video'
            ? '云雾山峦间缓慢推轨航拍，仙鹤掠过暖金晨曦'
            : '东方水墨云雾仙山亭阁，暖金晨光与青松飞鹤';
        editorRef.current.appendChild(document.createTextNode(sample));
        syncPromptContentFlag();
        persistEditorDraft();
      }
    }, 900);
  };

  const models = MODEL_OPTIONS[selectedNode.type];
  const currentModel = selectedNode.data.model || models[0];
  const currentRatio = selectedNode.data.aspectRatio || '1:1';
  const currentRes = selectedNode.data.resolution || '2K';
  const currentQty = selectedNode.data.quantity || 1;
  const creditCost =
    selectedNode.type === 'text'
      ? 1
      : selectedNode.type === 'image'
      ? 5 * currentQty
      : 10 * currentQty;

  return (
    <div
      data-no-drag="true"
      ref={dock}
      data-wheel-scroll="true"
      onKeyDownCapture={e => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Escape' && (showMentionMenu || showSlashMenu || showLinkPicker || showModelMenu || showRatioMenu)) {
          e.stopPropagation();
          e.preventDefault();
          dismissMenus();
          editorRef.current?.focus();
        }
      }}
      onPointerDown={e => {
        e.stopPropagation();
        if (!(e.target as HTMLElement).closest('.studio-composer .obsidian-popover, [aria-expanded]')) dismissMenus();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      style={{
        left: anchorLeft,
        top: anchorTop,
        width: dockWidth,
        transform: 'translate(-50%, 0)',
      }}
      className="fixed z-40"
    >
      <motion.div
        initial={{ opacity: 0, y: 8, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 6, scale: 0.985 }}
        transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
        className="studio-composer w-full rounded-[18px] obsidian-popover p-3 text-zinc-100"
      >
        {/* @ Reference Search Dropdown */}
        <AnimatePresence>
          {showMentionMenu && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.14 }}
              style={{ maxHeight: Math.max(120, anchorTop - 24) }}
              className="absolute left-3 bottom-full mb-2 w-80 rounded-[14px] obsidian-popover p-2 z-50"
            >
              <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] bg-black/45 border border-white/[0.08] mb-2">
                <Search className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <input
                  value={mentionQuery}
                  onChange={(e) => setMentionQuery(e.target.value)}
                  placeholder="搜索已连接节点..."
                  className="w-full bg-transparent text-[13px] text-zinc-100 outline-none placeholder:text-[#9E9EA9]"
                />
              </div>

              <div className="flex items-center justify-between px-2 mb-1 text-[13px] text-[#9E9EA9]">
                <span>已连接节点</span>
                <span>输入序号快选</span>
              </div>

              {filteredMentions.length > 0 ? (
                <div className="flex flex-col gap-0.5 max-h-48 overflow-y-auto">
                  {filteredMentions.map((refNode, idx) => (
                    <button
                      key={refNode.id}
                      data-highlight={idx === highlight}
                      type="button"
                      onClick={() => insertMentionChip(refNode)}
                      className="w-full flex items-center justify-between px-2 py-1.5 rounded-[8px] hover:bg-white/[0.08] transition-colors cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {refNode.type === 'image' && refNode.data.imageUrl ? (
                          <img
                            src={refNode.data.imageUrl}
                            alt={refNode.title}
                            className="w-7 h-7 rounded-[6px] object-cover shrink-0 border border-white/10"
                          />
                        ) : refNode.type === 'video' && (refNode.data.videoPosterUrl || refNode.data.videoUrl) ? (
                          <div className="relative w-7 h-7 rounded-[6px] overflow-hidden shrink-0 border border-white/10 bg-black">
                            {refNode.data.videoPosterUrl ? (
                              <img
                                src={refNode.data.videoPosterUrl}
                                alt={refNode.title}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <video
                                src={refNode.data.videoUrl}
                                muted
                                playsInline
                                preload="metadata"
                                className="w-full h-full object-cover pointer-events-none"
                              />
                            )}
                            <span className="absolute bottom-0.5 right-0.5 w-3 h-3 rounded-[3px] bg-black/70 text-white flex items-center justify-center">
                              <Play className="w-2 h-2 fill-current translate-x-[0.5px]" />
                            </span>
                          </div>
                        ) : refNode.type === 'text' ? (
                          <div className="w-7 h-7 rounded-[6px] bg-zinc-100 text-zinc-950 font-semibold text-xs flex items-center justify-center shrink-0">
                            T
                          </div>
                        ) : (
                          <div className="w-7 h-7 rounded-[6px] bg-white/[0.06] border border-white/10 text-zinc-300 flex items-center justify-center shrink-0">
                            <VideoIcon className="w-3.5 h-3.5" />
                          </div>
                        )}
                        <span className="text-xs font-medium text-zinc-100 truncate">
                          {refNode.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[#9E9EA9] shrink-0">
                        <span className="text-[13px] font-mono-tabular">#{idx + 1}</span>
                        {refNode.type === 'image' ? (
                          <ImageIcon className="w-3.5 h-3.5" />
                        ) : refNode.type === 'text' ? (
                          <AlignLeft className="w-3.5 h-3.5" />
                        ) : (
                          <VideoIcon className="w-3.5 h-3.5" />
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="px-2 py-3 text-[13px] text-[#9E9EA9] text-center">
                  暂无已连接节点，点击上方 + 关联节点
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Slash Command Menu */}
        <AnimatePresence>
          {showSlashMenu && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.14 }}
              style={{ maxHeight: Math.max(120, anchorTop - 24) }}
              className="absolute left-3 bottom-full mb-2 w-72 rounded-[14px] obsidian-popover p-1.5 z-50"
            >
              <div className="px-2 py-1 text-[13px] text-[#9E9EA9]">快捷提示词指令</div>
              {SLASH_COMMANDS.map((item, idx) => (
                <button
                  key={item.cmd}
                  data-highlight={idx === highlight}
                  type="button"
                  onClick={() => {
                    const el = editorRef.current;
                    if (el) {
                      el.focus();
                      const sel = window.getSelection();
                      let inserted = false;
                      if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
                        const r = sel.getRangeAt(0);
                        if (r.startContainer.nodeType === Node.TEXT_NODE) {
                          const txt = r.startContainer.textContent ?? '';
                          const before = txt.slice(0, r.startOffset);
                          const slashIdx = before.lastIndexOf('/');
                          if (slashIdx !== -1) {
                            r.setStart(r.startContainer, slashIdx);
                            r.deleteContents();
                            const textNode = document.createTextNode(item.text);
                            r.insertNode(textNode);
                            r.setStartAfter(textNode);
                            r.collapse(true);
                            sel.removeAllRanges();
                            sel.addRange(r);
                            inserted = true;
                          }
                        }
                      }
                      if (!inserted) {
                        const last = el.lastChild;
                        if (last && last.nodeType === Node.TEXT_NODE && last.textContent?.endsWith('/')) {
                          last.textContent = last.textContent.slice(0, -1) + item.text;
                        } else {
                          el.appendChild(document.createTextNode(item.text));
                        }
                      }
                      syncPromptContentFlag();
                      persistEditorDraft();
                    }
                    setShowSlashMenu(false);
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-[8px] hover:bg-white/[0.08] transition-colors cursor-pointer"
                >
                  <div className="text-[13px] font-medium text-zinc-100">{item.cmd}</div>
                  <div className="text-[13px] text-[#9E9EA9] truncate">{item.text}</div>
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Top Upstream Reference Strip */}
        <div className="flex items-center gap-2 mb-2.5 relative">
          {connectedNodes.map(({ edge, node: refNode }) => (
            <div key={edge.id} className="relative group/chip shrink-0">
              <button
                type="button"
                data-tooltip={`点击插入 @${refNode.title}`}
                data-tooltip-side="top"
                onClick={() => insertMentionChip(refNode)}
                className="relative w-8 h-8 rounded-[8px] overflow-hidden border border-white/[0.12] flex items-center justify-center bg-[#1D1D23] hover:border-[#5E8BFF] transition-colors cursor-pointer"
              >
                {refNode.type === 'image' && refNode.data.imageUrl ? (
                  <img
                    src={refNode.data.imageUrl}
                    alt={refNode.title}
                    className="w-full h-full object-cover"
                  />
                ) : refNode.type === 'video' && (refNode.data.videoPosterUrl || refNode.data.videoUrl) ? (
                  <>
                    {refNode.data.videoPosterUrl ? (
                      <img
                        src={refNode.data.videoPosterUrl}
                        alt={refNode.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <video
                        src={refNode.data.videoUrl}
                        muted
                        playsInline
                        preload="metadata"
                        className="w-full h-full object-cover pointer-events-none"
                      />
                    )}
                    <span className="absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-[4px] bg-black/70 backdrop-blur-[2px] text-white flex items-center justify-center pointer-events-none">
                      <Play className="w-2 h-2 fill-current translate-x-[0.5px]" />
                    </span>
                  </>
                ) : refNode.type === 'text' ? (
                  <div className="w-full h-full bg-zinc-100 text-zinc-950 flex items-center justify-center">
                    <AlignLeft className="w-3.5 h-3.5 stroke-[2.2]" />
                  </div>
                ) : refNode.type === 'image' ? (
                  <ImageIcon className="w-3.5 h-3.5 text-zinc-400" />
                ) : (
                  <VideoIcon className="w-3.5 h-3.5 text-zinc-400" />
                )}
              </button>
              <button
                type="button"
                data-tooltip="断开此引用"
                data-tooltip-side="top"
                aria-label="断开此引用"
                onClick={() => onCutEdge(edge.id)}
                className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-[5px] bg-[#141418] border border-white/20 text-zinc-300 hover:bg-rose-500 hover:border-rose-400 hover:text-white flex items-center justify-center opacity-0 group-hover/chip:opacity-100 transition-opacity cursor-pointer"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </div>
          ))}

          {/* Quick-Link Upstream Node Button */}
          <div className="relative">
            <input
              ref={uploadInputRef}
              type="file"
              multiple
              accept={selectedNode.type === 'image' ? 'image/*' : 'image/*,video/*'}
              className="hidden"
              onChange={(e) => {
                const picked = e.target.files ? Array.from(e.target.files) : [];
                e.currentTarget.value = '';
                if (picked.length > 0 && onUploadReferenceFiles) {
                  onUploadReferenceFiles(selectedNode.id, picked);
                }
              }}
            />
            <button
              type="button"
              data-tooltip="关联画布节点或上传本地素材"
              data-tooltip-side="top"
              aria-label="关联画布节点或上传本地素材"
              aria-expanded={showLinkPicker}
              onClick={() => { dismissMenus(); setShowLinkPicker(!showLinkPicker); }}
              className="w-8 h-8 rounded-[8px] bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] flex items-center justify-center text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>

            {showLinkPicker && (
              <div className="absolute left-0 bottom-full mb-2 w-56 rounded-[12px] obsidian-popover p-1.5 z-50">
                {onUploadReferenceFiles && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setShowLinkPicker(false);
                        uploadInputRef.current?.click();
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded-[8px] hover:bg-white/[0.08] text-xs font-medium text-[#9DBBFF] cursor-pointer text-left transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {selectedNode.type === 'image' ? '上传本地图片' : '上传本地文件'}
                      </span>
                    </button>
                    <div className="my-1 border-t border-white/[0.08]" />
                  </>
                )}
                <div className="px-2 py-1 text-[13px] text-[#9E9EA9]">关联节点作为输入</div>
                {unlinkedNodes.length > 0 ? (
                  unlinkedNodes.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        onConnectEdge(n.id, selectedNode.id);
                        setShowLinkPicker(false);
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded-[8px] hover:bg-white/[0.08] text-xs text-zinc-200 cursor-pointer text-left"
                    >
                      {n.type === 'image' ? (
                        <ImageIcon className="w-3.5 h-3.5 text-zinc-400" />
                      ) : n.type === 'text' ? (
                        <AlignLeft className="w-3.5 h-3.5 text-zinc-400" />
                      ) : (
                        <VideoIcon className="w-3.5 h-3.5 text-zinc-400" />
                      )}
                      <span className="truncate">{n.title}</span>
                    </button>
                  ))
                ) : (
                  <div className="px-2 py-2 text-[13px] text-[#9E9EA9]">暂无其他可关联节点</div>
                )}
              </div>
            )}
          </div>

          {connectedNodes.length > 0 && (
            <span className="text-[13px] text-[#9E9EA9] ml-1 whitespace-nowrap">
              {imageRefCount > 0 ? `参考图 ${imageRefCount} 张` : `已连接 ${connectedNodes.length} 个节点`}
            </span>
          )}

          {/* Top-Right Prompt Utilities: Conditional Animated Copy & Fixed-Height Expand */}
          <div className="ml-auto flex items-center gap-1 shrink-0">
            <AnimatePresence initial={false}>
              {promptHasContent && (
                <motion.button
                  key="copy-prompt-btn"
                  type="button"
                  data-tooltip={isCopied ? '已复制提示词' : '复制提示词'}
                  data-tooltip-side="top"
                  aria-label={isCopied ? '已复制提示词' : '复制提示词'}
                  initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.86 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.86 }}
                  transition={{ duration: prefersReducedMotion ? 0.08 : 0.14 }}
                  onClick={handleCopyPrompt}
                  className={`w-7 h-7 rounded-[7px] flex items-center justify-center transition-colors cursor-pointer ${
                    isCopied
                      ? 'text-emerald-400 bg-emerald-500/12'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08]'
                  }`}
                >
                  <AnimatePresence mode="wait" initial={false}>
                    {isCopied ? (
                      <motion.span
                        key="copied-check"
                        initial={
                          prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.65, rotate: -10 }
                        }
                        animate={{ opacity: 1, scale: 1, rotate: 0 }}
                        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.7 }}
                        transition={{ duration: prefersReducedMotion ? 0.08 : 0.16, ease: [0.22, 1, 0.36, 1] }}
                        className="flex items-center justify-center"
                      >
                        <Check className="w-3.5 h-3.5 stroke-[2.4]" />
                      </motion.span>
                    ) : (
                      <motion.span
                        key="copy-idle"
                        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.75 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.75 }}
                        transition={{ duration: prefersReducedMotion ? 0.08 : 0.12 }}
                        className="flex items-center justify-center"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </motion.span>
                    )}
                  </AnimatePresence>
                </motion.button>
              )}
            </AnimatePresence>
            <button
              type="button"
              data-tooltip={isExpanded ? '还原输入框高度' : '放大输入框'}
              data-tooltip-side="top"
              aria-label={isExpanded ? '还原输入框高度' : '放大输入框'}
              onClick={() => {
                setIsExpanded((v) => !v);
                editorRef.current?.focus();
              }}
              className="w-7 h-7 rounded-[7px] flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              {isExpanded ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Rich ContentEditable Prompt Input Well (Fixed Compact 76px / Expanded 220px) */}
        <div
          onClick={() => editorRef.current?.focus()}
          className={`relative overflow-y-auto mb-2.5 px-0.5 cursor-text transition-[height] duration-200 ease-out ${
            isExpanded ? 'h-[min(220px,32vh)]' : 'h-[76px]'
          }`}
        >
          {!promptHasContent && !isComposing && (
            <div
              aria-hidden="true"
              className="pointer-events-none select-none absolute inset-0 z-0 py-0.5 text-[14px] leading-[24px] text-[#9E9EA9] break-words"
            >
              <span>描述你想生成的内容，按</span>
              <kbd className="obsidian-kbd mx-1 align-middle">
                <span className="inline-block -translate-y-[1.5px] leading-none">@</span>
              </kbd>
              <span>引用素材，</span>
              <kbd className="obsidian-kbd mx-1 align-middle">
                <span className="inline-block -translate-y-[0.5px] leading-none">/</span>
              </kbd>
              <span>呼出指令</span>
            </div>
          )}
          <div
            ref={editorRef}
            role="textbox"
            aria-label="生成提示词"
            aria-multiline="true"
            contentEditable
            suppressContentEditableWarning
            onInput={handleInput}
            onKeyDown={handleKeyDown}
            onCompositionStart={() => {
              isComposingRef.current = true;
              setIsComposing(true);
            }}
            onCompositionEnd={() => {
              isComposingRef.current = false;
              setIsComposing(false);
              handleInput();
            }}
            className="relative z-10 w-full min-h-full py-0.5 bg-transparent text-[13.5px] leading-[24px] text-zinc-100 caret-blue-400 outline-none break-words cursor-text select-text"
          />
        </div>

        {/* Bottom Architectural Controls Row */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
          <div className="flex items-center gap-1.5 min-w-0">
            {/* Model Picker */}
            <div className="relative">
              <button
                type="button"
                aria-expanded={showModelMenu}
                onClick={() => {
                  dismissMenus();
                  setShowModelMenu(!showModelMenu);
                }}
                className="h-8 flex items-center gap-1.5 px-2.5 rounded-[8px] hover:bg-white/[0.07] text-xs font-medium text-zinc-200 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#84A8FF]" />
                <span>{currentModel}</span>
              </button>

              {showModelMenu && (
                <div className="absolute left-0 bottom-full mb-2 w-48 rounded-[12px] obsidian-popover p-1.5 z-50">
                  {models.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        onUpdateNode(selectedNode.id, (prev) => ({
                          ...prev,
                          data: { ...prev.data, model: m },
                        }));
                        setShowModelMenu(false);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-[8px] text-xs cursor-pointer transition-colors ${
                        currentModel === m
                          ? 'bg-[#5E8BFF]/18 text-[#9DBBFF] font-medium'
                          : 'text-zinc-300 hover:bg-white/[0.08]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Aspect Ratio & Resolution for Image / Video */}
            {selectedNode.type !== 'text' && (
              <>
                <span className="w-px h-3.5 bg-white/[0.09]" aria-hidden="true" />
                <div className="relative">
                  <button
                    type="button"
                    aria-expanded={showRatioMenu}
                    onClick={() => {
                      dismissMenus();
                      setShowRatioMenu(!showRatioMenu);
                    }}
                    className="h-8 flex items-center gap-1.5 px-2.5 rounded-[8px] hover:bg-white/[0.07] text-xs font-medium text-zinc-200 font-mono-tabular transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <svg
                      viewBox="0 0 14 14"
                      fill="none"
                      aria-hidden="true"
                      className="w-3.5 h-3.5 shrink-0 text-zinc-400"
                    >
                      <rect
                        x={RATIO_ICON_RECTS[currentRatio].x}
                        y={RATIO_ICON_RECTS[currentRatio].y}
                        width={RATIO_ICON_RECTS[currentRatio].width}
                        height={RATIO_ICON_RECTS[currentRatio].height}
                        rx={1.5}
                        stroke="currentColor"
                        strokeWidth={1.35}
                        className="transition-[x,y,width,height] duration-150"
                      />
                    </svg>
                    <span>
                      {currentRatio} · {currentRes}
                    </span>
                  </button>

                  {showRatioMenu && (
                    <div className="absolute left-0 bottom-full mb-2 w-56 rounded-[14px] obsidian-popover p-2.5 z-50 space-y-2.5">
                      <div>
                        <div className="text-[13px] text-[#9E9EA9] mb-1.5">画面比例</div>
                        <div className="grid grid-cols-3 gap-1">
                          {ASPECT_RATIOS.map((r) => (
                            <button
                              key={r}
                              type="button"
                              onClick={() =>
                                onUpdateNode(
                                  selectedNode.id,
                                  (prev) => {
                                    const hasExistingMedia =
                                      prev.status === 'ready' ||
                                      Boolean(
                                        prev.data.imageUrl ||
                                          prev.data.imageAssetId ||
                                          prev.data.videoUrl ||
                                          prev.data.videoAssetId ||
                                          prev.data.videoPosterUrl
                                      );
                                    if (hasExistingMedia) {
                                      return {
                                        ...prev,
                                        data: { ...prev.data, aspectRatio: r },
                                      };
                                    }
                                    const dims = getDimensionsForAspectRatio(r);
                                    return {
                                      ...prev,
                                      x: Math.round(prev.x + (prev.width - dims.width) / 2),
                                      y: Math.round(prev.y + (prev.height - dims.height) / 2),
                                      width: dims.width,
                                      height: dims.height,
                                      data: { ...prev.data, aspectRatio: r },
                                    };
                                  },
                                  { historyLabel: `切换画面比例 ${r}` }
                                )
                              }
                              className={`py-1 rounded-[7px] text-xs font-mono-tabular cursor-pointer transition-colors ${
                                currentRatio === r
                                  ? 'bg-[#5E8BFF] text-white font-medium'
                                  : 'bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09]'
                              }`}
                            >
                              {r}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <div className="text-[13px] text-[#9E9EA9] mb-1.5">清晰度</div>
                        <div className="grid grid-cols-3 gap-1">
                          {RESOLUTIONS.map((res) => (
                            <button
                              key={res}
                              type="button"
                              onClick={() =>
                                onUpdateNode(selectedNode.id, (prev) => ({
                                  ...prev,
                                  data: { ...prev.data, resolution: res },
                                }))
                              }
                              className={`py-1 rounded-[7px] text-xs font-mono-tabular cursor-pointer transition-colors ${
                                currentRes === res
                                  ? 'bg-[#5E8BFF] text-white font-medium'
                                  : 'bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09]'
                              }`}
                            >
                              {res}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-tooltip="语音输入示例"
              data-tooltip-side="top"
              aria-label="语音输入示例"
              onClick={handleSimulateVoice}
              className={`w-8 h-8 rounded-[8px] flex items-center justify-center transition-colors cursor-pointer ${
                isListening
                  ? 'bg-[#5E8BFF]/20 text-[#8FB0FF]'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07]'
              }`}
            >
              <Mic className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-3.5 bg-white/[0.09]" aria-hidden="true" />

            {selectedNode.type !== 'text' && (
              <button
                type="button"
                data-tooltip="切换生成数量"
                data-tooltip-side="top"
                onClick={() => {
                  const nextIdx = (QUANTITIES.indexOf(currentQty) + 1) % QUANTITIES.length;
                  onUpdateNode(selectedNode.id, (prev) => ({
                    ...prev,
                    data: { ...prev.data, quantity: QUANTITIES[nextIdx] },
                  }));
                }}
                className="h-8 px-2 rounded-[8px] hover:bg-white/[0.07] text-xs font-medium text-zinc-300 font-mono-tabular flex items-center justify-center cursor-pointer transition-colors"
              >
                {currentQty}×
              </button>
            )}

            <button
              type="button"
              aria-label="生成"
              data-tooltip={selectedNode.status === 'ready' ? '修改提示词并重新生成' : '开始生成'}
              data-tooltip-side="top"
              onClick={handleSubmit}
              disabled={selectedNode.status === 'generating'}
              className="studio-submit group/submit h-8 flex items-center gap-2 pl-3 pr-1 rounded-[9px] border bg-white/[0.07] border-white/[0.1] text-zinc-300 hover:bg-white/[0.12] hover:border-white/[0.16] hover:text-zinc-100 transition-colors cursor-pointer disabled:opacity-45"
            >
              <span className="text-[11.5px] font-semibold font-mono-tabular">{creditCost}</span>
              <span className="w-6 h-6 rounded-[6px] flex items-center justify-center bg-white/[0.1] text-zinc-300 group-hover/submit:bg-white/[0.16] group-hover/submit:text-white transition-colors">
                <ArrowUp className="w-3.5 h-3.5 stroke-[2.2]" />
              </span>
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
