export interface DividedPlaybackCallbacks {
  onProgress?: (currentAbsSec: number) => void;
  onPlayStateChange?: (playing: boolean) => void;
  onError?: (msg: string) => void;
}

export interface DividedSliceHandle {
  pause: () => void;
  resume: () => void;
  stop: () => void;
  done: Promise<void>;
}

const MAX_CACHED_BUFFERS = 5;
const bufferCache = new Map<string, AudioBuffer>();
const inFlightDecodes = new Map<string, Promise<AudioBuffer | null>>();

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function cacheAudioBuffer(url: string, buf: AudioBuffer) {
  if (bufferCache.has(url)) {
    bufferCache.delete(url);
  }
  bufferCache.set(url, buf);
  if (bufferCache.size > MAX_CACHED_BUFFERS) {
    const oldestKey = bufferCache.keys().next().value;
    if (oldestKey) bufferCache.delete(oldestKey);
  }
}

export function clearDecodedAudioCache(url?: string) {
  if (url) {
    bufferCache.delete(url);
  } else {
    bufferCache.clear();
  }
}

export async function decodeAudioBufferForUrl(url: string): Promise<AudioBuffer | null> {
  if (!url) return null;
  const cached = bufferCache.get(url);
  if (cached) return cached;

  const existingInFlight = inFlightDecodes.get(url);
  if (existingInFlight) return existingInFlight;

  const job = (async (): Promise<AudioBuffer | null> => {
    try {
      const ctx = getAudioContext();
      if (!ctx) return null;

      let res: Response | null = null;
      const isLocalOrRelative =
        url.startsWith('blob:') || url.startsWith('data:') || url.startsWith('/');

      if (isLocalOrRelative) {
        res = await fetch(url);
      } else {
        try {
          res = await fetch(url, { mode: 'cors' });
        } catch {
          res = null;
        }
        if (!res || !res.ok) {
          res = await fetch(`/api/audio-proxy?url=${encodeURIComponent(url)}`);
        }
      }

      if (!res || !res.ok) return null;
      const arr = await res.arrayBuffer();
      if (!arr || arr.byteLength === 0) return null;

      const decoded = await ctx.decodeAudioData(arr);
      cacheAudioBuffer(url, decoded);
      return decoded;
    } catch {
      return null;
    } finally {
      inFlightDecodes.delete(url);
    }
  })();

  inFlightDecodes.set(url, job);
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
  const ctx = getAudioContext();
  const safeStart = Math.max(0, Math.min(Math.max(0, buffer.duration - 0.08), startAbsSec));
  const safeEnd = Math.max(safeStart + 0.08, Math.min(buffer.duration, endAbsSec));

  if (!ctx || safeEnd <= safeStart + 0.03 || isCancelled()) {
    return {
      pause: () => {},
      resume: () => {},
      stop: () => {},
      done: Promise.resolve(),
    };
  }

  let cursorSec = safeStart;
  let sourceNode: AudioBufferSourceNode | null = null;
  let sliceStartedCtxTime = 0;
  let ignoreEnded = false;
  let settled = false;
  let rafId = 0;
  let intervalId = 0;
  let pausedLocally = isPaused();
  let resolveDone!: () => void;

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

  const cleanupAndFinish = () => {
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
      cleanupAndFinish();
      return;
    }
    if (pausedLocally) return;

    const pos = getCurrentPos();
    callbacks.onProgress?.(pos);
    if (pos >= safeEnd - 0.015) {
      callbacks.onProgress?.(safeEnd);
      cleanupAndFinish();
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
      cleanupAndFinish();
      return;
    }
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
    if (settled || isCancelled() || pausedLocally) return;

    const remaining = safeEnd - cursorSec;
    if (remaining <= 0.02) {
      cleanupAndFinish();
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
      cleanupAndFinish();
    };

    sourceNode = src;
    sliceStartedCtxTime = ctx.currentTime;
    try {
      src.start(0, cursorSec, remaining);
      callbacks.onPlayStateChange?.(true);
      startWatchers();
    } catch {
      cleanupAndFinish();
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
    cleanupAndFinish();
  };

  if (!pausedLocally) {
    void launchSegmentFromCursor();
  }

  return { pause, resume, stop, done };
}
