import { DividedAyahPart } from '../types/quran';
import { getOfflineAudioBlob, saveOfflineAudioBlob } from './offlineStudioStore';

export interface DividedPlaybackCallbacks {
  onProgress?: (currentAbsSec: number) => void;
  onPlayStateChange?: (playing: boolean) => void;
  onError?: (msg: string) => void;
}

export interface DividedSliceHandle {
  pause: () => void;
  resume: () => void;
  stop: () => void;
  started: Promise<boolean>;
  done: Promise<void>;
}

export interface DividedWavExportParams {
  sourceUrl: string;
  sourceCacheKey?: string;
  ayahStartOffset?: number;
  parts: DividedAyahPart[];
  orderMode: 'sequential' | 'cumulative' | 'single';
  focusedPartIdx?: number;
  loopCount: number | 'inf';
  titleHint?: string;
  resolveVoiceUrl?: (voiceMappingId: string) => Promise<string | null>;
  onProgress?: (pct: number, stage: string) => void;
}

export interface DividedWavExportResult {
  blob: Blob;
  durationSec: number;
  fileName: string;
  cappedInf: boolean;
}

const MAX_CACHED_BUFFERS = 6;
const MAX_DECODE_BYTES = 45 * 1024 * 1024;
const DECODE_TIMEOUT_MS = 20000;
const MAX_EXPORT_DURATION_SEC = 12 * 60; // 12 minute mobile-safe RAM cap
const bufferCache = new Map<string, AudioBuffer>();
const inFlightDecodes = new Map<string, Promise<AudioBuffer | null>>();

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(attemptResume = false): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    sharedAudioCtx = new Ctor();
  }
  if (attemptResume && sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

/**
 * Must be invoked synchronously inside user click/tap handlers so mobile/tablet
 * browsers unlock the shared AudioContext before async IndexedDB/fetch awaits.
 */
export async function unlockAudioContext(): Promise<boolean> {
  const ctx = getAudioContext(true);
  if (!ctx) return false;
  if (ctx.state === 'running') return true;

  try {
    const silent = ctx.createBuffer(1, 1, ctx.sampleRate || 44100);
    const src = ctx.createBufferSource();
    src.buffer = silent;
    src.connect(ctx.destination);
    src.start(0);
  } catch {
    // ignore silent unlock errors
  }

  try {
    await Promise.race([
      ctx.resume(),
      new Promise<void>((resolve) => window.setTimeout(resolve, 450)),
    ]);
  } catch {
    // ignore resume rejection
  }

  return (ctx.state as AudioContextState) === 'running';
}

function cacheAudioBuffer(key: string, buf: AudioBuffer) {
  if (bufferCache.has(key)) {
    bufferCache.delete(key);
  }
  bufferCache.set(key, buf);
  if (bufferCache.size > MAX_CACHED_BUFFERS) {
    const oldestKey = bufferCache.keys().next().value;
    if (oldestKey) bufferCache.delete(oldestKey);
  }
}

export function clearDecodedAudioCache(key?: string) {
  if (key) {
    bufferCache.delete(key);
  } else {
    bufferCache.clear();
  }
}

export async function decodeAudioBufferForUrl(
  url: string,
  cacheKeyOverride?: string
): Promise<AudioBuffer | null> {
  if (!url) return null;
  const cacheKey = cacheKeyOverride || url;

  const cached = bufferCache.get(cacheKey);
  if (cached) return cached;

  const existingInFlight = inFlightDecodes.get(cacheKey);
  if (existingInFlight) return existingInFlight;

  const job = (async (): Promise<AudioBuffer | null> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), DECODE_TIMEOUT_MS);
    try {
      const ctx = getAudioContext(false);
      if (!ctx) return null;

      // 1. Check persistent IndexedDB offline cache first so offline mode is instant & zero-network
      const offlineBlob = await getOfflineAudioBlob(cacheKey, url).catch(() => null);
      if (offlineBlob && offlineBlob.size > 0 && offlineBlob.size <= MAX_DECODE_BYTES) {
        try {
          const offlineArr = await offlineBlob.arrayBuffer();
          const decodedOffline = await ctx.decodeAudioData(offlineArr);
          cacheAudioBuffer(cacheKey, decodedOffline);
          return decodedOffline;
        } catch {
          // Fall through to fetch if local cached blob couldn't decode
        }
      }

      let res: Response | null = null;
      const isLocalOrRelative =
        url.startsWith('blob:') || url.startsWith('data:') || url.startsWith('/');

      if (isLocalOrRelative) {
        res = await fetch(url, { signal: controller.signal });
      } else {
        try {
          res = await fetch(url, { mode: 'cors', signal: controller.signal });
        } catch {
          res = null;
        }
        if (!res || !res.ok) {
          res = await fetch(`/api/audio-proxy?url=${encodeURIComponent(url)}`, {
            signal: controller.signal,
          });
        }
      }

      if (!res || !res.ok) return null;

      const contentLen = Number(res.headers.get('content-length') || 0);
      if (contentLen > MAX_DECODE_BYTES) {
        return null;
      }

      const contentType = res.headers.get('content-type') || 'audio/mpeg';
      const arr = await res.arrayBuffer();
      if (!arr || arr.byteLength === 0 || arr.byteLength > MAX_DECODE_BYTES) {
        return null;
      }

      // Persist remote audio bytes for automatic offline replay
      if (!url.startsWith('blob:') && !url.startsWith('data:')) {
        const blobCopy = new Blob([arr.slice(0)], { type: contentType });
        void saveOfflineAudioBlob(cacheKey, url, blobCopy).catch(() => {});
        if (cacheKey !== url) {
          void saveOfflineAudioBlob(url, url, blobCopy).catch(() => {});
        }
      }

      const decoded = await ctx.decodeAudioData(arr);
      cacheAudioBuffer(cacheKey, decoded);
      return decoded;
    } catch {
      return null;
    } finally {
      window.clearTimeout(timer);
      inFlightDecodes.delete(cacheKey);
    }
  })();

  inFlightDecodes.set(cacheKey, job);
  return job;
}

export async function playBufferSlice(
  buffer: AudioBuffer,
  startAbsSec: number,
  endAbsSec: number,
  isCancelled: () => boolean,
  isPaused: () => boolean,
  callbacks: DividedPlaybackCallbacks = {}
): Promise<DividedSliceHandle> {
  const ctx = getAudioContext(true);
  const safeStart = Math.max(0, Math.min(Math.max(0, buffer.duration - 0.08), startAbsSec));
  const safeEnd = Math.max(safeStart + 0.08, Math.min(buffer.duration, endAbsSec));

  if (!ctx || safeEnd <= safeStart + 0.03 || isCancelled()) {
    return {
      pause: () => {},
      resume: () => {},
      stop: () => {},
      started: Promise.resolve(false),
      done: Promise.resolve(),
    };
  }

  let cursorSec = safeStart;
  let sourceNode: AudioBufferSourceNode | null = null;
  let sliceStartedCtxTime = 0;
  let sliceStartedWallMs = 0;
  let initialCtxTimeAtStart = 0;
  let ignoreEnded = false;
  let settled = false;
  let rafId = 0;
  let intervalId = 0;
  let pausedLocally = isPaused();
  let resolveDone!: () => void;
  let resolveStarted!: (ok: boolean) => void;
  let startedSettled = false;

  const settleStarted = (ok: boolean) => {
    if (startedSettled) return;
    startedSettled = true;
    resolveStarted(ok);
  };

  const started = new Promise<boolean>((resolve) => {
    resolveStarted = resolve;
  });

  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  const stopTimers = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (intervalId) {
      window.clearInterval(intervalId);
      intervalId = 0;
    }
  };

  const cleanupAndFinish = (wasStartedOk = true) => {
    if (settled) return;
    settled = true;
    stopTimers();
    if (sourceNode) {
      ignoreEnded = true;
      try {
        sourceNode.onended = null;
        sourceNode.stop();
        sourceNode.disconnect();
      } catch {
        // ignore
      }
      sourceNode = null;
    }
    settleStarted(wasStartedOk);
    resolveDone();
  };

  const getCurrentPos = () => {
    if (pausedLocally || !sourceNode) return cursorSec;
    const elapsed = Math.max(0, ctx.currentTime - sliceStartedCtxTime);
    return Math.min(safeEnd, cursorSec + elapsed);
  };

  const tickProgress = () => {
    if (settled) return;
    if (isCancelled()) {
      cleanupAndFinish(true);
      return;
    }
    if (pausedLocally) return;

    // Watchdog: if AudioContext got suspended / froze after start, abort cleanly
    if (
      sourceNode &&
      performance.now() - sliceStartedWallMs > 900 &&
      ctx.currentTime === initialCtxTimeAtStart &&
      ctx.state !== 'running'
    ) {
      callbacks.onError?.('AudioContext suspended');
      cleanupAndFinish(false);
      return;
    }

    const pos = getCurrentPos();
    callbacks.onProgress?.(pos);
    if (pos >= safeEnd - 0.015) {
      callbacks.onProgress?.(safeEnd);
      cleanupAndFinish(true);
    }
  };

  const startWatchers = () => {
    stopTimers();
    const rafLoop = () => {
      if (settled || pausedLocally || isCancelled()) return;
      tickProgress();
      if (!settled && !pausedLocally && !isCancelled()) {
        rafId = requestAnimationFrame(rafLoop);
      }
    };
    rafId = requestAnimationFrame(rafLoop);
    intervalId = window.setInterval(tickProgress, 60);
  };

  const launchSegmentFromCursor = async () => {
    if (settled || isCancelled()) {
      cleanupAndFinish(false);
      return;
    }

    if (ctx.state === 'suspended') {
      await Promise.race([
        ctx.resume().catch(() => {}),
        new Promise<void>((resolve) => window.setTimeout(resolve, 450)),
      ]);
    }

    if (settled || isCancelled()) {
      cleanupAndFinish(false);
      return;
    }

    if (ctx.state !== 'running') {
      callbacks.onError?.('AudioContext not running');
      cleanupAndFinish(false);
      return;
    }

    if (pausedLocally) return;

    const remaining = safeEnd - cursorSec;
    if (remaining <= 0.02) {
      cleanupAndFinish(true);
      return;
    }

    if (sourceNode) {
      ignoreEnded = true;
      try {
        sourceNode.onended = null;
        sourceNode.stop();
        sourceNode.disconnect();
      } catch {
        // ignore
      }
      sourceNode = null;
    }

    ignoreEnded = false;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    src.onended = () => {
      if (ignoreEnded || pausedLocally || settled) return;
      callbacks.onProgress?.(safeEnd);
      cleanupAndFinish(true);
    };

    sourceNode = src;
    sliceStartedCtxTime = ctx.currentTime;
    initialCtxTimeAtStart = ctx.currentTime;
    sliceStartedWallMs = performance.now();

    try {
      src.start(0, cursorSec, remaining);
      settleStarted(true);
      callbacks.onPlayStateChange?.(true);
      startWatchers();
    } catch {
      cleanupAndFinish(false);
    }
  };

  const pause = () => {
    if (settled || pausedLocally) return;
    cursorSec = getCurrentPos();
    pausedLocally = true;
    stopTimers();
    if (sourceNode) {
      ignoreEnded = true;
      try {
        sourceNode.onended = null;
        sourceNode.stop();
        sourceNode.disconnect();
      } catch {
        // ignore
      }
      sourceNode = null;
    }
  };

  const resume = () => {
    if (settled || !pausedLocally || isCancelled()) return;
    pausedLocally = false;
    void launchSegmentFromCursor();
  };

  const stop = () => {
    cleanupAndFinish(true);
  };

  if (!pausedLocally) {
    void launchSegmentFromCursor();
  } else {
    settleStarted(true);
  }

  return { pause, resume, stop, started, done };
}

function encodeAudioBufferToWavBlob(
  channels: Float32Array[],
  sampleRate: number,
  totalFrames: number
): Blob {
  const numChannels = Math.max(1, Math.min(2, channels.length));
  const bytesPerSample = 2; // 16-bit PCM
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = totalFrames * blockAlign;
  const wavBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(wavBuffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // AudioFormat = PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // BitsPerSample
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < totalFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const s = Math.max(-1, Math.min(1, channels[ch][i] || 0));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([wavBuffer], { type: 'audio/wav' });
}

function sampleBufferAtRate(
  src: AudioBuffer,
  channelIdx: number,
  sampleIdxAtTargetRate: number,
  targetRate: number
): number {
  const chData = src.getChannelData(Math.min(channelIdx, src.numberOfChannels - 1));
  if (src.sampleRate === targetRate) {
    return chData[sampleIdxAtTargetRate] ?? 0;
  }
  const srcPos = (sampleIdxAtTargetRate * src.sampleRate) / targetRate;
  const i0 = Math.floor(srcPos);
  const i1 = Math.min(chData.length - 1, i0 + 1);
  const frac = srcPos - i0;
  const v0 = chData[i0] ?? 0;
  const v1 = chData[i1] ?? v0;
  return v0 + (v1 - v0) * frac;
}

/**
 * Renders the user's exact divided + repeated sequence (Single / Sequential / Cumulative,
 * per-part repeatCount, outer cycles, and any custom voice clips) into a downloadable offline WAV file.
 */
export async function renderDividedPartsToWavBlob(
  params: DividedWavExportParams
): Promise<DividedWavExportResult> {
  const {
    sourceUrl,
    sourceCacheKey,
    ayahStartOffset = 0,
    parts,
    orderMode,
    focusedPartIdx = 0,
    loopCount,
    titleHint = 'divided-recitation',
    resolveVoiceUrl,
    onProgress,
  } = params;

  if (!parts.length) {
    throw new Error('No divided parts to export yet.');
  }

  onProgress?.(10, 'Decoding source audio…');
  const mainBuffer = await decodeAudioBufferForUrl(sourceUrl, sourceCacheKey || sourceUrl);
  if (!mainBuffer) {
    throw new Error('Could not decode audio track for export. Make sure audio is loaded or saved offline.');
  }

  // Decode any custom recorded/uploaded voice clips assigned to specific parts
  const voiceBuffers = new Map<string, AudioBuffer>();
  if (resolveVoiceUrl) {
    const uniqueVoiceIds = Array.from(
      new Set(parts.map((p) => p.useVoiceMappingId).filter((id): id is string => Boolean(id)))
    );
    for (const vId of uniqueVoiceIds) {
      const vUrl = await resolveVoiceUrl(vId).catch(() => null);
      if (vUrl) {
        try {
          const vb = await decodeAudioBufferForUrl(vUrl, `voice-export:${vId}`);
          if (vb) voiceBuffers.set(vId, vb);
        } finally {
          if (vUrl.startsWith('blob:')) URL.revokeObjectURL(vUrl);
        }
      }
    }
  }

  onProgress?.(35, 'Arranging divided sequence…');

  interface TimelineSlice {
    buffer: AudioBuffer;
    startSec: number;
    endSec: number;
    gapBeforeSec: number;
  }

  let cappedInf = false;
  const timeline: TimelineSlice[] = [];

  const pushSlice = (
    buf: AudioBuffer,
    startAbs: number,
    endAbs: number,
    gapBeforeSec: number
  ) => {
    const safeStart = Math.max(0, Math.min(buf.duration - 0.05, startAbs));
    const safeEnd = Math.max(safeStart + 0.05, Math.min(buf.duration, endAbs));
    if (safeEnd > safeStart + 0.02) {
      timeline.push({ buffer: buf, startSec: safeStart, endSec: safeEnd, gapBeforeSec });
    }
  };

  const pushPartOnce = (part: DividedAyahPart, gapBeforeSec: number) => {
    const vBuf = part.useVoiceMappingId ? voiceBuffers.get(part.useVoiceMappingId) : undefined;
    if (vBuf) {
      pushSlice(vBuf, 0, vBuf.duration, gapBeforeSec);
    } else {
      pushSlice(
        mainBuffer,
        ayahStartOffset + Math.max(0, part.startSec),
        ayahStartOffset + Math.max(part.startSec + 0.1, part.endSec),
        gapBeforeSec
      );
    }
  };

  if (orderMode === 'single') {
    const target = parts[Math.min(Math.max(0, focusedPartIdx), parts.length - 1)] || parts[0];
    if (target.repeatCount === 'inf') cappedInf = true;
    const reps = target.repeatCount === 'inf' ? 3 : Math.max(1, Number(target.repeatCount) || 1);
    for (let r = 1; r <= reps; r++) {
      pushPartOnce(target, r === 1 ? 0 : 0.32);
    }
  } else {
    if (loopCount === 'inf') cappedInf = true;
    const outerLoops = loopCount === 'inf' ? 1 : Math.max(1, Number(loopCount) || 1);
    for (let loop = 1; loop <= outerLoops; loop++) {
      for (let pIdx = 0; pIdx < parts.length; pIdx++) {
        const part = parts[pIdx];
        if (part.repeatCount === 'inf') cappedInf = true;
        const reps = part.repeatCount === 'inf' ? 3 : Math.max(1, Number(part.repeatCount) || 1);

        for (let r = 1; r <= reps; r++) {
          const gap = r === 1 ? (pIdx === 0 && loop === 1 ? 0 : 0.38) : 0.32;
          pushPartOnce(part, gap);
        }

        if (orderMode === 'cumulative' && pIdx >= 1) {
          const cumSlice = parts.slice(0, pIdx + 1);
          const cumStart = Math.min(...cumSlice.map((p) => p.startSec));
          const cumEnd = Math.max(...cumSlice.map((p) => p.endSec));
          pushSlice(
            mainBuffer,
            ayahStartOffset + Math.max(0, cumStart),
            ayahStartOffset + Math.max(cumStart + 0.1, cumEnd),
            0.36
          );
        }
      }
    }
  }

  if (timeline.length === 0) {
    throw new Error('Selected parts have zero audio duration.');
  }

  const targetSampleRate = mainBuffer.sampleRate;
  const numChannels = Math.min(2, mainBuffer.numberOfChannels);
  const fadeFrames = Math.floor(0.006 * targetSampleRate); // 6ms smooth de-click ramp

  // Compute exact total frames capped cleanly at MAX_EXPORT_DURATION_SEC
  const maxFrames = Math.floor(MAX_EXPORT_DURATION_SEC * targetSampleRate);
  let plannedFrames = 0;
  const realizedSlices: Array<{
    buffer: AudioBuffer;
    startSrcFrame: number;
    frameCount: number;
    gapFrames: number;
  }> = [];

  for (const sl of timeline) {
    const gapFrames = Math.floor(sl.gapBeforeSec * targetSampleRate);
    const durFrames = Math.max(
      1,
      Math.floor((sl.endSec - sl.startSec) * targetSampleRate)
    );
    if (plannedFrames + gapFrames + durFrames > maxFrames) {
      cappedInf = true;
      break;
    }
    const startSrcFrame = Math.floor(sl.startSec * targetSampleRate);
    realizedSlices.push({
      buffer: sl.buffer,
      startSrcFrame,
      frameCount: durFrames,
      gapFrames,
    });
    plannedFrames += gapFrames + durFrames;
  }

  if (realizedSlices.length === 0 || plannedFrames === 0) {
    throw new Error('Divided output exceeds maximum browser export size.');
  }

  onProgress?.(65, 'Mixing WAV audio frames…');
  const outChannels = Array.from({ length: numChannels }, () => new Float32Array(plannedFrames));

  let writeCursor = 0;
  for (const sl of realizedSlices) {
    writeCursor += sl.gapFrames;
    for (let i = 0; i < sl.frameCount; i++) {
      let gain = 1;
      if (i < fadeFrames) {
        gain = i / fadeFrames;
      } else if (i > sl.frameCount - fadeFrames) {
        gain = Math.max(0, (sl.frameCount - i) / fadeFrames);
      }
      const srcIdx = sl.startSrcFrame + i;
      for (let ch = 0; ch < numChannels; ch++) {
        outChannels[ch][writeCursor + i] =
          sampleBufferAtRate(sl.buffer, ch, srcIdx, targetSampleRate) * gain;
      }
    }
    writeCursor += sl.frameCount;
  }

  onProgress?.(90, 'Encoding WAV file…');
  const wavBlob = encodeAudioBufferToWavBlob(outChannels, targetSampleRate, plannedFrames);
  const cleanSlug =
    titleHint
      .toLowerCase()
      .replace(/[^a-z0-9\u0600-\u06ff]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'divided-recitation';

  onProgress?.(100, 'Ready');
  return {
    blob: wavBlob,
    durationSec: Number((plannedFrames / targetSampleRate).toFixed(2)),
    fileName: `${cleanSlug}-${orderMode}.wav`,
    cappedInf,
  };
}
