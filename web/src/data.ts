import { PMTiles } from "pmtiles";

// Optional data files. MapLibre treats a vector source whose PMTiles file cannot be loaded as
// "never loaded": `idle` would not fire any more and the placement and the PDF export (both wait
// for it) would hang. Optional sources are therefore only added to the style when the file exists.

/** First bytes of every PMTiles archive. */
const PMTILES_MAGIC = "PMTiles";

/**
 * Whether `url` serves a PMTiles archive. A tiny range request (not HEAD: a single-page-app
 * server answers HEAD for a missing file with 200) that checks the magic bytes and aborts the
 * rest, so a server ignoring Range does not send the whole file.
 */
export async function pmtilesExists(url: string): Promise<boolean> {
  const abort = new AbortController();
  try {
    const res = await fetch(url, {
      headers: { Range: `bytes=0-${PMTILES_MAGIC.length - 1}` },
      signal: abort.signal,
    });
    if (!res.ok || !res.body) return false;
    const reader = res.body.getReader();
    const chunk = await reader.read();
    const head = new TextDecoder().decode(chunk.value?.subarray(0, PMTILES_MAGIC.length));
    return head === PMTILES_MAGIC;
  } catch {
    return false;
  } finally {
    abort.abort();
  }
}

/**
 * Metadata of a PMTiles archive (TileJSON fields plus the producer's extras, e.g. Planetiler's
 * OSM data date); undefined if it cannot be read. Two small range requests.
 */
export async function pmtilesMetadata(url: string): Promise<unknown> {
  try {
    return await new PMTiles(url).getMetadata();
  } catch {
    return undefined;
  }
}

/** An optional per-country file that exists, with its metadata. */
export interface ProbedFile<K extends string> {
  country: K;
  url: string;
  meta: unknown;
}

/**
 * Checks every file on its own (`pmtilesExists`) and reads the metadata of those that exist;
 * missing files are left out (the order of `files` is kept).
 */
export async function probeFiles<K extends string>(
  files: readonly { country: K; url: string }[],
): Promise<ProbedFile<K>[]> {
  const probed = await Promise.all(
    files.map(async (f) =>
      (await pmtilesExists(f.url)) ? { ...f, meta: await pmtilesMetadata(f.url) } : undefined,
    ),
  );
  return probed.filter((f): f is ProbedFile<K> => f !== undefined);
}
