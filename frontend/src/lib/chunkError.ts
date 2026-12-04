// A page's code that fails to download. After a deploy, the files of the old build are gone, so a tab opened before it
// asks for chunks that no longer exist (Vercel answers with index.html). Reloading picks up the new build.

const CHUNK_ERROR =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|is not a valid JavaScript MIME type|Unable to preload CSS/i;

const KEY = 'sugbonow:chunk-reload-at';
/** A second failure this soon after an automatic reload shows the error screen instead, so the page never loops. */
const GUARD_MS = 30_000;

export function isChunkLoadError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'ChunkLoadError' || CHUNK_ERROR.test(error.message));
}

/** The page may reload by itself when it's online and hasn't just done so. */
export function canAutoReload(): boolean {
  if (!navigator.onLine) return false;
  try {
    const last = Number(sessionStorage.getItem(KEY));
    return !(last > 0 && Date.now() - last < GUARD_MS);
  } catch {
    // Without storage there's no loop guard, so the person reloads instead.
    return false;
  }
}

export function reloadForNewVersion() {
  try {
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    // canAutoReload() already returned false in this case.
  }
  window.location.reload();
}
