import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Palette, Plus, Tag, Trash2, X } from 'lucide-react';
import { TAG_COLOR_ORDER, TAG_COLOR_PALETTE, getTagColorStyle } from '../data/presets';
import { CanvasNode, CanvasTag, TagColorId, TagFilterMode } from '../types/canvas';

interface TagFilterPopoverProps {
  nodes: CanvasNode[];
  tagCatalog: CanvasTag[];
  activeTagFilters: string[];
  tagFilterMode: TagFilterMode;
  selectedNodeCount: number;
  onToggleTagFilter: (tagName: string) => void;
  onClearTagFilters: () => void;
  onChangeFilterMode: (mode: TagFilterMode) => void;
  onCreateTag: (name: string, color: TagColorId, applyToSelected: boolean) => void;
  onUpdateTagColor: (tagName: string, color: TagColorId) => void;
  onDeleteTag: (tagName: string) => void;
  onAssignTagToSelected: (tagName: string) => void;
}

export const TagFilterPopover: React.FC<TagFilterPopoverProps> = ({
  nodes,
  tagCatalog,
  activeTagFilters,
  tagFilterMode,
  selectedNodeCount,
  onToggleTagFilter,
  onClearTagFilters,
  onChangeFilterMode,
  onCreateTag,
  onUpdateTagColor,
  onDeleteTag,
  onAssignTagToSelected,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [editingColorTag, setEditingColorTag] = useState<string | null>(null);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState<TagColorId>('blue');
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setEditingColorTag(null);
      }
    };
    window.addEventListener('pointerdown', handleOutside);
    return () => window.removeEventListener('pointerdown', handleOutside);
  }, [isOpen]);

  const tagCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of nodes) {
      for (const t of n.data.tags ?? []) {
        map.set(t, (map.get(t) ?? 0) + 1);
      }
    }
    return map;
  }, [nodes]);

  const activeSet = useMemo(() => new Set(activeTagFilters), [activeTagFilters]);
  const isFiltering = activeTagFilters.length > 0;

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newTagName.trim();
    if (!cleaned) return;
    onCreateTag(cleaned, newTagColor, selectedNodeCount > 0);
    setNewTagName('');
    const nextIdx = (TAG_COLOR_ORDER.indexOf(newTagColor) + 1) % TAG_COLOR_ORDER.length;
    setNewTagColor(TAG_COLOR_ORDER[nextIdx]);
  };

  return (
    <div ref={rootRef} className="relative flex items-center">
      <button
        type="button"
        data-tooltip={isFiltering ? `当前按 ${activeTagFilters.length} 个标签筛选画布` : '按标签筛选与管理颜色'}
        data-tooltip-side="bottom"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((v) => !v)}
        className={`h-8 flex items-center gap-1.5 px-2.5 rounded-[8px] text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          isFiltering
            ? 'bg-[#5E8BFF]/18 text-[#93B4FF] border border-[#5E8BFF]/35 hover:bg-[#5E8BFF]/26'
            : isOpen
            ? 'bg-white/[0.1] text-white border border-transparent'
            : 'text-zinc-200 hover:bg-white/[0.07] hover:text-white border border-transparent'
        }`}
      >
        <Tag className="w-3.5 h-3.5 shrink-0" />
        <span>{isFiltering ? `已筛 ${activeTagFilters.length}` : '标签'}</span>
      </button>

      {isFiltering && (
        <button
          type="button"
          data-tooltip="清除标签筛选"
          data-tooltip-side="bottom"
          aria-label="清除标签筛选"
          onClick={(e) => {
            e.stopPropagation();
            onClearTagFilters();
          }}
          className="ml-0.5 w-6 h-6 rounded-[6px] hover:bg-white/[0.08] text-[#93B4FF] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-3 h-3" />
        </button>
      )}

      {isOpen && (
        <div
          data-no-drag="true"
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute top-12 right-0 z-40 w-[312px] p-3 rounded-[14px] obsidian-popover text-zinc-200 select-none"
        >
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.08]">
            <span className="text-[14px] font-medium text-zinc-100 whitespace-nowrap">
              标签组织与筛选
            </span>
            <div className="flex items-center gap-1.5">
              <div className="flex items-center p-0.5 rounded-[7px] bg-black/45 border border-white/[0.08]">
                <button
                  type="button"
                  data-tooltip="匹配任一选中标签"
                  onClick={() => onChangeFilterMode('any')}
                  className={`px-2 py-0.5 rounded-[5px] text-[13px] transition-colors cursor-pointer whitespace-nowrap ${
                    tagFilterMode === 'any'
                      ? 'bg-white/[0.12] text-white font-medium'
                      : 'text-[#9E9EA9] hover:text-zinc-100'
                  }`}
                >
                  任一
                </button>
                <button
                  type="button"
                  data-tooltip="同时满足所有选中标签"
                  onClick={() => onChangeFilterMode('all')}
                  className={`px-2 py-0.5 rounded-[5px] text-[13px] transition-colors cursor-pointer whitespace-nowrap ${
                    tagFilterMode === 'all'
                      ? 'bg-white/[0.12] text-white font-medium'
                      : 'text-[#9E9EA9] hover:text-zinc-100'
                  }`}
                >
                  全部
                </button>
              </div>
              {isFiltering && (
                <button
                  type="button"
                  onClick={onClearTagFilters}
                  className="px-1.5 py-0.5 text-[13px] text-[#84A8FF] hover:text-[#A6C1FF] cursor-pointer whitespace-nowrap"
                >
                  重置
                </button>
              )}
            </div>
          </div>

          <div className="py-2 max-h-[232px] overflow-y-auto space-y-0.5">
            {tagCatalog.length === 0 ? (
              <div className="py-4 text-center text-[13px] text-[#9E9EA9]">
                暂无标签，在下方创建并分配颜色
              </div>
            ) : (
              tagCatalog.map((tag) => {
                const isActive = activeSet.has(tag.name);
                const style = getTagColorStyle(tag.color);
                const count = tagCounts.get(tag.name) ?? 0;
                const isPickingColor = editingColorTag === tag.name;

                return (
                  <div key={tag.id} className="space-y-1">
                    <div
                      className={`group/row flex items-center gap-1.5 px-2 py-1.5 rounded-[8px] transition-colors ${
                        isActive ? 'bg-[#5E8BFF]/12' : 'hover:bg-white/[0.05]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onToggleTagFilter(tag.name)}
                        className="flex-1 flex items-center gap-2 min-w-0 text-left cursor-pointer"
                      >
                        <span
                          className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors ${
                            isActive
                              ? 'bg-[#5E8BFF] border-[#7AA2FF] text-white'
                              : 'border-white/20 bg-black/30'
                          }`}
                        >
                          {isActive && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                        </span>
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: style.hex }}
                        />
                        <span className="text-[13px] text-zinc-100 truncate">{tag.name}</span>
                        <span className="ml-auto text-[13px] text-[#9E9EA9] font-mono-tabular pr-1">
                          {count}
                        </span>
                      </button>

                      {selectedNodeCount > 0 && (
                        <button
                          type="button"
                          data-tooltip={`为已选 ${selectedNodeCount} 个节点添加「${tag.name}」`}
                          aria-label={`为已选节点添加标签 ${tag.name}`}
                          onClick={() => onAssignTagToSelected(tag.name)}
                          className="w-6 h-6 rounded-[6px] hover:bg-[#5E8BFF]/20 text-zinc-400 hover:text-[#93B4FF] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      )}

                      <button
                        type="button"
                        data-tooltip="调整标签颜色"
                        aria-label="调整标签颜色"
                        onClick={() =>
                          setEditingColorTag((prev) => (prev === tag.name ? null : tag.name))
                        }
                        className={`w-6 h-6 rounded-[6px] flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                          isPickingColor
                            ? 'bg-white/14 text-white'
                            : 'text-[#9E9EA9] hover:bg-white/[0.08] hover:text-zinc-100'
                        }`}
                      >
                        <Palette className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        data-tooltip={`删除标签「${tag.name}」`}
                        aria-label={`删除标签 ${tag.name}`}
                        onClick={() => onDeleteTag(tag.name)}
                        className="w-6 h-6 rounded-[6px] text-[#9E9EA9] hover:bg-rose-500/20 hover:text-rose-400 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>

                    {isPickingColor && (
                      <div className="flex items-center justify-between gap-1 px-2.5 py-1.5 rounded-[8px] bg-black/40 border border-white/[0.08]">
                        <span className="text-[13px] text-[#9E9EA9] whitespace-nowrap">配色</span>
                        <div className="flex items-center gap-1.5">
                          {TAG_COLOR_ORDER.map((cId) => {
                            const palette = TAG_COLOR_PALETTE[cId];
                            const selected = tag.color === cId;
                            return (
                              <button
                                key={cId}
                                type="button"
                                data-tooltip={palette.name}
                                aria-label={palette.name}
                                onClick={() => {
                                  onUpdateTagColor(tag.name, cId);
                                  setEditingColorTag(null);
                                }}
                                style={{ backgroundColor: palette.hex }}
                                className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${
                                  selected
                                    ? 'ring-2 ring-white ring-offset-1 ring-offset-[#16161C] scale-110'
                                    : 'opacity-80 hover:opacity-100 hover:scale-110'
                                }`}
                              />
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <form
            onSubmit={handleCreateSubmit}
            className="pt-2.5 border-t border-white/[0.07] space-y-2"
          >
            <div className="flex items-center gap-1.5">
              <input
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                placeholder="新建标签名称..."
                className="flex-1 min-w-0 h-8 px-2.5 text-[13px] bg-black/45 border border-white/12 rounded-[8px] text-zinc-100 placeholder:text-[#9E9EA9] outline-none focus:border-[#5E8BFF]"
              />
              <button
                type="submit"
                disabled={!newTagName.trim()}
                className="h-8 px-2.5 rounded-[8px] bg-[#5E8BFF] hover:bg-[#7098FF] disabled:opacity-40 text-[13px] font-medium text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {selectedNodeCount > 0 ? '创建并应用' : '新建'}
              </button>
            </div>
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[13px] text-[#9E9EA9]">选择标签颜色</span>
              <div className="flex items-center gap-1.5">
                {TAG_COLOR_ORDER.map((cId) => {
                  const palette = TAG_COLOR_PALETTE[cId];
                  const selected = newTagColor === cId;
                  return (
                    <button
                      key={cId}
                      type="button"
                      data-tooltip={palette.name}
                      aria-label={palette.name}
                      onClick={() => setNewTagColor(cId)}
                      style={{ backgroundColor: palette.hex }}
                      className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${
                        selected
                          ? 'ring-2 ring-white ring-offset-1 ring-offset-[#16161C] scale-110'
                          : 'opacity-75 hover:opacity-100 hover:scale-110'
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
