/**
 * Release list of the download page: the public GitHub repository of official
 * VisionAgent releases (default MingzhongShi/VisionAgent-Releases).
 *
 * The repository is public, so no token is needed. Unauthenticated GitHub API
 * calls are limited to 60 per hour per IP, so the list is kept in this isolate's
 * memory and in the Workers Cache API (caches.default; absent on the China
 * Node server, which keeps the memory copy only). After the TTL the list is
 * revalidated with If-None-Match (a 304 does not count against the limit); when
 * GitHub fails, the last good copy is served (stale-if-error).
 */

import type { ArchitectureType, AssetKind, Env, PackageVariant, PlatformType, ProductRelease, ReleaseAsset } from './types';

const DEFAULT_RELEASES_REPO = 'MingzhongShi/VisionAgent-Releases';
const DEFAULT_TTL_SEC = 600;
/** How long the Cache API keeps the last good copy for stale-if-error. */
const STALE_KEEP_SEC = 7 * 24 * 3600;
const REPO_PATTERN = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;

export function inferPlatform(filename: string): PlatformType {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.dmg') || lower.endsWith('.pkg') || /darwin|macos/.test(lower)) return 'macos';
  if (lower.endsWith('.exe') || lower.endsWith('.msi') || /(?:^|[-_.])(win(?:dows)?)(?:[-_.]|$)/.test(lower)) return 'windows';
  if (/linux|ubuntu/.test(lower) || /\.(deb|rpm|appimage)$/.test(lower)) return 'linux';
  return 'generic';
}

export function inferArch(filename: string): ArchitectureType {
  const lower = filename.toLowerCase();
  if (lower.includes('arm64') || lower.includes('aarch64')) return 'arm64';
  if (lower.includes('x86_64') || lower.includes('x64') || lower.includes('amd64')) return 'x64';
  // Windows installers without an architecture in the name are x64 builds.
  if (lower.endsWith('.exe') || lower.endsWith('.msi')) return 'x64';
  return lower.includes('universal') ? 'universal' : 'unknown';
}

/** package: an installer/archive of VisionAgent; inference: the optional GPU inference runtime. */
export function inferKind(filename: string): AssetKind {
  const lower = filename.toLowerCase();
  if (lower.includes('-inference-')) return 'inference';
  if (/^visionagent[-_]/.test(lower) && /\.(exe|msi|tar\.gz|tgz|zip|deb|rpm|appimage|dmg)$/.test(lower)) return 'package';
  return 'other';
}

export function inferVariant(filename: string): PackageVariant | undefined {
  const match = filename.toLowerCase().match(/[-_.](cpu|gpu)(?=[-_.])/);
  return match ? (match[1] as PackageVariant) : undefined;
}

export function releasesRepository(env: Env): string {
  const configured = (env.RELEASES_REPO || '').trim();
  return REPO_PATTERN.test(configured) ? configured : DEFAULT_RELEASES_REPO;
}

/** Cache TTL in milliseconds; a missing, non-numeric or out-of-range setting falls back to 10 minutes. */
export function releaseCacheTtlMs(env: Env): number {
  const seconds = Number(env.DOWNLOADS_CACHE_TTL_SEC);
  if (!Number.isFinite(seconds) || seconds <= 0) return DEFAULT_TTL_SEC * 1000;
  return Math.min(Math.max(seconds, 60), 86400) * 1000;
}

interface RawAsset {
  id: number;
  name: string;
  size: number;
  content_type?: string;
  digest?: string | null;
  browser_download_url?: string;
}
interface RawRelease {
  tag_name: string;
  name: string | null;
  body: string | null;
  published_at: string | null;
  prerelease: boolean;
  draft: boolean;
  assets?: RawAsset[];
}

function publicAssetUrl(value: string | undefined, repository: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'github.com' && url.pathname.startsWith(`/${repository}/releases/download/`) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** Normalized release list, newest first, drafts left out; prereleases are kept and filtered by the caller. */
export function normalizeReleases(raw: RawRelease[], repository: string): ProductRelease[] {
  const releases: ProductRelease[] = [];
  for (const r of raw) {
    if (r.draft || !r.tag_name) continue;
    const all = r.assets || [];
    // The .sha256 sidecars are not offered as downloads; they are linked from the asset they describe.
    const sidecars = new Map(all.filter(a => a.name.toLowerCase().endsWith('.sha256')).map(a => [a.name.slice(0, -'.sha256'.length), a]));
    const assets: ReleaseAsset[] = [];
    for (const a of all) {
      if (a.name.toLowerCase().endsWith('.sha256')) continue;
      const browserUrl = publicAssetUrl(a.browser_download_url, repository);
      if (!browserUrl) continue;
      const kind = inferKind(a.name);
      const variant = kind === 'package' ? inferVariant(a.name) : undefined;
      const sidecar = sidecars.get(a.name);
      assets.push({
        id: String(a.id),
        name: a.name,
        size: a.size,
        contentType: a.content_type || 'application/octet-stream',
        platform: inferPlatform(a.name),
        arch: inferArch(a.name),
        kind,
        ...(variant ? { variant } : {}),
        ...(a.digest && /^sha256:[a-f0-9]{64}$/.test(a.digest) ? { digest: a.digest } : {}),
        ...(sidecar && publicAssetUrl(sidecar.browser_download_url, repository) ? { checksumUrl: publicAssetUrl(sidecar.browser_download_url, repository) } : {}),
        downloadUrl: `/api/download/visionagent/${a.id}`,
        browserUrl,
      });
    }
    releases.push({
      product: 'visionagent',
      version: r.tag_name,
      name: r.name || r.tag_name,
      publishedAt: r.published_at || '',
      description: r.body || '',
      prerelease: !!r.prerelease,
      assets,
    });
  }
  return releases;
}

interface CachedList {
  releases: ProductRelease[];
  fetchedAt: number;
  etag?: string;
}

const memory = new Map<string, CachedList>();
const inflight = new Map<string, Promise<ReleaseListResult>>();
/** Last failed GitHub call per repository: while GitHub is down, retry at most once a minute. */
const lastFailure = new Map<string, number>();
const RETRY_AFTER_FAILURE_MS = 60 * 1000;

export interface ReleaseListResult {
  releases: ProductRelease[];
  /** True when GitHub could not be reached and an older copy is served. */
  stale: boolean;
  fetchedAt: number;
}

/** Tests only: forget the copies kept in this isolate. */
export function resetReleaseCache(): void {
  memory.clear();
  inflight.clear();
  lastFailure.clear();
}

function edgeCache(): Cache | undefined {
  // Workers expose caches.default; Node (China edition) has no Cache API.
  const storage = (globalThis as { caches?: { default?: Cache } }).caches;
  return storage && typeof storage.default === 'object' ? storage.default : undefined;
}

function cacheKey(env: Env, repository: string): Request {
  let origin = 'https://visiongo.app';
  try { if (env.PUBLIC_ORIGIN) origin = new URL(env.PUBLIC_ORIGIN).origin; } catch { /* default origin */ }
  return new Request(`${origin}/__cache/github-releases/${repository}`);
}

async function readEdgeCache(env: Env, repository: string): Promise<CachedList | undefined> {
  const cache = edgeCache();
  if (!cache) return undefined;
  try {
    const hit = await cache.match(cacheKey(env, repository));
    if (!hit) return undefined;
    const body = (await hit.json()) as CachedList;
    return Array.isArray(body.releases) && Number.isFinite(body.fetchedAt) ? body : undefined;
  } catch {
    return undefined;
  }
}

async function writeEdgeCache(env: Env, repository: string, entry: CachedList, ctx?: ExecutionContext): Promise<void> {
  const cache = edgeCache();
  if (!cache) return;
  const task = cache.put(cacheKey(env, repository), new Response(JSON.stringify(entry), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${STALE_KEEP_SEC}` },
  })).catch(() => console.warn('[GitHub] Release cache write failed'));
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(task);
  else await task;
}

async function fetchFromGitHub(env: Env, repository: string, previous?: CachedList): Promise<CachedList> {
  const headers: Record<string, string> = {
    'Accept': 'application/vnd.github+json',
    'User-Agent': 'VISIONGO-WebWorker/1.0',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  // Optional: a token only raises the rate limit; the repository is public.
  if (env.GITHUB_RELEASE_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_RELEASE_TOKEN}`;
  if (previous?.etag) headers['If-None-Match'] = previous.etag;
  const response = await fetch(`https://api.github.com/repos/${repository}/releases?per_page=30`, {
    signal: AbortSignal.timeout(10000),
    headers,
  });
  if (response.status === 304 && previous) return { ...previous, fetchedAt: Date.now() };
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status} for ${repository}/releases`);
  const raw = (await response.json()) as RawRelease[];
  if (!Array.isArray(raw)) throw new Error(`GitHub returned an unexpected body for ${repository}/releases`);
  return { releases: normalizeReleases(raw, repository), fetchedAt: Date.now(), etag: response.headers.get('ETag') || undefined };
}

/** Stable numeric id for an asset known only by name (release pages carry no asset ids). */
function nameId(name: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) { hash ^= name.charCodeAt(i); hash = Math.imul(hash, 0x01000193) >>> 0; }
  return 1_000_000_000_000 + hash;
}

const HTML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' };
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+|#39);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const value = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(value) ? String.fromCodePoint(value) : whole;
    }
    return HTML_ENTITIES[code.toLowerCase()] ?? whole;
  });
}

/** Release notes HTML (from the feed) back to plain Markdown the download page renders. */
function notesFromHtml(html: string): string {
  return decodeEntities(decodeEntities(html)
    .replace(/<h([1-6])[^>]*>/gi, (_m, level: string) => `\n${'#'.repeat(Number(level))} `)
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/t[hd]>\s*<t[hd][^>]*>/gi, ' | ')
    .replace(/<(br|\/p|\/h[1-6]|\/tr|\/ul|\/ol|\/table)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ''))
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

const SIZE_UNITS: Record<string, number> = { bytes: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 };

/**
 * The same list read from the public release pages (Atom feed + each release's asset list) instead
 * of the REST API: Cloudflare's shared egress addresses are refused by the anonymous API (HTTP 403),
 * the pages are not. Prereleases do not appear in the feed of this repository, so all are stable.
 */
async function fetchFromReleasePages(repository: string): Promise<CachedList> {
  const get = async (path: string) => {
    const response = await fetch(`https://github.com/${repository}${path}`, {
      signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'VISIONGO-WebWorker/1.0' },
    });
    if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status} for ${repository}${path}`);
    return response.text();
  };
  const feed = await get('/releases.atom');
  const raw: RawRelease[] = [];
  for (const entry of [...feed.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].slice(0, 10).map(m => m[1])) {
    const tag = entry.match(/\/releases\/tag\/([^"<]+)"/)?.[1];
    if (!tag || !/^[A-Za-z0-9._-]{1,64}$/.test(tag)) continue;
    const page = await get(`/releases/expanded_assets/${tag}`);
    const prefix = `/${repository}/releases/download/${tag}/`;
    const parts = page.split(`href="${prefix}`).slice(1);
    const assets: RawAsset[] = [];
    for (const part of parts) {
      const name = decodeEntities(part.slice(0, part.indexOf('"')));
      if (!name || name.includes('/') || assets.some(a => a.name === name)) continue;
      const digest = part.match(/sha256:[a-f0-9]{64}/)?.[0];
      const size = part.match(/(\d+(?:\.\d+)?)\s*(Bytes|KB|MB|GB)\b/i);
      assets.push({
        id: nameId(name), name,
        size: size ? Math.round(parseFloat(size[1]) * SIZE_UNITS[size[2].toLowerCase()]) : 0,
        digest: digest || null,
        browser_download_url: `https://github.com${prefix}${encodeURIComponent(name)}`,
      });
    }
    raw.push({
      tag_name: tag,
      name: decodeEntities(entry.match(/<title>([\s\S]*?)<\/title>/)?.[1]?.trim() || tag),
      body: notesFromHtml(entry.match(/<content[^>]*>([\s\S]*?)<\/content>/)?.[1] || ''),
      published_at: entry.match(/<updated>([^<]+)<\/updated>/)?.[1] || null,
      prerelease: false, draft: false, assets,
    });
  }
  if (!raw.length) throw new Error(`No releases found on the release pages of ${repository}`);
  return { releases: normalizeReleases(raw, repository), fetchedAt: Date.now() };
}

/** REST API first (sizes, prerelease flags); the release pages when the API refuses or fails. */
async function fetchReleaseList(env: Env, repository: string, previous?: CachedList): Promise<CachedList> {
  try {
    return await fetchFromGitHub(env, repository, previous);
  } catch (apiError) {
    const reason = apiError instanceof Error ? apiError.message : String(apiError);
    console.warn(`[GitHub] API unavailable for ${repository} (${reason}); reading the release pages`);
    return fetchFromReleasePages(repository);
  }
}

async function loadReleases(env: Env, repository: string, ttl: number, ctx?: ExecutionContext): Promise<ReleaseListResult> {
  let known = memory.get(repository);
  const shared = await readEdgeCache(env, repository);
  if (shared && (!known || shared.fetchedAt > known.fetchedAt)) {
    known = shared;
    memory.set(repository, shared);
  }
  if (known && Date.now() - known.fetchedAt < ttl) return { releases: known.releases, stale: false, fetchedAt: known.fetchedAt };
  if (known && Date.now() - (lastFailure.get(repository) || 0) < RETRY_AFTER_FAILURE_MS) {
    return { releases: known.releases, stale: true, fetchedAt: known.fetchedAt };
  }
  try {
    const fresh = await fetchReleaseList(env, repository, known);
    memory.set(repository, fresh);
    lastFailure.delete(repository);
    await writeEdgeCache(env, repository, fresh, ctx);
    return { releases: fresh.releases, stale: false, fetchedAt: fresh.fetchedAt };
  } catch (err) {
    const reason = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    console.error(`[GitHub] Release request failed for ${repository}: ${reason}`);
    lastFailure.set(repository, Date.now());
    if (known) return { releases: known.releases, stale: true, fetchedAt: known.fetchedAt };
    throw err;
  }
}

/** All published releases (prereleases included), from cache when fresh. Throws only when no copy exists. */
export async function getVisionAgentReleases(env: Env, ctx?: ExecutionContext): Promise<ReleaseListResult> {
  const repository = releasesRepository(env);
  const ttl = releaseCacheTtlMs(env);
  const cached = memory.get(repository);
  if (cached && Date.now() - cached.fetchedAt < ttl) return { releases: cached.releases, stale: false, fetchedAt: cached.fetchedAt };
  // Concurrent requests in one isolate share a single GitHub call.
  let pending = inflight.get(repository);
  if (!pending) {
    pending = loadReleases(env, repository, ttl, ctx).finally(() => inflight.delete(repository));
    inflight.set(repository, pending);
    // Other requests wait on this call: keep it running if the request that started it goes away.
    if (typeof ctx?.waitUntil === 'function') ctx.waitUntil(pending.catch(() => undefined));
  }
  return pending;
}

/** The asset with this id and the release it belongs to, from the cached list. */
export function findAsset(releases: ProductRelease[], assetId: string): { release: ProductRelease; asset: ReleaseAsset } | null {
  for (const release of releases) {
    const asset = release.assets.find(item => item.id === assetId);
    if (asset) return { release, asset };
  }
  return null;
}
