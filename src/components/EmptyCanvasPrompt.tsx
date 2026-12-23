import React from 'react';
import { motion } from 'motion/react';
import { ArrowUpRight, Film, Frame, Hand, MousePointer2, Image, Redo2, StickyNote, Type, Undo2, Upload } from 'lucide-react';
import { NodeType } from '../types/canvas';
import garden from '../assets/images/landscape_misty_pavilion_1794661910600.jpg';
import silk from '../assets/images/silk_sculpture_chiaroscuro_1796392778142.jpg';
import pool from '../assets/images/twilight_water_courtyard_1796392777804.jpg';

const tools = [
  { type: 'text', label: '文本', shortcut: 'T', Icon: Type, cover: silk },
  { type: 'image', label: '图片', shortcut: 'I', Icon: Image, cover: garden },
  { type: 'video', label: '视频', shortcut: 'M', Icon: Film, cover: pool },
  { type: 'annotation', label: '便签', shortcut: 'N', Icon: StickyNote },
  { type: 'container', label: '容器', shortcut: 'F', Icon: Frame },
] as const;

interface EmptyCanvasPromptProps {
  onAdd: (type: NodeType) => void;
  onUpload: () => void;
}

export function EmptyCanvasPrompt({ onAdd, onUpload }: EmptyCanvasPromptProps) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, pointerEvents: 'none' }}
      transition={{ duration: 0.16 }}
      className="studio-start fixed inset-0 z-[12] pointer-events-none select-none flex flex-col items-center justify-center"
    >
      <h1 className="text-[clamp(24px,3vw,34px)] font-semibold tracking-tight">从一个想法开始</h1>
      <p className="mt-3 text-sm text-zinc-400">选择节点开始创作，或双击画布添加节点</p>
      <div data-no-drag="true" className="studio-cards" onPointerDown={e => e.stopPropagation()}>
        {tools.map(tool => 'cover' in tool && (
          <button key={tool.type} onClick={() => onAdd(tool.type)} aria-label={'添加' + tool.label + '节点'}>
            <img src={tool.cover} alt="" draggable={false} />
            <span className="absolute inset-x-0 bottom-0 flex items-center gap-2 p-4">
              <tool.Icon size={18} />{tool.label}
              <ArrowUpRight className="ml-auto opacity-70" size={16} />
            </span>
          </button>
        ))}
      </div>
      <button data-no-drag="true" onClick={onUpload} onPointerDown={e => e.stopPropagation()}
        className="pointer-events-auto flex items-center gap-2 cursor-pointer text-sm text-zinc-200 hover:text-white">
        <Upload size={16} />上传素材<span className="text-zinc-500">或拖入图片、视频</span>
      </button>
    </motion.div>
  );
}

interface CreationDockProps extends EmptyCanvasPromptProps {
  mode: 'select' | 'pan';
  onMode: (mode: 'select' | 'pan') => void;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
}

export function CreationDock({ mode, onMode, onAdd, onUpload, canUndo, canRedo, undo, redo }: CreationDockProps) {
  return (
    <nav aria-label="创作工具" data-no-drag="true" onPointerDown={e => e.stopPropagation()}
      className="studio-dock fixed z-30 obsidian-chrome flex flex-col rounded-2xl p-1.5 gap-1">
      <button aria-label="选择与框选" data-tooltip="选择与框选 · V" data-tooltip-side="right"
        aria-pressed={mode === 'select'} onClick={() => onMode('select')}><MousePointer2 /></button>
      <button aria-label="抓手平移" data-tooltip="抓手平移 · H" data-tooltip-side="right"
        aria-pressed={mode === 'pan'} onClick={() => onMode('pan')}><Hand /></button>
      <hr />
      <button aria-label="上传素材" data-tooltip="上传素材" data-tooltip-side="right" onClick={onUpload}><Upload /></button>
      {tools.map(({ type, label, shortcut, Icon }) => (
        <button key={type} aria-label={'添加' + label} data-tooltip={label + '  ·  ' + shortcut}
          data-tooltip-side="right" onClick={() => onAdd(type)}><Icon /></button>
      ))}
      <hr />
      <button disabled={!canUndo} aria-label="撤销" data-tooltip="撤销 · Ctrl Z" data-tooltip-side="right" onClick={undo}><Undo2 /></button>
      <button disabled={!canRedo} aria-label="重做" data-tooltip="重做 · Ctrl Shift Z" data-tooltip-side="right" onClick={redo}><Redo2 /></button>
    </nav>
  );
}
