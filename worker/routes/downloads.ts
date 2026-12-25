import { Env, isValidProduct } from '../types';
import { findAsset, getVisionAgentReleases, releasesRepository } from '../github';
import { recordDownloadAnalytics } from '../analytics';
import { getSessionUser, getUserDownloadHistory, recordUserDownloadHistory } from '../auth';
import { json } from '../reliability';

const RELEASE_CACHE = 'public, max-age=300, s-maxage=600';
const STALE_RELEASE_CACHE = 'public, max-age=60';

/**
 * GET /api/releases and /api/releases/:product: VisionAgent releases of the download page.
 * :product is visionagent or one of the earlier per-product names, which all answer the
 * same combined list. Prereleases only with ?includePrereleases=true.
 */
async function releaseListing(env: Env, url: URL, ctx: ExecutionContext): Promise<Response | null> {
  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length < 2 || segments.length > 3) return null;
  if (segments.length === 3 && !isValidProduct(segments[2])) {
    return json({ error: `Invalid product: '${segments[2]}'. Use visionagent.` }, 400);
  }
  const includePrereleases = url.searchParams.get('includePrereleases') === 'true';
  try {
    const list = await getVisionAgentReleases(env, ctx);
    const releases = includePrereleases ? list.releases : list.releases.filter(release => !release.prerelease);
    return Response.json({
      success: true,
      product: 'visionagent',
      repository: releasesRepository(env),
      releases,
      stale: list.stale,
      updatedAt: new Date(list.fetchedAt).toISOString(),
    }, { headers: { 'Cache-Control': list.stale ? STALE_RELEASE_CACHE : RELEASE_CACHE } });
  } catch {
    // The visitor sees a generic message; github.ts logged why (GitHub status, timeout).
    return Response.json({ success: false, product: 'visionagent', releases: [], error: 'Release service unavailable. Please retry.' },
                         { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}

/**
 * GET /api/download/:product/:assetId: records the download and redirects (302) to the
 * asset's public GitHub URL. The id must belong to the cached release list, so no GitHub
 * call is made per click and arbitrary ids cannot be used to probe GitHub.
 */
async function downloadAsset(request: Request, env: Env, url: URL, ctx: ExecutionContext): Promise<Response> {
  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length !== 4) return json({ error: 'Invalid download endpoint format. Expected /api/download/:product/:assetId' }, 400);
  if (!isValidProduct(segments[2])) return json({ error: 'Invalid download product' }, 400);
  const assetId = segments[3];
  if (!/^\d{1,20}$/.test(assetId)) return json({ error: 'Invalid asset ID' }, 400);

  let releases;
  try {
    releases = (await getVisionAgentReleases(env, ctx)).releases;
  } catch {
    return json({ error: 'Release service unavailable. Please retry.', code: 'UNAVAILABLE' }, 503);
  }
  const match = findAsset(releases, assetId);
  if (!match) {
    recordDownloadAnalytics(env, request, {
      product: 'visionagent', version: 'unknown', assetName: `asset-${assetId}`, statusCode: 404, status: 'not_found',
    }, ctx);
    return json({ error: 'Release asset not found.', code: 'NOT_FOUND' }, 404);
  }

  const { release, asset } = match;
  const session = await getSessionUser(env, request.headers.get('Cookie')).catch(() => null);
  if (session) {
    const recorded = recordUserDownloadHistory(env, session.id, 'visionagent', release.version, asset.name);
    if (typeof ctx?.waitUntil === 'function') ctx.waitUntil(recorded);
  }
  // Privacy-preserving analytics: HMAC hash, no raw IP.
  recordDownloadAnalytics(env, request, {
    product: 'visionagent', version: release.version, assetName: asset.name, platform: asset.platform,
    arch: asset.arch, assetSize: asset.size, statusCode: 302, status: 'success',
  }, ctx);

  return new Response(null, { status: 302, headers: { Location: asset.browserUrl, 'Cache-Control': 'no-store' } });
}

/** VisionAgent release listing, the counting download redirect and the signed-in user's download history. */
export async function handleDownloadApi(request: Request, env: Env, url: URL, ctx: ExecutionContext): Promise<Response | null> {
  if (request.method !== 'GET') return null;
  if (url.pathname === '/api/releases' || url.pathname.startsWith('/api/releases/')) return releaseListing(env, url, ctx);
  if (url.pathname.startsWith('/api/download/')) return downloadAsset(request, env, url, ctx);
  if (url.pathname === '/api/user/downloads') {
    const user = await getSessionUser(env, request.headers.get('Cookie'));
    if (!user) return json({ error: 'Unauthorized' }, 401);
    return json({ success: true, downloads: await getUserDownloadHistory(env, user.id) });
  }
  return null;
}
