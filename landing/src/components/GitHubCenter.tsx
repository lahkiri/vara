import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Copy, Lang } from '../i18n';
import {
  type GhRelease,
  type OsKey,
  type ReleaseSource,
  INSTALL_PS1,
  INSTALL_SH,
  RAW_MAIN,
  REPO,
  detectOs,
  fetchReleases,
  getSnapshotReleases,
  findAsset,
  formatSize,
  verifyCommand,
} from '../github';
import { copyText, fmtDate } from '../utils';
import { ArrowUpRight, CheckIcon, Chevron, CopyIcon, DownloadIcon, GitHubIcon, OsLogo } from './Icons';

type Channel = 'stable' | 'beta';
type CmdTab = 'script' | 'verify' | 'run';
type Filter = 'all' | 'stable' | 'beta';

interface Props {
  lang: Lang;
  dl: Copy['download'];
  rel: Copy['releases'];
}

const OS_LIST: OsKey[] = ['windows', 'macos', 'linux', 'android'];

function renderInline(text: string) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((p, i) => {
    if (p.startsWith('`') && p.endsWith('`')) {
      return <code key={i} dir="ltr" className="mono inline-code">{p.slice(1, -1)}</code>;
    }
    if (p.startsWith('**') && p.endsWith('**')) {
      return <strong key={i}>{p.slice(2, -2)}</strong>;
    }
    return <span key={i}>{p}</span>;
  });
}

function ReleaseNotes({ body }: { body: string }) {
  const lines = body.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 40);
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = (key: string) => {
    if (list.length) {
      blocks.push(<ul key={key} className="notes-list">{list.map((item, i) => <li key={i}>{renderInline(item)}</li>)}</ul>);
      list = [];
    }
  };
  lines.forEach((line, i) => {
    const t = line.trim();
    if (/^[-*]\s+/.test(t)) {
      list.push(t.replace(/^[-*]\s+/, ''));
      return;
    }
    flush(`ul-${i}`);
    if (/^#{1,4}\s+/.test(t)) {
      blocks.push(<h4 key={i} className="notes-h">{t.replace(/^#{1,4}\s+/, '')}</h4>);
    } else {
      blocks.push(<p key={i} className="notes-p">{renderInline(t)}</p>);
    }
  });
  flush('ul-end');
  return <div className="release-notes" dir="ltr">{blocks}</div>;
}

export default function GitHubCenter({ lang, dl, rel }: Props) {
  const [releases, setReleases] = useState<GhRelease[]>(() => getSnapshotReleases());
  const [source, setSource] = useState<ReleaseSource>('snapshot');
  const [loading, setLoading] = useState(true);
  const [channel, setChannel] = useState<Channel>('stable');
  const [os, setOs] = useState<OsKey>(() => detectOs());
  const [activeTag, setActiveTag] = useState<string | null>(() => (getSnapshotReleases().find((r) => !r.prerelease) ?? getSnapshotReleases()[0])?.tag_name ?? null);
  const [cmdTab, setCmdTab] = useState<CmdTab>('script');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [showCount, setShowCount] = useState(5);
  const [openNotes, setOpenNotes] = useState<Record<string, boolean>>({});
  /** True once the visitor picks a version or channel by hand, so a live fetch stops moving it. */
  const manualPick = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await fetchReleases();
    setReleases(result.releases);
    setSource(result.source);
    setLoading(false);
    return result;
  }, []);

  useEffect(() => {
    let alive = true;
    load().then((res) => {
      if (!alive) return;
      const stable = res.releases.find((r) => !r.prerelease) ?? res.releases[0];
      if (stable && !manualPick.current) setActiveTag(stable.tag_name);
    });
    return () => { alive = false; };
  }, [load]);

  const stableRel = useMemo(() => releases.find((r) => !r.prerelease) ?? releases[0], [releases]);
  const betaRel = useMemo(() => releases.find((r) => r.prerelease), [releases]);

  const current: GhRelease | undefined =
    releases.find((r) => r.tag_name === activeTag) ??
    (channel === 'beta' ? betaRel : stableRel) ??
    releases[0];

  const pickChannel = (ch: Channel) => {
    manualPick.current = true;
    setChannel(ch);
    const target = ch === 'beta' ? (betaRel ?? stableRel) : (stableRel ?? releases[0]);
    if (target) setActiveTag(target.tag_name);
  };

  const copyWithFeedback = async (key: string, text: string) => {
    await copyText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1800);
  };

  // Only files the selected release really carries: a release without one for this system shows no link.
  const assetFor = (r: GhRelease | undefined, key: OsKey) => findAsset(r, key);

  const osAsset = assetFor(current, os);
  const shaAsset = current ? findAsset(current, 'sha256') : undefined;

  const scriptCmd = os === 'windows' ? INSTALL_PS1 : INSTALL_SH;
  const verifyCmd = verifyCommand(os);
  const runCmd = 'vara ui\n# or in the terminal:\nvara';

  const activeCmd = os === 'android'
    ? osAsset?.browser_download_url ?? ''
    : cmdTab === 'script' ? scriptCmd : cmdTab === 'verify' ? verifyCmd : runCmd;

  const filteredReleases = useMemo(() => {
    const q = query.trim().toLowerCase();
    return releases.filter((r) => {
      if (filter === 'stable' && r.prerelease) return false;
      if (filter === 'beta' && !r.prerelease) return false;
      if (!q) return true;
      return r.tag_name.toLowerCase().includes(q) || (r.name ?? '').toLowerCase().includes(q) || r.body.toLowerCase().includes(q);
    });
  }, [releases, filter, query]);

  const visibleReleases = filteredReleases.slice(0, showCount);

  return (
    <>
      <section id="download" className="gh-section">
        <div className="dl-header gh-head">
          <div>
            <h2>{dl.heading}</h2>
            <p className="lead">{dl.sub}</p>
          </div>
          <div className="dl-status">
            <span className={`live-pill ${loading ? 'is-loading' : source === 'live' ? 'is-live' : 'is-snap'}`}>
              <i className="dot" />
              {loading ? dl.loading : source === 'live' ? dl.liveBadge : dl.cachedBadge}
            </span>
            {source !== 'live' && !loading && (
              <button type="button" className="btn btn-ghost btn-xs" onClick={load}>{dl.retry}</button>
            )}
          </div>
        </div>

        {releases.length > 0 && current && (
          <div className="dl-box">
            {/* Controls bar */}
            <div className="dl-controls">
              <div className="dl-channel-group">
                <span className="mono label-muted">{dl.channelLabel}</span>
                <div className="channel-tabs" role="tablist" aria-label={dl.channelLabel}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={channel === 'stable'}
                    className={channel === 'stable' ? 'active' : ''}
                    onClick={() => pickChannel('stable')}
                  >
                    <span className="badge-dot ok" />{dl.stable}
                    {stableRel && <code className="mono tab-ver">{stableRel.tag_name}</code>}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={channel === 'beta'}
                    className={channel === 'beta' ? 'active' : ''}
                    onClick={() => pickChannel('beta')}
                  >
                    <span className="badge-dot warn" />{dl.beta}
                    {betaRel && <code className="mono tab-ver">{betaRel.tag_name}</code>}
                  </button>
                </div>
              </div>

              <label className="ver-select-label">
                <span className="mono label-muted">{dl.versionLabel}</span>
                <select
                  value={current.tag_name}
                  onChange={(e) => {
                    const tag = e.target.value;
                    manualPick.current = true;
                    setActiveTag(tag);
                    const r = releases.find((x) => x.tag_name === tag);
                    setChannel(r?.prerelease ? 'beta' : 'stable');
                  }}
                  className="ver-select mono"
                >
                  {releases.map((r) => (
                    <option key={r.tag_name} value={r.tag_name}>
                      {r.tag_name} {r.prerelease ? (lang === 'ar' ? '· بيتا' : '· beta') : (lang === 'ar' ? '· مستقر' : '· stable')}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* OS tabs */}
            <div className="os-tabs" role="tablist" aria-label={dl.osLabel}>
              {OS_LIST.map((key) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={os === key}
                  className={`os-tab${os === key ? ' active' : ''}`}
                  onClick={() => setOs(key)}
                >
                  <OsLogo os={key} size={22} />
                  <span>{dl.tabs[key]}</span>
                  {os === key && <span className="os-active-bar" />}
                </button>
              ))}
            </div>

            {/* OS download + command panels */}
            <div className="dl-body">
              <div className="dl-primary">
                <div className="os-summary">
                  <div className="os-big-icon"><OsLogo os={os} size={36} /></div>
                  <div>
                    <h3>{dl.osSub[os]}</h3>
                    {osAsset ? (
                      <p className="mono asset-name" title={osAsset.name} dir="ltr">{osAsset.name}</p>
                    ) : (
                      <p className="mono asset-name" dir="ltr">{dl.notInRelease}</p>
                    )}
                  </div>
                </div>

                {osAsset && osAsset.size > 0 && (
                  <div className="meta-line mono">
                    <span>{formatSize(osAsset.size, lang)}</span>
                    <span>·</span>
                    <bdi dir="ltr">{current.tag_name}</bdi>
                    <span>·</span>
                    <span>{fmtDate(current.published_at, lang)}</span>
                  </div>
                )}

                <div className="dl-actions">
                  {osAsset ? (
                    <a className="btn btn-light btn-lg" href={osAsset.browser_download_url} download>
                      <DownloadIcon />
                      {dl.downloadBtn}
                      <Chevron />
                    </a>
                  ) : (
                    <span className="btn btn-light btn-lg is-disabled" aria-disabled="true">
                      <DownloadIcon />
                      {dl.notInRelease}
                    </span>
                  )}
                  <a className="btn btn-glass" href={current.html_url} target="_blank" rel="noopener noreferrer">
                    <GitHubIcon />
                    {dl.releasePage}
                    <ArrowUpRight />
                  </a>
                </div>

                {!osAsset && <p className="android-note">{dl.noAssetNote}</p>}

                <div className="secondary-links">
                  {shaAsset && (
                    <a href={shaAsset.browser_download_url} target="_blank" rel="noopener noreferrer" dir="ltr" className="mono">
                      SHA256SUMS.txt ↓
                    </a>
                  )}
                  {current.zipball_url && (
                    <a href={current.zipball_url} target="_blank" rel="noopener noreferrer" dir="ltr" className="mono">
                      {dl.sourceZip} ↓
                    </a>
                  )}
                  {os === 'windows' || os === 'macos' || os === 'linux' ? (
                    <a href={`${RAW_MAIN}/install.${os === 'windows' ? 'ps1' : 'sh'}`} target="_blank" rel="noopener noreferrer">
                      {dl.inspectInstaller} ↗
                    </a>
                  ) : null}
                </div>

                {os === 'android' && <p className="android-note">{dl.androidNote}</p>}
              </div>

              <div className="dl-terminal">
                <div className="term-tabs">
                  <div className="term-tab-group" role="tablist" aria-label="Commands">
                    {(['script', 'verify', 'run'] as CmdTab[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        role="tab"
                        aria-selected={cmdTab === t}
                        className={cmdTab === t ? 'active' : ''}
                        onClick={() => setCmdTab(t)}
                      >
                        {dl.commandTabs[t]}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className={`copy-btn${copiedKey === activeCmd && activeCmd ? ' done' : ''}`}
                    onClick={() => activeCmd && copyWithFeedback(activeCmd, activeCmd)}
                    disabled={!activeCmd}
                    aria-label={dl.copy}
                  >
                    {copiedKey === activeCmd && activeCmd ? <CheckIcon /> : <CopyIcon />}
                    <span>{copiedKey === activeCmd && activeCmd ? dl.copied : dl.copy}</span>
                  </button>
                </div>

                <div className="term-screen" dir="ltr">
                  {os === 'android' ? (
                    <div className="android-steps">
                      <p><span className="t-dim">01</span> {lang === 'ar' ? 'نزّل ملف APK باستخدام زر التنزيل المقابل على هاتفك.' : 'Download the .apk using the download button on your phone.'}</p>
                      <p><span className="t-dim">02</span> {lang === 'ar' ? 'افتح الملف واسمح بالتثبيت من هذا المصدر عندما يطلب أندرويد.' : 'Open the file and allow this source when Android asks.'}</p>
                      <p><span className="t-dim">03</span> {lang === 'ar' ? 'التطبيق يحدّث نفسه لاحقًا من داخل الإعدادات.' : 'Afterwards the app updates itself from Settings.'}</p>
                      {osAsset && (
                        <a href={osAsset.browser_download_url} className="apk-link mono">{osAsset.name} ↓</a>
                      )}
                    </div>
                  ) : (
                    <pre className="mono code-pre"><code>
                      {activeCmd.split('\n').map((line, idx) => (
                        <div key={idx} className="code-line">
                          <span className="prompt">$</span>
                          <span className={line.startsWith('#') ? 't-comment' : ''}>{line}</span>
                        </div>
                      ))}
                    </code></pre>
                  )}
                </div>

                <div className="term-foot">
                  <span className="mono t-dim">{os === 'windows' ? 'PowerShell' : os === 'android' ? 'Android' : 'sh'}</span>
                  <span>{os === 'android' ? '' : dl.inspectInstaller}</span>
                </div>
              </div>
            </div>

            <div className="after-steps">
              <div className="after-cell after-title-cell"><strong>{dl.afterTitle}</strong></div>
              <div className="after-cell"><span className="after-num mono">01</span>{dl.after1}</div>
              <div className="after-cell"><span className="after-num mono">02</span>{dl.after2}</div>
              <div className="after-cell"><span className="after-num mono">03</span>{dl.after3}</div>
            </div>
          </div>
        )}

        <div className="extra-rows">
          {dl.extra.map((item) => (
            <a key={item.title} className="extra-row" href={item.href} target="_blank" rel="noopener noreferrer">
              <div className="extra-row-title">
                <h3>{item.title}</h3>
                <ArrowUpRight />
              </div>
              <p>{item.desc}</p>
              <span className="mono">{item.action}</span>
            </a>
          ))}
        </div>
      </section>

      <section id="releases" className="gh-section releases-section">
        <div className="rel-header gh-head">
          <div>
            <h2>{rel.heading}</h2>
            <p className="lead">{rel.sub}</p>
          </div>
          <div className="rel-top-links">
            <a className="btn btn-light" href={`${REPO}/releases`} target="_blank" rel="noopener noreferrer">
              <GitHubIcon />{rel.viewAll}<ArrowUpRight />
            </a>
            <a className="text-link mono" href={`${REPO}/releases.atom`} target="_blank" rel="noopener noreferrer">
              {rel.atom}<ArrowUpRight />
            </a>
          </div>
        </div>

        <div className="rel-toolbar">
          <div className="filter-tabs" role="group" aria-label="Filter releases">
            {(['all', 'stable', 'beta'] as Filter[]).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                className={filter === f ? 'active' : ''}
                onClick={() => { setFilter(f); setShowCount(5); }}
              >
                {rel[f]}
              </button>
            ))}
          </div>
          <input
            type="search"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setShowCount(5); }}
            placeholder={rel.searchPlaceholder}
            className="rel-search"
            aria-label={rel.searchPlaceholder}
          />
        </div>

        <div className="rel-count mono">
          {rel.showing.replace('{n}', String(visibleReleases.length)).replace('{total}', String(filteredReleases.length))}
        </div>

        {visibleReleases.length === 0 ? (
          <div className="rel-empty">{rel.empty}</div>
        ) : (
          <div className="rel-list">
            {visibleReleases.map((r) => {
              const isOpen = !!openNotes[r.tag_name];
              return (
                <article key={r.tag_name} className="rel-row">
                  <div className="rel-row-top">
                    <div className="rel-tag-block">
                      <div className="rel-badges">
                        <span className={`rel-badge ${r.prerelease ? 'is-beta' : 'is-stable'}`}>
                          <i className="dot" />{r.prerelease ? rel.betaBadge : rel.stableBadge}
                        </span>
                        <span className="mono rel-date">{fmtDate(r.published_at, lang)}</span>
                      </div>
                      <h3 className="mono rel-tag" dir="ltr">{r.tag_name}</h3>
                      {r.name && <p className="rel-title" dir="ltr">{r.name}</p>}
                    </div>

                    <div className="rel-row-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        aria-expanded={isOpen}
                        onClick={() => setOpenNotes((s) => ({ ...s, [r.tag_name]: !s[r.tag_name] }))}
                      >
                        {isOpen ? rel.notesHide : rel.notesShow}
                        <span className={`chev-inline${isOpen ? ' up' : ''}`}>⌄</span>
                      </button>
                      <a className="btn btn-glass btn-sm" href={r.html_url} target="_blank" rel="noopener noreferrer">
                        <GitHubIcon />{rel.github}<ArrowUpRight />
                      </a>
                    </div>
                  </div>

                  <div className="asset-chips" aria-label={rel.downloadsLabel}>
                    {OS_LIST.map((key) => {
                      const a = assetFor(r, key);
                      if (!a) return null;
                      const short = key === 'windows' ? 'Windows' : key === 'macos' ? 'macOS' : key === 'linux' ? 'Linux' : 'APK';
                      return (
                        <a key={key} className="asset-chip mono" href={a.browser_download_url} title={a.name} dir="ltr">
                          <OsLogo os={key} size={14} />
                          <span>{short}</span>
                          {a.size > 0 && <small>{formatSize(a.size, lang)}</small>}
                        </a>
                      );
                    })}
                    {findAsset(r, 'sha256') && (
                      <a className="asset-chip mono sha-chip" href={findAsset(r, 'sha256')!.browser_download_url} dir="ltr">
                        SHA256SUMS.txt
                      </a>
                    )}
                  </div>

                  {isOpen && (
                    <div className="notes-wrap">
                      {r.body.trim() ? <ReleaseNotes body={r.body} /> : <p className="rel-title">See full notes on GitHub.</p>}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}

        {showCount < filteredReleases.length && (
          <div className="rel-more-wrap">
            <button type="button" className="btn btn-glass btn-lg" onClick={() => setShowCount((c) => c + 5)}>
              {rel.loadMore}
            </button>
          </div>
        )}

        <div className="channel-note">
          <strong>{rel.channelTitle}</strong>
          <p>{rel.channelBody}</p>
        </div>
      </section>
    </>
  );
}
