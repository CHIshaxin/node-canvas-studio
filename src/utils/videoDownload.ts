import { CanvasNode } from '../types/canvas';
import { loadMediaObjectUrl } from './mediaStore';

export interface VideoDownloadResult {
  format: 'video' | 'image';
  filename: string;
}

function sanitizeFilename(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .slice(0, 64);
  return cleaned || 'ai-video';
}

function stripVideoExtension(name: string): string {
  return name.replace(/\.(mp4|webm|mov|m4v|mkv|ogv)$/i, '');
}

function extractExtensionFromName(name?: string): string | null {
  if (!name) return null;
  const match = name.trim().match(/\.([a-z0-9]{2,5})$/i);
  return match ? match[1].toLowerCase() : null;
}

function triggerBrowserDownload(href: string, filename: string): void {
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

function pickSupportedRecorderMime(): { mimeType: string; ext: string } | null {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return null;
  }
  const candidates: Array<{ mimeType: string; ext: string }> = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  for (const candidate of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(candidate.mimeType)) {
        return candidate;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

function loadImageForCanvas(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load poster image'));
    img.src = src;
  });
}

async function renderSimulatedVideoBlob(
  posterUrl: string,
  nodeWidth: number,
  nodeHeight: number
): Promise<{ blob: Blob; ext: string } | null> {
  const mime = pickSupportedRecorderMime();
  if (!mime) return null;

  const img = await loadImageForCanvas(posterUrl);

  // Target HD-ish even dimensions matching node aspect ratio
  const aspect = Math.max(0.4, Math.min(2.5, nodeWidth / Math.max(1, nodeHeight)));
  const maxLongEdge = 960;
  let canvasW = aspect >= 1 ? maxLongEdge : Math.round(maxLongEdge * aspect);
  let canvasH = aspect >= 1 ? Math.round(maxLongEdge / aspect) : maxLongEdge;
  // Ensure even dimensions for video encoders
  canvasW = Math.max(2, canvasW - (canvasW % 2));
  canvasH = Math.max(2, canvasH - (canvasH % 2));

  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof canvas.captureStream !== 'function') return null;

  const imgW = img.naturalWidth || canvasW;
  const imgH = img.naturalHeight || canvasH;
  // Compute cover-fit base dimensions
  const baseScale = Math.max(canvasW / imgW, canvasH / imgH);
  const drawBaseW = imgW * baseScale;
  const drawBaseH = imgH * baseScale;

  const durationMs = 2400;
  const stream = canvas.captureStream(30);
  const chunks: BlobPart[] = [];

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, {
      mimeType: mime.mimeType,
      videoBitsPerSecond: 3_500_000,
    });
  } catch {
    try {
      recorder = new MediaRecorder(stream);
    } catch {
      return null;
    }
  }

  const drawFrame = (progress: number) => {
    const t = Math.max(0, Math.min(1, progress));
    // Smooth cosine ease for subtle cinematic push-in + drift matching canvas preview
    const eased = 0.5 - 0.5 * Math.cos(Math.PI * t);
    const zoom = 1.03 + eased * 0.12;
    const panX = (eased - 0.5) * canvasW * 0.04;

    const w = drawBaseW * zoom;
    const h = drawBaseH * zoom;
    const x = (canvasW - w) / 2 + panX;
    const y = (canvasH - h) / 2;

    ctx.fillStyle = '#08080A';
    ctx.fillRect(0, 0, canvasW, canvasH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, x, y, w, h);
  };

  return new Promise<{ blob: Blob; ext: string } | null>((resolve) => {
    let rafId = 0;
    let settled = false;

    const finish = (result: { blob: Blob; ext: string } | null) => {
      if (settled) return;
      settled = true;
      window.cancelAnimationFrame(rafId);
      stream.getTracks().forEach((track) => track.stop());
      resolve(result);
    };

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    recorder.onerror = () => finish(null);

    recorder.onstop = () => {
      if (chunks.length === 0) {
        finish(null);
        return;
      }
      const blob = new Blob(chunks, { type: recorder.mimeType || mime.mimeType });
      const actualExt = blob.type.includes('mp4') ? 'mp4' : mime.ext;
      finish({ blob, ext: actualExt });
    };

    // Draw initial frame before starting capture
    drawFrame(0);
    recorder.start(100);
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      drawFrame(progress);

      if (elapsed < durationMs) {
        rafId = window.requestAnimationFrame(tick);
      } else if (recorder.state !== 'inactive') {
        recorder.stop();
      }
    };

    rafId = window.requestAnimationFrame(tick);
  });
}

export async function downloadVideoNode(node: CanvasNode): Promise<VideoDownloadResult> {
  const isMultiVideo = (node.data.videoGroup?.length ?? 0) > 1;
  const groupSuffix = isMultiVideo ? `-${(node.data.activeVideoIndex ?? 0) + 1}` : '';
  const baseName = `${sanitizeFilename(
    stripVideoExtension(node.title || node.data.videoTitle || 'ai-video')
  )}${groupSuffix}`;

  // 1. Real video source (uploaded or hydrated IndexedDB asset)
  let directVideoUrl = node.data.videoUrl;
  if (!directVideoUrl && node.data.videoAssetId) {
    directVideoUrl = (await loadMediaObjectUrl(node.data.videoAssetId)) ?? undefined;
  }

  if (directVideoUrl) {
    const ext = extractExtensionFromName(node.data.videoTitle) || 'mp4';
    const filename = `${baseName}.${ext}`;
    triggerBrowserDownload(directVideoUrl, filename);
    return { format: 'video', filename };
  }

  // 2. Generated simulated video -> render real playable motion video file
  if (node.data.videoPosterUrl) {
    try {
      const rendered = await renderSimulatedVideoBlob(
        node.data.videoPosterUrl,
        node.width,
        node.height
      );
      if (rendered) {
        const filename = `${baseName}.${rendered.ext}`;
        const url = URL.createObjectURL(rendered.blob);
        triggerBrowserDownload(url, filename);
        window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
        return { format: 'video', filename };
      }
    } catch {
      // Fall through to poster fallback
    }

    // Fallback: download poster frame if MediaRecorder is unavailable
    const fallbackName = `${baseName}.jpg`;
    triggerBrowserDownload(node.data.videoPosterUrl, fallbackName);
    return { format: 'image', filename: fallbackName };
  }

  throw new Error('当前视频节点暂无可下载内容');
}
