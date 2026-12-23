import React, { useEffect } from 'react';
import { motion } from 'motion/react';
import { X } from 'lucide-react';

interface ShortcutsModalProps {
  onClose: () => void;
}

interface ShortcutItem {
  label: string;
  keys: string[];
}

const SHORTCUT_GROUPS: { title: string; items: ShortcutItem[] }[] = [
  {
    title: '视口与导航',
    items: [
      { label: '选择 / 框选模式', keys: ['V'] },
      { label: '抓手平移模式', keys: ['H'] },
      { label: '临时抓手平移', keys: ['Space', '拖拽'] },
      { label: '以鼠标为中心缩放', keys: ['滚轮'] },
      { label: '水平平移', keys: ['Shift', '滚轮'] },
      { label: '恢复 100% 缩放', keys: ['1'] },
      { label: '聚焦所选节点', keys: ['2'] },
      { label: '适应全部节点视野', keys: ['0'] },
    ],
  },
  {
    title: '快速创作节点',
    items: [
      { label: '新建图片节点', keys: ['I'] },
      { label: '新建视频节点', keys: ['M'] },
      { label: '新建文本节点', keys: ['T'] },
      { label: '新建便签注释', keys: ['N'] },
      { label: '新建分组容器', keys: ['F'] },
      { label: '双击空白处打开菜单', keys: ['双击'] },
    ],
  },
  {
    title: '选择、对齐与编组',
    items: [
      { label: '全选可见节点', keys: ['⌘/Ctrl', 'A'] },
      { label: '将所选节点编组', keys: ['⌘/Ctrl', 'G'] },
      { label: '解散选中分组', keys: ['⌘/Ctrl', '⇧', 'G'] },
      { label: '拖拽时临时关闭吸附', keys: ['按住 Alt'] },
      { label: '加选 / 减选节点', keys: ['⇧', '点击'] },
    ],
  },
  {
    title: '编辑与历史',
    items: [
      { label: '撤销上一步操作', keys: ['⌘/Ctrl', 'Z'] },
      { label: '重做操作', keys: ['⌘/Ctrl', '⇧', 'Z'] },
      { label: '删除选中节点或连线', keys: ['Delete'] },
      { label: '双击节点标题重命名', keys: ['双击标题'] },
      { label: '取消选中 / 关闭弹窗', keys: ['Esc'] },
    ],
  },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ onClose }) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <motion.div
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.14 }}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-6 select-none"
    >
      <motion.div
        initial={{ opacity: 0, y: 8, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 6, scale: 0.98 }}
        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="快捷键速查表"
        className="w-full max-w-[660px] rounded-[16px] obsidian-popover overflow-hidden text-zinc-100"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-zinc-50">
              画布快捷键与交互指南
            </h2>
            <span className="text-zinc-600" aria-hidden="true">
              ·
            </span>
            <span className="text-[13px] text-[#9E9EA9]">支持直接拖入本地图片或视频到画布</span>
          </div>
          <button
            type="button"
            aria-label="关闭快捷键表"
            onClick={onClose}
            className="w-7 h-7 rounded-[7px] hover:bg-white/[0.08] text-zinc-400 hover:text-zinc-100 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="space-y-2.5">
              <div className="text-[13px] font-medium text-[#9E9EA9] pb-1.5 border-b border-white/[0.08]">
                {group.title}
              </div>
              <div className="space-y-2.5">
                {group.items.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between gap-3 text-[14px]"
                  >
                    <span className="text-zinc-200">{item.label}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.keys.map((key, idx) => (
                        <React.Fragment key={key}>
                          {idx > 0 && <span className="text-[13px] text-[#9E9EA9]">+</span>}
                          <kbd className="obsidian-kbd">{key}</kbd>
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </motion.div>
    </motion.div>
  );
};
