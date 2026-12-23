import { useCallback, useMemo, useRef, useState } from 'react';
import { CanvasEdge, CanvasNode, CanvasTag } from '../types/canvas';

export interface CanvasGraphState {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  tagCatalog: CanvasTag[];
}

export interface CanvasCommand {
  id: string;
  label: string;
  before: CanvasGraphState;
  after: CanvasGraphState;
  timestamp: number;
}

const MAX_HISTORY_SIZE = 80;

export function areGraphStatesEqual(a: CanvasGraphState, b: CanvasGraphState): boolean {
  if (a.nodes === b.nodes && a.edges === b.edges && a.tagCatalog === b.tagCatalog) return true;
  if (
    a.nodes.length !== b.nodes.length ||
    a.edges.length !== b.edges.length ||
    a.tagCatalog.length !== b.tagCatalog.length
  ) {
    return false;
  }

  for (let i = 0; i < a.tagCatalog.length; i++) {
    const ta = a.tagCatalog[i];
    const tb = b.tagCatalog[i];
    if (ta === tb) continue;
    if (ta.id !== tb.id || ta.name !== tb.name || ta.color !== tb.color) {
      return false;
    }
  }

  for (let i = 0; i < a.edges.length; i++) {
    const ea = a.edges[i];
    const eb = b.edges[i];
    if (ea === eb) continue;
    if (ea.id !== eb.id || ea.sourceId !== eb.sourceId || ea.targetId !== eb.targetId) {
      return false;
    }
  }

  for (let i = 0; i < a.nodes.length; i++) {
    const na = a.nodes[i];
    const nb = b.nodes[i];
    if (na === nb) continue;
    if (
      na.id !== nb.id ||
      na.type !== nb.type ||
      na.title !== nb.title ||
      na.parentId !== nb.parentId ||
      na.x !== nb.x ||
      na.y !== nb.y ||
      na.width !== nb.width ||
      na.height !== nb.height ||
      na.status !== nb.status
    ) {
      return false;
    }
    if (na.data !== nb.data && JSON.stringify(na.data) !== JSON.stringify(nb.data)) {
      return false;
    }
  }

  return true;
}

export function useCommandHistory() {
  const pastRef = useRef<CanvasCommand[]>([]);
  const futureRef = useRef<CanvasCommand[]>([]);

  const [meta, setMeta] = useState<{
    canUndo: boolean;
    canRedo: boolean;
    undoLabel: string | null;
    redoLabel: string | null;
  }>({
    canUndo: false,
    canRedo: false,
    undoLabel: null,
    redoLabel: null,
  });

  const syncMeta = useCallback(() => {
    const past = pastRef.current;
    const future = futureRef.current;
    setMeta({
      canUndo: past.length > 0,
      canRedo: future.length > 0,
      undoLabel: past.length > 0 ? past[past.length - 1].label : null,
      redoLabel: future.length > 0 ? future[future.length - 1].label : null,
    });
  }, []);

  const pushCommand = useCallback(
    (label: string, before: CanvasGraphState, after: CanvasGraphState) => {
      if (areGraphStatesEqual(before, after)) return false;

      const cmd: CanvasCommand = {
        id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label,
        before,
        after,
        timestamp: Date.now(),
      };

      const nextPast = [...pastRef.current, cmd];
      if (nextPast.length > MAX_HISTORY_SIZE) {
        nextPast.shift();
      }
      pastRef.current = nextPast;
      futureRef.current = [];
      syncMeta();
      return true;
    },
    [syncMeta]
  );

  const popUndo = useCallback((): CanvasCommand | null => {
    const past = pastRef.current;
    if (past.length === 0) return null;
    const cmd = past[past.length - 1];
    pastRef.current = past.slice(0, -1);
    futureRef.current = [...futureRef.current, cmd];
    syncMeta();
    return cmd;
  }, [syncMeta]);

  const popRedo = useCallback((): CanvasCommand | null => {
    const future = futureRef.current;
    if (future.length === 0) return null;
    const cmd = future[future.length - 1];
    futureRef.current = future.slice(0, -1);
    pastRef.current = [...pastRef.current, cmd];
    syncMeta();
    return cmd;
  }, [syncMeta]);

  const clearHistory = useCallback(() => {
    pastRef.current = [];
    futureRef.current = [];
    syncMeta();
  }, [syncMeta]);

  return useMemo(
    () => ({
      ...meta,
      pushCommand,
      popUndo,
      popRedo,
      clearHistory,
    }),
    [meta, pushCommand, popUndo, popRedo, clearHistory]
  );
}
