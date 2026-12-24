import { useState } from 'react';
import type { Copy, Lang } from '../i18n';
import { REPO, docUrl } from '../github';
import { asset } from '../utils';
import { ArrowUpRight, Chevron } from './Icons';

type Mode = 'allow' | 'ask' | 'never';

export interface CapabilitiesProps {
  copy: Copy['capabilities'];
  lang: Lang;
}

function Capabilities({ copy, lang }: CapabilitiesProps) {
  const [modes, setModes] = useState<Mode[]>(['allow', 'ask', 'ask', 'never']);
  const [cap, setCap] = useState(40);
  const [activeLane, setActiveLane] = useState(2);
  const ar = lang === 'ar';

  const setMode = (idx: number, mode: Mode) => {
    setModes((prev) => prev.map((m, i) => (i === idx ? mode : m)));
  };

  const capPct = Math.min(100, (4.82 / cap) * 100);

  const lanes = [
    { name: 'Agent 01 · Explore', cmd: 'rg + read', w: '100%' },
    { name: 'Agent 02 · Edit', cmd: 'apply patch', w: '86%' },
    { name: 'Agent 03 · Verify', cmd: 'pytest -q', w: '64%' },
    { name: 'Agent 04 · Review', cmd: 'audit log', w: '42%' },
  ];

  return (
    <div className="bento-wrap">
      <div className="bento-head">
        <h2>{copy.heading}</h2>
        <p>{copy.sub}</p>
      </div>

      <div className="bento-grid">
        {/* Cell 1 — Permissions */}
        <div className="bento-cell">
          <div className="cell-copy">
            <span className="cell-kicker">{copy.permKicker}</span>
            <h3>{copy.permTitle}</h3>
            <p>{copy.permBody}</p>
          </div>
          <div className="perm-panel">
            {copy.permItems.map((item, i) => (
              <div key={item} className="perm-row">
                <span className="perm-name">{item}</span>
                <div className="seg-group" role="group" aria-label={item}>
                  {(['allow', 'ask', 'never'] as Mode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={modes[i] === m}
                      className={`seg-btn seg-${m}${modes[i] === m ? ' active' : ''}`}
                      onClick={() => setMode(i, m)}
                    >
                      {copy.modes[m]}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Cell 2 — Cost & limits */}
        <div className="bento-cell">
          <div className="cell-copy">
            <span className="cell-kicker">{copy.costKicker}</span>
            <h3>{copy.costTitle}</h3>
            <p>{copy.costBody}</p>
          </div>
          <div className="cost-meter">
            <div className="cost-nums">
              <div>
                <span className="cost-label">{copy.sessionLabel}</span>
                <strong dir="ltr">$4.82</strong>
              </div>
              <div className="cost-cap-val">
                <span className="cost-label">{copy.monthlyCap}</span>
                <strong dir="ltr">${cap}</strong>
              </div>
            </div>
            <input
              type="range"
              min={5}
              max={100}
              step={5}
              value={cap}
              onChange={(e) => setCap(Number(e.target.value))}
              aria-label={copy.monthlyCap}
              className="cap-slider"
            />
            <div className="cost-track" aria-hidden>
              <div className="cost-fill" style={{ width: `${capPct}%` }} />
            </div>
            <div className="cost-foot mono">
              <span>{copy.reuseLabel}: 31%</span>
              <span dir="ltr">−31% tokens</span>
            </div>
            <p className="cost-note">{copy.costNote}</p>
          </div>
        </div>

        {/* Cell 3 — Parallel agents */}
        <div className="bento-cell">
          <div className="cell-copy">
            <span className="cell-kicker">{ar ? 'الوكلاء المتوازون' : 'Parallel agents'}</span>
            <h3>{ar ? 'حتى 32 وكيلًا، بسجل واحد.' : 'Up to 32 agents, one record.'}</h3>
            <p>
              {ar
                ? 'شغّل فرقًا متوازية على نفس المشروع، كل وكيل بنطاقه ومهارته، وتجمّعها تقارير واحدة تفتحها وتفحصها بنفسك.'
                : 'Run parallel teams on the same project, each within its own scope and skills, brought together in one report you can open and verify.'}
            </p>
          </div>
          <div className="lanes-panel" dir="ltr">
            <div className="lanes-top mono">
              <span>vara swarm --agents 4</span>
              <span className="lanes-count">+28 idle</span>
            </div>
            {lanes.map((lane, i) => (
              <button
                key={lane.name}
                type="button"
                className={`lane-row${activeLane === i ? ' is-active' : ''}`}
                aria-pressed={activeLane === i}
                onClick={() => setActiveLane(i)}
              >
                <span className="lane-name">{lane.name}</span>
                <span className="lane-track" aria-hidden>
                  <span className="lane-bar" style={{ width: lane.w }} />
                </span>
                <code className="mono lane-cmd">{lane.cmd}</code>
              </button>
            ))}
            <div className="lanes-foot">
              <span className="mono">@agents report</span>
              <span className="lanes-ok mono" dir={ar ? 'rtl' : 'ltr'}>
                <i className="dot ok-dot" />
                {ar ? 'سجل موحّد قابل للفحص' : 'One verifiable report'}
              </span>
            </div>
          </div>
        </div>

        {/* Cell 4 — Line-by-line diff */}
        <div className="bento-cell bento-diff-cell">
          <div className="cell-copy">
            <span className="cell-kicker">{ar ? 'مراجعة الفروقات' : 'Line-by-line review'}</span>
            <h3>{ar ? 'كل تعديل سطرًا بسطر قبل أن تثق به.' : 'Every edit, line by line.'}</h3>
          </div>
          <div className="diff-window">
            <div className="diff-window-bar">
              <span className="mono" dir="ltr">git diff · proof</span>
              <span className="diff-dots" aria-hidden><i /><i /><i /></span>
            </div>
            <div className="diff-img-wrap">
              <img src={asset('screens/term-diff.webp')} alt={ar ? 'شاشة الفروقات في VARA تعرض التعديلات سطرًا بسطر' : 'VARA terminal diff view showing line-by-line changes'} />
            </div>
          </div>
        </div>
      </div>

      <div className="bento-cta-banner open-source-split">
        <div className="bento-banner-content">
          <h3>
            <span className="accent-lead">{ar ? 'مفتوح المصدر.' : 'Open source.'}</span>{' '}
            {ar ? 'اقرأ كل سطر، وابنِ على جهازك أنت.' : 'Read every line. Build on your own machine.'}
          </h3>
          <p>{copy.ctaBody}</p>
          <div className="btn-row">
            <a className="btn btn-light btn-lg" href={REPO} target="_blank" rel="noopener noreferrer">
              {copy.codeBtn}<Chevron />
            </a>
            <a className="btn btn-glass btn-lg" href={docUrl('REFERENCE.md', lang)} target="_blank" rel="noopener noreferrer">
              {copy.docsBtn}<ArrowUpRight />
            </a>
          </div>
        </div>
        <div className="split-media" aria-hidden>
          <img src={asset('media/blocks-still.webp')} alt="" loading="eager" decoding="async" />
        </div>
      </div>
    </div>
  );
}

export default Capabilities;
