import { useEffect, useMemo, useState } from 'react';
import { COPY, type Lang } from './i18n';
import { INSTALL_PS1, INSTALL_SH, REPO, detectOs, docUrl, securityUrl } from './github';
import { asset, copyText } from './utils';
import { ArrowUpRight, CheckIcon, Chevron, CloseIcon, CopyIcon, GitHubIcon, MenuIcon } from './components/Icons';
import GitHubCenter from './components/GitHubCenter';
import ProofLedger from './components/ProofLedger';
import MotionRoot from './motion/MotionRoot';
import Capabilities from './components/Capabilities';
import FaqList from './components/FaqList';

function getInitialLang(): Lang {
  try {
    const p = new URLSearchParams(window.location.search).get('lang');
    if (p === 'ar' || p === 'en') return p;
    const saved = localStorage.getItem('vara-lang');
    if (saved === 'ar' || saved === 'en') return saved;
  } catch {
    // ignore storage access errors
  }
  return 'en';
}

const ADV_ART = ['adv-1.webp', 'adv-2.webp', 'adv-3.webp', 'adv-4.webp', 'adv-5.webp'];
const ADV_DOCS = ['ARCHITECTURE.md', 'REFERENCE.md', 'SECURITY.md', 'AUTOMATION.md', 'MOBILE.md'];

type LightboxState =
  | { kind: 'image'; src: string; alt: string; title: string }
  | { kind: 'video'; src: string; poster: string; title: string }
  | null;

function RulerBand() {
  return (
    <div className="ruler-band" aria-hidden="true">
      <div className="ruler-ticks" />
    </div>
  );
}

function ProviderGlyph({ index }: { index: number }) {
  const common = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true as const };
  const glyphs = [
    // Anthropic-style clean radial mark
    <><path key="a1" d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9" /><path key="a2" d="M12 3l3.2 4.5M12 3 8.8 7.5" /></>,
    // OpenAI-style blossom ring
    <><circle key="o1" cx="12" cy="12" r="8.5" /><circle key="o2" cx="12" cy="12" r="3.6" /><path key="o3" d="M12 3.5v4.9M19.4 7.7l-4.3 2.5M19.4 16.3l-4.3-2.5M12 20.5v-4.9M4.6 16.3l4.3-2.5M4.6 7.7l4.3 2.5" /></>,
    // Gemini-style four-point star
    <path key="g1" d="M12 2.5c.8 5.2 4.3 8.7 9.5 9.5-5.2.8-8.7 4.3-9.5 9.5-.8-5.2-4.3-8.7-9.5-9.5 5.2-.8 8.7-4.3 9.5-9.5Z" />,
    // DeepSeek-style droplet/wave
    <><path key="d1" d="M20 5.5c-5.5 0-12 3-13.8 8.2-1.2 3.4 1.4 5.8 4.8 5.8 5.2 0 8.6-5.4 9-14Z" /><circle key="d2" cx="14.5" cy="11" r="1" fill="currentColor" /></>,
    // OpenRouter-style split arrows
    <><path key="r1" d="M4 7h6l8 10h3M17 17h4v-4" /><path key="r2" d="M4 17h6l2.2-2.8M14 9.2 16.5 7H21M18 3l3 4-3 4" /></>,
    // Ollama-style stacked ring mark
    <><rect key="l1" x="3.5" y="4" width="17" height="16" rx="4" /><path key="l2" d="M8 9.5v5M12 8v7M16 10v4" /></>,
  ];
  return <svg {...common}>{glyphs[index % glyphs.length]}</svg>;
}

const PROVIDER_LINKS = [
  'https://www.anthropic.com',
  'https://openai.com',
  'https://gemini.google.com',
  'https://www.deepseek.com',
  'https://openrouter.ai',
  'https://ollama.com',
];

const BENCH_BAR_RATIOS: Array<[number, number]> = [
  [94, 83],
  [33, 100],
  [100, 81],
  [100, 64],
];

export default function App() {
  const [lang, setLang] = useState<Lang>(getInitialLang);
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [copiedHero, setCopiedHero] = useState(false);
  const [lightbox, setLightbox] = useState<LightboxState>(null);
  const isStatic = useMemo(() => new URLSearchParams(window.location.search).get('static') === '1', []);

  const t = COPY[lang];
  const ar = lang === 'ar';
  const isRtl = ar;

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = isRtl ? 'rtl' : 'ltr';
    document.title = t.meta.title;
    try {
      localStorage.setItem('vara-lang', lang);
      const url = new URL(window.location.href);
      if (lang === 'ar') url.searchParams.set('lang', 'ar');
      else url.searchParams.delete('lang');
      window.history.replaceState(null, '', url.toString());
    } catch {
      // non-fatal
    }
  }, [lang, isRtl, t.meta.title]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 48);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setLightbox(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    document.body.style.overflow = menuOpen || lightbox ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [menuOpen, lightbox]);

  const surfaceImages = [
    lang === 'ar' ? 'screens/web-ar.webp' : 'screens/web-proof.webp',
    'screens/term-proof.webp',
    lang === 'ar' ? 'screens/app-ar.webp' : 'screens/app.webp',
  ];
  const surfaceTags = ['vara ui · web', 'vara · terminal', 'vara · android'];

  const openSurface = (idx: number) => {
    setLightbox({
      kind: 'image',
      src: asset(surfaceImages[idx]),
      alt: t.surfaces.cards[idx].alt,
      title: `${t.surfaces.cards[idx].title} — ${t.surfaces.cards[idx].caption}`,
    });
  };

  return (
    <div className={`app-root${isStatic ? ' static-mode' : ''}`}>
      {!isStatic && <MotionRoot />}

      {/* Fixed navigation over hero */}
      <header className={`site-nav${scrolled || menuOpen ? ' is-solid' : ''}`}>
        <div className="nav-inner">
          <a href="#top" className="brand-logo" dir="ltr" aria-label="VARA — home" onClick={() => setMenuOpen(false)}>
            <img src={asset('brand/logo-horizontal.svg')} alt="VARA" width="112" height="25" />
          </a>

          <nav className="nav-links" aria-label="Primary">
            {t.nav.links.map((l) => (
              <a key={l.id} href={`#${l.id}`}>{l.label}</a>
            ))}
          </nav>

          <div className="nav-actions">
            <button type="button" className="lang-btn mono" onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}>
              {t.nav.langToggle}
            </button>
            <a className="btn btn-light btn-nav-gh" href={REPO} target="_blank" rel="noopener noreferrer">
              {t.nav.github}
              <Chevron />
            </a>
            <button
              type="button"
              className="menu-toggle"
              aria-label={menuOpen ? t.nav.closeMenu : t.nav.openMenu}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
            >
              {menuOpen ? <CloseIcon /> : <MenuIcon />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <div className="menu-sheet" data-motion-panel>
            <div className="menu-sheet-inner">
              <div className="menu-primary">
                {t.nav.links.map((l, i) => (
                  <a key={l.id} href={`#${l.id}`} onClick={() => setMenuOpen(false)}>
                    <span className="mono menu-idx">0{i + 1}</span>
                    {l.label}
                    <Chevron />
                  </a>
                ))}
              </div>
              <div className="menu-side">
                <a className="btn btn-light btn-lg" href="#download" onClick={() => setMenuOpen(false)}>
                  {t.nav.menuCta}<Chevron />
                </a>
                <a className="btn btn-glass" href={REPO} target="_blank" rel="noopener noreferrer">
                  <GitHubIcon />{t.nav.github}<ArrowUpRight />
                </a>
                <button type="button" className="btn btn-glass" onClick={() => { setLang(lang === 'en' ? 'ar' : 'en'); setMenuOpen(false); }}>
                  {t.nav.langToggle}
                </button>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Hero — untouched warm topographic dunes */}
      <section className="hero" id="top">
        <div className="hero-media" aria-hidden>
          <picture>
            <source media="(max-width: 720px)" srcSet={asset('art/dunes-mobile.webp')} />
            <img src="./art/dunes-hero.webp" alt="VARA warm topographic dunes" fetchPriority="high" />
          </picture>
          <div className="hero-scrim" />
        </div>

        <div className="hero-inner">
          <div className="hero-copy">
            <h1>
              <span className="hero-line">{t.hero.title1}</span>
              <span className="hero-line">{t.hero.title2}</span>
            </h1>
            <p className="hero-sub">{t.hero.subtitle}</p>
            <div className="btn-row hero-cta-row">
              <a className="btn btn-light btn-lg" href="#download">
                {t.hero.ctaDownload}<Chevron />
              </a>
              <a className="btn btn-glass btn-lg" href={REPO} target="_blank" rel="noopener noreferrer">
                {t.hero.ctaGithub}<Chevron />
              </a>
            </div>

            <div className="hero-install">
              <div className="hero-install-top">
                <span className="mono hero-install-label">
                  <span className="badge-dot ok" />
                  {t.hero.metaFree}
                </span>
                <span className="mono hero-install-os" dir="ltr">{detectOs() === 'windows' ? t.hero.forWindows : t.hero.forUnix}</span>
              </div>
              <div className="hero-cmd-row" dir="ltr">
                <code className="mono">{detectOs() === 'windows' ? INSTALL_PS1 : INSTALL_SH}</code>
                <button
                  type="button"
                  className="hero-copy-btn"
                  aria-label={copiedHero ? t.hero.copied : t.hero.copy}
                  onClick={async () => {
                    await copyText(detectOs() === 'windows' ? INSTALL_PS1 : INSTALL_SH);
                    setCopiedHero(true);
                    window.setTimeout(() => setCopiedHero(false), 1800);
                  }}
                >
                  {copiedHero ? <CheckIcon /> : <CopyIcon />}
                  <span className="hide-xs">{copiedHero ? t.hero.copied : t.hero.copy}</span>
                </button>
              </div>
              <div className="hero-install-foot">
                <span>{t.hero.installHint}</span>
                <a href={`${REPO}/blob/main/docs/${lang === 'ar' ? 'ar/' : ''}RELEASES.md`} target="_blank" rel="noopener noreferrer">
                  {t.hero.metaBeta} ↗
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Monochrome architectural body on pure #000, 1200px hairline rail frame */}
      <main className="page-body">
        <div className="rail-frame">

          {/* 1. Surfaces: statement + full-bleed 3-column hairline triptych */}
          <section id="surfaces" className="body-section">
            <div className="statement-head">
              <h2>
                {ar ? (
                  <>
                    <span className="block">وكيل واحد، ثلاث واجهات، وسجلّ واحد.</span>
                    <span className="block muted-line">وما يحتاج قرارك يأتي أولًا على كل شاشة.</span>
                  </>
                ) : (
                  <>
                    <span className="block">One agent across browser, terminal, and phone.</span>
                    <span className="block muted-line">What needs your decision comes first.</span>
                  </>
                )}
              </h2>
              <div className="statement-side">
                <p>{t.surfaces.sub}</p>
                <button
                  type="button"
                  className="play-film-link"
                  onClick={() => setLightbox({
                    kind: 'video',
                    src: asset('media/vara-real-run-en.mp4'),
                    poster: asset('media/run-poster.jpg'),
                    title: ar ? 'تشغيل حقيقي لتطبيق VARA على أندرويد' : 'Real VARA run on Android',
                  })}
                >
                  <span className="play-badge" aria-hidden><span className="play-tri" /></span>
                  {t.surfaces.watchRun}
                  <ArrowUpRight />
                </button>
              </div>
            </div>

            <div className="surface-triptych">
              {t.surfaces.cards.map((card, idx) => (
                <button
                  key={card.id}
                  type="button"
                  className="st-card"
                  onClick={() => openSurface(idx)}
                  aria-label={`${t.surfaces.openPreview}: ${card.title}`}
                >
                  <div className="st-chrome">
                    <span className="mono" dir="ltr">{surfaceTags[idx]}</span>
                    <span className="st-dots" aria-hidden><i /><i /><i /></span>
                  </div>
                  <div className="st-img">
                    <img src={asset(surfaceImages[idx])} alt={card.alt} />
                  </div>
                  <div className="st-caption">
                    <div className="st-title-row">
                      <h3>{card.title}</h3>
                      <ArrowUpRight />
                    </div>
                    <p>{card.caption}</p>
                  </div>
                </button>
              ))}
            </div>
          </section>

          <RulerBand />

          {/* 2. Sovereignty split: big statement left + live Proof Ledger right */}
          <section id="manifesto" className="body-section manifesto-split">
            <div className="manifesto-left">
              <h2 className="manifesto-big">
                {t.manifesto.lines.map((line, i) => (
                  <span key={line} className={`block${i >= 2 ? ' muted-line' : ''}`}>{line}</span>
                ))}
              </h2>
              <div className="manifesto-copy">
                <p>{t.manifesto.p1}</p>
                <p>{t.manifesto.p2}</p>
              </div>
              <div className="btn-row manifesto-actions">
                <a className="btn btn-light" href={docUrl('ARCHITECTURE.md', lang)} target="_blank" rel="noopener noreferrer">
                  {t.manifesto.readDocs}<ArrowUpRight />
                </a>
                <a className="btn btn-glass" href={securityUrl(lang)} target="_blank" rel="noopener noreferrer">
                  {t.manifesto.readSecurity}<ArrowUpRight />
                </a>
              </div>
            </div>
            <div className="manifesto-right">
              <ProofLedger copy={t.capabilities} lang={lang} />
            </div>
          </section>

          <RulerBand />

          {/* 3. Capabilities 2x2 hairline grid + wide iridescent CTA banner */}
          <section id="capabilities" className="body-section">
            <Capabilities copy={t.capabilities} lang={lang} />
          </section>

          {/* 4. Measured benchmark — architectural hairline stat band */}
          <section id="benchmark" className="body-section bench-band">
            <div className="bench-new-head">
              <div>
                <h2>{t.benchmark.heading}</h2>
                <p>{t.benchmark.sub}</p>
              </div>
              <span className="mono bench-doc-tag" dir="ltr">BENCHMARK-OPENCODE · DEC 2026</span>
            </div>

            <div className="bench-stats">
              {t.benchmark.rows.map((r, i) => (
                <div key={r.label} className="bench-stat">
                  <p className="bs-label">{r.label}</p>
                  <div className="bs-row">
                    <span className="bs-tag mono" dir="ltr">VARA</span>
                    <div className="bs-row-right">
                      <span className="bs-vara mono" dir="auto">{r.vara}</span>
                      <span className="bs-bar-track" aria-hidden>
                        <span className="bs-bar" style={{ width: `${BENCH_BAR_RATIOS[i][0]}%` }} />
                      </span>
                    </div>
                  </div>
                  <div className="bs-row is-other">
                    <span className="bs-tag mono" dir="ltr">{t.benchmark.cols.other}</span>
                    <div className="bs-row-right">
                      <span className="bs-other mono" dir="auto">{r.other}</span>
                      <span className="bs-bar-track" aria-hidden>
                        <span className="bs-bar other" style={{ width: `${BENCH_BAR_RATIOS[i][1]}%` }} />
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="bench-foot-new">
              <p>{t.benchmark.honestNote}</p>
              <div className="bench-links">
                <a className="inline-ext-link" href={docUrl('BENCHMARK-OPENCODE.md', lang)} target="_blank" rel="noopener noreferrer">
                  {t.benchmark.link1}<ArrowUpRight />
                </a>
                <a className="inline-ext-link" href={docUrl('BENCHMARK.md', lang)} target="_blank" rel="noopener noreferrer">
                  {t.benchmark.link2}<ArrowUpRight />
                </a>
              </div>
            </div>
          </section>

          <RulerBand />

          {/* 5. Models — centered heading, clean monochrome logos, two square buttons */}
          <section id="models" className="body-section models-clean">
            <h2>{t.models.heading}</h2>
            <p>{t.models.sub}</p>
            <div className="model-logo-row" dir="ltr">
              {t.models.items.slice(0, 6).map((m, i) => (
                <a key={m.name} className="model-logo" href={PROVIDER_LINKS[i]} target="_blank" rel="noopener noreferrer">
                  <ProviderGlyph index={i} />
                  <span>{m.name}</span>
                </a>
              ))}
            </div>
            <div className="btn-row center-row">
              <a className="btn btn-light btn-lg" href={REPO} target="_blank" rel="noopener noreferrer">
                {t.models.primaryBtn}<Chevron />
              </a>
              <a className="btn btn-glass btn-lg" href={docUrl('REFERENCE.md', lang)} target="_blank" rel="noopener noreferrer">
                {t.models.secondaryBtn}<ArrowUpRight />
              </a>
            </div>
          </section>

          <RulerBand />

          {/* 6. Main advantages — 5 luminous studio cards in hairline row */}
          <section id="advantages" className="body-section advantages-clean">
            <div className="adv-new-head">
              <div>
                <span className="adv-kicker-plain">{t.advantages.eyebrow}</span>
                <h2>{t.advantages.heading}</h2>
              </div>
              <p>
                {ar
                  ? 'الأسباب الأساسية التي تجعل الفرق تثق بـ VARA في شغلها الحقيقي.'
                  : 'The main reasons why teams choose and trust VARA on real work.'}
              </p>
            </div>

            <div className="adv-hairline-row">
              {t.advantages.cards.map((c, i) => (
                <a
                  key={c.title}
                  className="adv-cell"
                  href={i === 2 ? securityUrl(lang) : docUrl(ADV_DOCS[i], lang)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <img className="adv-bg" src={asset(`art/${ADV_ART[i]}`)} alt="" loading="eager" />
                  <div className="adv-noise" style={{ backgroundImage: `url(${asset('art/adv-noise.png')})` }} aria-hidden />
                  <div className="adv-gradient" aria-hidden />
                  <div className="adv-content">
                    <h3>{c.title}</h3>
                    <p>{c.desc}</p>
                  </div>
                </a>
              ))}
            </div>
          </section>

          <RulerBand />

          {/* 7. GitHub Download Center + Releases */}
          <GitHubCenter lang={lang} dl={t.download} rel={t.releases} />

          {/* 8. FAQ — hairline accordion */}
          <section id="faq" className="body-section faq-new">
            <div className="faq-aside">
              <h2>{t.faq.heading}</h2>
              <p>{t.faq.sub}</p>
              <div className="faq-btns">
                <a className="btn btn-glass" href={`${REPO}/issues/new/choose`} target="_blank" rel="noopener noreferrer">
                  {t.faq.issueBtn}<ArrowUpRight />
                </a>
                <a className="inline-ext-link" href={docUrl('INSTALL.md', lang)} target="_blank" rel="noopener noreferrer">
                  {t.faq.guideBtn}<ArrowUpRight />
                </a>
              </div>
            </div>
            <FaqList items={t.faq.items} />
          </section>

          {/* 9. Closing CTA band — static silk artwork, no video, no motion */}
          <section className="cta-band">
            <img className="cta-band-bg" src={asset('media/silk-still.webp')} alt="" loading="eager" decoding="sync" aria-hidden />
            <div className="cta-band-scrim" aria-hidden />
            <div className="cta-band-inner">
              <h2>
                <span className="block">{t.cta.line1}</span>
                <span className="block">{t.cta.line2}</span>
              </h2>
              <p>{t.cta.body}</p>
              <div className="btn-row cta-band-btns">
                <a className="btn btn-light btn-lg" href="#download">{t.cta.primary}<Chevron /></a>
                <a className="btn btn-glass btn-lg" href={REPO} target="_blank" rel="noopener noreferrer">
                  <GitHubIcon />{t.cta.secondary}<ArrowUpRight />
                </a>
              </div>
            </div>
          </section>

          {/* 10. Clean architectural footer */}
          <footer className="site-footer">
            <div className="footer-inner">
              <div className="footer-top">
                <div className="footer-brand">
                  <a href="#top" dir="ltr" aria-label="VARA">
                    <img src={asset('brand/logo-horizontal.svg')} alt="VARA" width="190" height="42" />
                  </a>
                  <p>{t.footer.tagline}</p>
                </div>
                <div className="footer-cols">
                  {t.footer.cols.map((col) => (
                    <div key={col.title} className="footer-col">
                      <h3>{col.title}</h3>
                      <ul>
                        {col.links.map((l) => {
                          const external = l.href.startsWith('http');
                          return (
                            <li key={l.label}>
                              <a href={l.href} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined}>
                                {l.label}
                              </a>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
              <div className="footer-bottom">
                <span>{ar ? `حقوق النشر 2026 — VARA · ${t.footer.rights}` : `Copyright 2026 — VARA. ${t.footer.rights}`}</span>
                <div className="footer-bottom-actions">
                  <button type="button" className="footer-lang" onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}>
                    {t.nav.langToggle}
                  </button>
                  <a href="#top" className="back-top">{t.footer.backTop} ↑</a>
                </div>
              </div>
            </div>
          </footer>

        </div>
      </main>

      {/* Screenshot / video lightbox */}
      {lightbox && (
        <div className="lightbox-backdrop" role="dialog" aria-modal="true" aria-label={lightbox.title} onClick={() => setLightbox(null)}>
          <div className="lightbox-box" onClick={(e) => e.stopPropagation()}>
            <div className="lightbox-head">
              <p>{lightbox.title}</p>
              <button type="button" className="menu-toggle" aria-label={t.surfaces.closePreview} onClick={() => setLightbox(null)}>
                <CloseIcon />
              </button>
            </div>
            {lightbox.kind === 'image' ? (
              <img src={lightbox.src} alt={lightbox.alt} />
            ) : (
              <video src={lightbox.src} poster={lightbox.poster} controls autoPlay playsInline className="lightbox-video" />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
