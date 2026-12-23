import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Bold,
  Check,
  Copy,
  Italic,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
} from 'lucide-react';
import { CanvasNode } from '../types/canvas';

interface RichTextModalProps {
  node: CanvasNode;
  onSave: (id: string, textContent: string, richHtml: string) => void;
  onClose: () => void;
}

export const RichTextModal: React.FC<RichTextModalProps> = ({ node, onSave, onClose }) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const [copied, setCopied] = useState(false);

  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (editorRef.current) {
      if (node.data.richHtml) {
        editorRef.current.innerHTML = node.data.richHtml;
      } else if (node.data.textContent) {
        editorRef.current.innerText = node.data.textContent;
      } else {
        editorRef.current.innerHTML = '';
      }
      editorRef.current.focus();
    }
  }, [node.id]);

  const persistAndClose = useCallback(() => {
    if (editorRef.current) {
      const plain = editorRef.current.innerText.trim();
      const html = editorRef.current.innerHTML;
      onSaveRef.current(node.id, plain, html);
    }
    onCloseRef.current();
  }, [node.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        persistAndClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [persistAndClose]);

  const runFormat = (command: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    if (editorRef.current) {
      onSave(node.id, editorRef.current.innerText.trim(), editorRef.current.innerHTML);
    }
  };

  const handleCopy = () => {
    const plain = editorRef.current?.innerText ?? '';
    navigator.clipboard?.writeText(plain);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <motion.div
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      className="fixed inset-0 z-50 bg-[#08080A] flex flex-col"
    >
      {/* Top-left Architectural Back Button */}
      <button
        type="button"
        data-tooltip="返回画布"
        data-tooltip-side="bottom"
        onClick={persistAndClose}
        className="fixed top-5 left-5 z-50 h-9 px-3 rounded-[10px] obsidian-chrome text-zinc-200 hover:text-white flex items-center gap-2 text-xs font-medium transition-colors cursor-pointer"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>返回画布</span>
      </button>

      {/* Distraction-free Rich Text Surface */}
      <div className="flex-1 overflow-y-auto px-6 py-24">
        <div className="max-w-3xl mx-auto">
          <div className="text-xs text-zinc-500 mb-4 font-medium tracking-tight pb-3 border-b border-white/[0.06]">
            {node.title}
          </div>
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            data-placeholder="开启你的创作..."
            onInput={() => {
              if (editorRef.current) {
                onSave(node.id, editorRef.current.innerText.trim(), editorRef.current.innerHTML);
              }
            }}
            className="rich-editor-content min-h-[60vh] text-[15.5px] text-zinc-100 leading-relaxed outline-none"
          />
        </div>
      </div>

      {/* Bottom Floating Architectural Formatting Bar */}
      <div className="fixed bottom-7 left-1/2 -translate-x-1/2 z-50 h-11 flex items-center gap-0.5 p-1 rounded-[12px] obsidian-chrome text-zinc-300">
        <button
          type="button"
          data-tooltip="复制全文"
          data-tooltip-side="top"
          aria-label="复制全文"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleCopy}
          className="w-9 h-9 rounded-[8px] hover:bg-white/[0.08] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
        >
          {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
        </button>

        <span className="w-px h-4 bg-white/[0.08] mx-1" aria-hidden="true" />

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => runFormat('formatBlock', 'H1')}
          className="w-9 h-9 rounded-[8px] hover:bg-white/[0.08] hover:text-white text-xs font-semibold flex items-center justify-center cursor-pointer"
        >
          H1
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => runFormat('formatBlock', 'H2')}
          className="w-9 h-9 rounded-[8px] hover:bg-white/[0.08] hover:text-white text-xs font-semibold flex items-center justify-center cursor-pointer"
        >
          H2
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => runFormat('formatBlock', 'H3')}
          className="w-9 h-9 rounded-[8px] hover:bg-white/[0.08] hover:text-white text-xs font-semibold flex items-center justify-center cursor-pointer"
        >
          H3
        </button>
        <button
          type="button"
          data-tooltip="正文段落"
          data-tooltip-side="top"
          aria-label="正文段落"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => runFormat('formatBlock', 'P')}
          className="w-9 h-9 rounded-[8px] bg-white/[0.09] text-white hover:bg-white/[0.15] flex items-center justify-center cursor-pointer"
        >
          <Pilcrow className="w-3.5 h-3.5" />
        </button>

        <span className="w-px h-4 bg-white/[0.08] mx-1" aria-hidden="true" />

        <button
          type="button"
          data-tooltip="加粗"
          data-tooltip-side="top"
          aria-label="加粗"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => runFormat('bold')}
          className="w-9 h-9 rounded-[8px] hover:bg-white/[0.08] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
        >
          <Bold className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          data-tooltip="斜体"
          data-tooltip-side="top"
          aria-label="斜体"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => runFormat('italic')}
          className="w-9 h-9 rounded-[8px] hover:bg-white/[0.08] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
        >
          <Italic className="w-3.5 h-3.5" />
        </button>

        <span className="w-px h-4 bg-white/[0.08] mx-1" aria-hidden="true" />

        <button
          type="button"
          data-tooltip="无序列表"
          data-tooltip-side="top"
          aria-label="无序列表"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => runFormat('insertUnorderedList')}
          className="w-9 h-9 rounded-[8px] hover:bg-white/[0.08] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
        >
          <List className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          data-tooltip="有序列表"
          data-tooltip-side="top"
          aria-label="有序列表"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => runFormat('insertOrderedList')}
          className="w-9 h-9 rounded-[8px] hover:bg-white/[0.08] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
        >
          <ListOrdered className="w-3.5 h-3.5" />
        </button>

        <span className="w-px h-4 bg-white/[0.08] mx-1" aria-hidden="true" />

        <button
          type="button"
          data-tooltip="分割线"
          data-tooltip-side="top"
          aria-label="分割线"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => runFormat('insertHorizontalRule')}
          className="w-9 h-9 rounded-[8px] hover:bg-white/[0.08] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
      </div>
    </motion.div>
  );
};
