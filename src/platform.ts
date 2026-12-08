// Platform adapter: YouTube Playables SDK when present, plain browser otherwise.
// Game code talks only to this module, never to `ytgame` or browser storage directly.

interface YtGame {
  IN_PLAYABLES_ENV: boolean;
  game: {
    firstFrameReady(): void;
    gameReady(): void;
    loadData(): Promise<string>;
    saveData(data: string): Promise<void>;
  };
  system: {
    isAudioEnabled(): boolean;
    onAudioEnabledChange(cb: (enabled: boolean) => void): () => void;
    onPause(cb: () => void): () => void;
    onResume(cb: () => void): () => void;
  };
  engagement: { sendScore(score: { value: number }): Promise<void> };
  health: { logError(): void; logWarning(): void };
}

const sdk = (globalThis as { ytgame?: YtGame }).ytgame;
const yt = sdk?.IN_PLAYABLES_ENV ? sdk : undefined;

export const inPlayables = !!yt;

const STORAGE_KEY = 'neon-best';
const SAVE_VERSION = 1;

type SaveData = { v: number; best: number };

function parseSave(raw: string | null | undefined): SaveData {
  const fallback: SaveData = { v: SAVE_VERSION, best: 0 };
  if (!raw) return fallback;
  try {
    const data = JSON.parse(raw);
    // Version 0 (prototype) stored a bare number; accept it too.
    if (typeof data === 'number')
      return { v: SAVE_VERSION, best: safeInt(data) };
    if (data && typeof data === 'object')
      return { v: SAVE_VERSION, best: safeInt(data.best) };
  } catch {
    // Corrupt or unknown save: start fresh instead of crashing.
  }
  return fallback;
}

function safeInt(n: unknown): number {
  const v = Math.floor(Number(n));
  return Number.isFinite(v) && v > 0 ? Math.min(v, Number.MAX_SAFE_INTEGER) : 0;
}

let loaded: Promise<SaveData> | undefined;

/** Loads the save once. The SDK rejects saveData until loadData has finished. */
export function loadSave(): Promise<SaveData> {
  loaded ??= (async () => {
    try {
      if (yt) return parseSave(await yt.game.loadData());
      return parseSave(localStorage.getItem(STORAGE_KEY));
    } catch {
      yt?.health.logWarning();
      return parseSave(null);
    }
  })();
  return loaded;
}

export async function saveBest(best: number): Promise<void> {
  await loadSave();
  const data = JSON.stringify({ v: SAVE_VERSION, best: safeInt(best) });
  try {
    if (yt) await yt.game.saveData(data);
    else localStorage.setItem(STORAGE_KEY, data);
  } catch {
    yt?.health.logWarning();
  }
}

export function sendScore(best: number): void {
  yt?.engagement.sendScore({ value: safeInt(best) }).catch(() => {});
}

export function firstFrameReady(): void {
  yt?.game.firstFrameReady();
}

export function gameReady(): void {
  yt?.game.gameReady();
}

export function isAudioEnabled(): boolean {
  return yt ? yt.system.isAudioEnabled() : true;
}

export function onAudioEnabledChange(cb: (enabled: boolean) => void): void {
  yt?.system.onAudioEnabledChange(cb);
}

/** Host pause/resume. Playables forbids the Page Visibility API, so it is only the browser fallback. */
export function onSystemPause(pause: () => void, resume: () => void): void {
  if (yt) {
    yt.system.onPause(pause);
    yt.system.onResume(resume);
    return;
  }
  document.addEventListener('visibilitychange', () =>
    document.hidden ? pause() : resume(),
  );
}

export function reportError(): void {
  yt?.health.logError();
}
