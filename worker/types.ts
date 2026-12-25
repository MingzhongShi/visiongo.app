/**
 * Server-side types and provider interfaces for Cloudflare Worker.
 */

/** Product of the download page: since 6.2 Studio, Runtime and Edge ship as one VisionAgent package. */
export type SupportedProduct = 'visionagent';

/**
 * Product names accepted in /api/releases/:product and /api/download/:product/:assetId:
 * visionagent and the three names of the earlier per-product page (old links still work).
 */
export const SUPPORTED_DOWNLOAD_PRODUCTS: readonly string[] = ['visionagent', 'visionstudio', 'visionruntime', 'visionedge'] as const;

export function isValidProduct(product: string): boolean {
  return SUPPORTED_DOWNLOAD_PRODUCTS.includes(product.toLowerCase());
}

export type PlatformType = 'windows' | 'linux' | 'macos' | 'generic';
export type ArchitectureType = 'x64' | 'arm64' | 'universal' | 'unknown';
/** package: VisionAgent installer/archive; inference: optional GPU inference runtime; other: anything else. */
export type AssetKind = 'package' | 'inference' | 'other';
export type PackageVariant = 'cpu' | 'gpu';

export interface ReleaseAsset {
  id: string;
  name: string;
  size: number;
  contentType: string;
  platform: PlatformType;
  arch: ArchitectureType;
  kind: AssetKind;
  variant?: PackageVariant;
  digest?: string;
  /** Public URL of the .sha256 sidecar, when the release has one. */
  checksumUrl?: string;
  /** Counting redirect /api/download/visionagent/:id (302 to browserUrl). */
  downloadUrl: string;
  /** Public GitHub download URL of the asset. */
  browserUrl: string;
}

export interface ProductRelease {
  product: SupportedProduct;
  version: string; // e.g. "v6.2.0"
  name: string;
  publishedAt: string;
  description: string;
  prerelease: boolean;
  assets: ReleaseAsset[];
}

export interface AnalyticsDataPoint {
  blobs?: string[];
  doubles?: number[];
  indexes?: string[];
}

export interface AnalyticsEngineDataset {
  writeDataPoint(point: AnalyticsDataPoint): void;
}

/** Wire shape of SDK IdentityTenantSummary (SDK/schemas/identity.json). */
export interface TenantSummary {
  tenant_id: string;
  name: string;
  type: 'personal' | 'enterprise';
  role: 'member' | 'org_admin';
}

export interface User {
  id: string;
  /** Personal organization of the user. */
  tenantId: string;
  /** Platform-wide role; roles inside an organization live in organization_members. */
  role: 'super_admin' | 'org_admin' | 'member';
  googleSub?: string;
  githubId?: string;
  authProvider?: 'google' | 'github' | 'email';
  email: string;
  displayName?: string;
  avatarUrl?: string;
  createdAt: string;
  lastLoginAt: string;
  /** Incremented when the password is reset; sessions of an older version are void. */
  sessionVersion?: number;
}

export interface UserDownloadRecord {
  id: string;
  userId: string;
  /** visionagent; rows written before 6.2 hold visionstudio, visionruntime or visionedge. */
  product: string;
  version: string;
  assetName: string;
  downloadedAt: string;
}

export interface Env {
  RELEASE_ALLOWED_HOSTS?: string;
  RELEASE_PUBLISH_SECRET?: string;
  ASSETS: {
    fetch: (request: Request) => Promise<Response>;
  };
  DB?: D1Database;
  /** Canonical origin of this edition, e.g. https://visiongo.app; unset in tests and local development. */
  PUBLIC_ORIGIN?: string;
  /**
   * VisionCloud origin this edition's desktop clients should use (identity 3
   * cloud_base_url), e.g. https://api.visiongo.com.cn; unset: the token
   * response names none and clients keep their configured address.
   */
  CLOUD_BASE_URL?: string;
  /** Language for visitors without a saved choice; the China edition sets 'zh'. Defaults to English. */
  DEFAULT_LOCALE?: string;
  DOWNLOADS_ANALYTICS?: AnalyticsEngineDataset;
  DOWNLOAD_ANALYTICS_SECRET?: string;
  /** Optional; only raises the GitHub API rate limit. The releases repository is public. */
  GITHUB_RELEASE_TOKEN?: string;
  /** Public GitHub repository (owner/repo) of official releases; default MingzhongShi/VisionAgent-Releases. */
  RELEASES_REPO?: string;
  CONTACT_EMAIL_TO?: string;
  /** Seconds the release list is cached (default 600, clamped to 60..86400). */
  DOWNLOADS_CACHE_TTL_SEC?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  RESEND_API_KEY?: string;
  SESSION_SECRET?: string;
  DESKTOP_TOKEN_PRIVATE_KEY?: string;
  DESKTOP_TOKEN_KEY_ID?: string;
  DESKTOP_TOKEN_ISSUER?: string;
  /**
   * Earlier signing keys still trusted during a rotation, published at
   * /.well-known/jwks.json beside the current one: a JSON array of RSA public
   * JWKs, each with its kid ({"kty":"RSA","kid":"...","n":"...","e":"AQAB"}).
   */
  DESKTOP_TOKEN_PUBLIC_KEYS?: string;
  /**
   * Comma-separated web pages (exact URLs) that /auth/desktop may send an
   * authorization code to, besides the VisionStudio loopback callback; e.g.
   * the VisionCloud admin and organization panels of this edition.
   */
  PORTAL_REDIRECT_URIS?: string;
  /**
   * VisionCloud of this edition (https base URL), read for organization credits,
   * ledger and usage (SDK credits contract). Empty: the edition has no VisionCloud.
   */
  CLOUD_API_URL?: string;
  /** Sign-in methods of this edition, comma-separated: email, google, github. Unset: all. */
  AUTH_METHODS?: string;
  /** Sender of verification emails, e.g. "VISIONGO <no-reply@visiongo.com.cn>". Unset: no-reply@ the edition's host. */
  EMAIL_FROM?: string;
}
