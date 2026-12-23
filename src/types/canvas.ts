export interface ViewportState {
  x: number;
  y: number;
  k: number;
}

export type NodeType = 'image' | 'video' | 'text' | 'annotation' | 'container';

export type NodeStatus = 'idle' | 'generating' | 'ready';

export type AspectRatioOption = '1:1' | '16:9' | '9:16' | '4:3' | '3:4';

export type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

export type TagColorId = 'blue' | 'emerald' | 'amber' | 'rose' | 'violet' | 'cyan';

export type TagFilterMode = 'any' | 'all';

export interface CanvasTag {
  id: string;
  name: string;
  color: TagColorId;
}

export type ImageFilterOption = 'none' | 'mono' | 'warm' | 'cinema' | 'vivid';

export interface ImageEditState {
  filter: ImageFilterOption;
  rotation: number;
  flipH: boolean;
  flipV?: boolean;
}

export interface PromptToken {
  id: string;
  kind: 'text' | 'mention';
  text: string;
  nodeId?: string;
  nodeType?: NodeType;
  nodeTitle?: string;
  thumbnailUrl?: string;
}

export type MediaSource = 'uploaded' | 'generated';

export interface ImageGroupItem {
  id: string;
  imageUrl?: string;
  imageAssetId?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  imageEdits?: ImageEditState;
  originalImageUrl?: string;
  originalImageAssetId?: string;
  originalNaturalWidth?: number;
  originalNaturalHeight?: number;
  label?: string;
}

export interface VideoGroupItem {
  id: string;
  videoUrl?: string;
  videoAssetId?: string;
  videoPosterUrl?: string;
  isSimulatedVideo?: boolean;
  videoTitle?: string;
  videoPromptSummary?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  label?: string;
}

export interface CanvasNodeData {
  // Media provenance ('uploaded' hides prompt dock & shows Replace; 'generated' shows prompt dock & hides Replace)
  mediaSource?: MediaSource;

  // Text & annotation node fields
  textContent?: string;
  richHtml?: string;
  noteColor?: string;
  annotationFontSize?: 'sm' | 'md' | 'lg';
  tags?: string[];

  // Image node fields
  imageUrl?: string;
  imageAssetId?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  imageEdits?: ImageEditState;
  originalImageUrl?: string;
  originalImageAssetId?: string;
  originalNaturalWidth?: number;
  originalNaturalHeight?: number;
  imageGroup?: ImageGroupItem[];
  activeImageIndex?: number;

  // Video node fields
  videoUrl?: string;
  videoAssetId?: string;
  videoPosterUrl?: string;
  isSimulatedVideo?: boolean;
  videoTitle?: string;
  videoPromptSummary?: string;
  videoGroup?: VideoGroupItem[];
  activeVideoIndex?: number;

  // Prompt composer fields (persisted for iterative regeneration)
  model?: string;
  aspectRatio?: AspectRatioOption;
  resolution?: '1K' | '2K' | '4K';
  quantity?: number;
  promptText?: string;
  promptTokens?: PromptToken[];
  generationCount?: number;

  // Container / Group node fields
  collapsed?: boolean;
  expandedSize?: { width: number; height: number };
}

export interface CanvasNode {
  id: string;
  type: NodeType;
  title: string;
  parentId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  status: NodeStatus;
  data: CanvasNodeData;
}

export interface CanvasEdge {
  id: string;
  sourceId: string;
  targetId: string;
}

export interface DragConnectionState {
  sourceId: string;
  direction?: 'outgoing' | 'incoming';
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  snapTargetId: string | null;
}

export type ContextMenuState =
  | {
      kind: 'add-node';
      screenX: number;
      screenY: number;
      worldX: number;
      worldY: number;
    }
  | {
      kind: 'drag-out';
      sourceId: string;
      screenX: number;
      screenY: number;
      worldX: number;
      worldY: number;
    }
  | {
      kind: 'drag-in';
      targetId: string;
      screenX: number;
      screenY: number;
      worldX: number;
      worldY: number;
      placedAtDrop?: boolean;
    }
  | null;

export interface PersistedCanvasSnapshot {
  version: 1;
  viewport: ViewportState;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  tagCatalog?: CanvasTag[];
  snapToGrid?: boolean;
}
