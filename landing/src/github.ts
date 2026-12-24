import snapshot from './data/releases-snapshot.json';

export const REPO = 'https://github.com/lahkiri/vara';
export const API_REPO = 'https://api.github.com/repos/lahkiri/vara';
export const RAW_MAIN = 'https://raw.githubusercontent.com/lahkiri/vara/main';

export interface GhAsset {
  name: string;
  size: number;
  browser_download_url: string;
  download_count?: number;
  digest?: string | null;
}

export interface GhRelease {
  tag_name: string;
  name: string | null;
  prerelease: boolean;
  draft?: boolean;
  published_at: string;
  html_url: string;
  body: string;
  zipball_url?: string;
  tarball_url?: string;
  assets: GhAsset[];
}

export type ReleaseSource = 'live' | 'snapshot';
export interface ReleasesResult {
  releases: GhRelease[];
  source: ReleaseSource;
  note?: string;
  fetchedAt: Date;
}

const SNAP = (snapshot as unknown as GhRelease[]).filter((r) => !r.draft);

export function getSnapshotReleases(): GhRelease[] {
  return SNAP;
}

export async function fetchReleases(): Promise<ReleasesResult> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(`${API_REPO}/releases?per_page=20`, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(res.status === 403 || res.status === 429 ? 'rate-limit' : `http-${res.status}`);
    }
    const data = (await res.json()) as GhRelease[];
    const clean = data.filter((r) => !r.draft);
    if (!clean.length) throw new Error('empty');
    return { releases: clean, source: 'live', fetchedAt: new Date() };
  } catch (err) {
    const note = err instanceof Error ? err.message : 'offline';
    return { releases: SNAP, source: 'snapshot', note, fetchedAt: new Date() };
  } finally {
    window.clearTimeout(timer);
  }
}

export type OsKey = 'windows' | 'macos' | 'linux' | 'android';

export function detectOs(): OsKey {
  if (typeof navigator === 'undefined') return 'windows';
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'android';
  if (/Win/i.test(ua)) return 'windows';
  if (/Mac|iPhone|iPad/i.test(ua)) return 'macos';
  if (/Linux/i.test(ua)) return 'linux';
  return 'windows';
}

export function findAsset(r: GhRelease | undefined, kind: OsKey | 'sha256' | 'mjs'): GhAsset | undefined {
  if (!r) return undefined;
  const by = (fn: (n: string) => boolean) => r.assets.find((a) => fn(a.name.toLowerCase()));
  switch (kind) {
    case 'windows':
      return by((n) => n === 'vara-win-x64.zip') || by((n) => n.includes('win') && n.endsWith('.zip'));
    case 'macos':
      return by((n) => n.includes('macos-arm64') && n.endsWith('.tar.gz')) || by((n) => n.includes('macos') && n.endsWith('.tar.gz'));
    case 'linux':
      return by((n) => n.includes('linux-x64') && n.endsWith('.tar.gz')) || by((n) => n.includes('linux') && n.endsWith('.tar.gz'));
    case 'android':
      return by((n) => n.startsWith('vara-mobile') && n.endsWith('.apk')) || by((n) => n.endsWith('.apk'));
    case 'sha256':
      return by((n) => n === 'sha256sums.txt') || by((n) => n.includes('sha256'));
    case 'mjs':
      return by((n) => n === 'vara.mjs');
  }
}

/**
 * The checksum command shown for each system. Every branch keeps the check's own exit status:
 * a corrupt download must fail the command, never be masked by a trailing fallback.
 */
export function verifyCommand(os: OsKey): string {
  switch (os) {
    case 'windows':
      return 'Get-FileHash .\\vara-win-x64.zip -Algorithm SHA256';
    case 'macos':
      // macOS shasum has no --ignore-missing, so pick the archive's own line and check it.
      return "grep ' vara-macos-arm64.tar.gz$' SHA256SUMS.txt | shasum -a 256 -c -";
    case 'linux':
      return 'sha256sum --ignore-missing -c SHA256SUMS.txt';
    case 'android':
      return '';
  }
}

export function formatSize(bytes: number, lang: 'en' | 'ar'): string {
  const mb = bytes / (1024 * 1024);
  const val = mb >= 1 ? mb.toFixed(1) : (bytes / 1024).toFixed(0);
  return lang === 'ar' ? `${val} ${mb >= 1 ? 'م.ب' : 'ك.ب'}` : `${val} ${mb >= 1 ? 'MB' : 'KB'}`;
}

export const INSTALL_SH = 'curl -fsSL https://raw.githubusercontent.com/lahkiri/vara/main/install.sh | sh';
export const INSTALL_PS1 = 'irm https://raw.githubusercontent.com/lahkiri/vara/main/install.ps1 | iex';

const ROOT_DOCS: Record<string, string> = {
  'SECURITY.md': 'SECURITY.md',
  'CONTRIBUTING.md': 'CONTRIBUTING.md',
  'CHANGELOG.md': 'CHANGELOG.md',
};

export function docUrl(path: string, lang: 'en' | 'ar'): string {
  const clean = path.replace(/^(docs\/(ar\/)?)/, '');
  const rootFile = ROOT_DOCS[clean];
  if (rootFile) {
    if (lang === 'ar' && clean !== 'CHANGELOG.md') return `${REPO}/blob/main/docs/ar/${rootFile}`;
    return `${REPO}/blob/main/${clean === 'CHANGELOG.md' && lang === 'ar' ? 'CHANGELOG.ar.md' : rootFile}`;
  }
  return `${REPO}/blob/main/docs/${lang === 'ar' ? 'ar/' : ''}${clean}`;
}

export function securityUrl(lang: 'en' | 'ar'): string {
  return lang === 'ar' ? `${REPO}/blob/main/docs/ar/SECURITY.md` : `${REPO}/blob/main/SECURITY.md`;
}
