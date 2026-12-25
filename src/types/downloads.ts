/**
 * Frontend types for software releases and downloads.
 */

/**
 * Product slug of /downloads/:product/:version links. Since 6.2 everything ships as one
 * VisionAgent package; the earlier per-product slugs still open the same page.
 */
export type DownloadableProduct = 'visionagent' | 'visionstudio' | 'visionruntime' | 'visionedge';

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
  checksumUrl?: string;
  /** Counting redirect to browserUrl. */
  downloadUrl: string;
  browserUrl: string;
}

export interface ProductRelease {
  product: 'visionagent';
  version: string;
  name: string;
  publishedAt: string;
  description: string;
  prerelease: boolean;
  assets: ReleaseAsset[];
}

export interface ReleasesApiResponse {
  success: boolean;
  releases: ProductRelease[];
  stale?: boolean;
  updatedAt: string;
}
