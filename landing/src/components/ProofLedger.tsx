import { useEffect, useState } from 'react';
import type { Copy, Lang } from '../i18n';
import { CheckIcon } from './Icons';

export default function ProofLedger({ copy, lang }: { copy: Copy['capabilities']; lang: Lang }) {
  const [running, setRunning] = useState(false);
  const [passed, setPassed] = useState<boolean[]>([true, true, true, false]);

  useEffect(() => {
    if (!running) return;
    const t1 = window.setTimeout(() => setPassed([true, false, false, false]), 380);
    const t2 = window.setTimeout(() => setPassed([true, true, false, false]), 780);
    const t3 = window.setTimeout(() => {
      setPassed([true, true, true, false]);
      setRunning(false);
    }, 1200);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [running]);

  const provenCount = passed.filter(Boolean).length;
  const total = copy.checks.length;
  const missing = total - provenCount;
  const summary = (provenCount === total ? copy.ledgerAllProven : copy.ledgerSummary)
    .replace('{proven}', String(provenCount))
    .replace('{total}', String(total))
    .replace('{n}', String(missing));

  return (
    <div className="ledger-panel">
      <div className="ledger-panel-head">
        <span className="mono ledger-head-mono" dir="ltr">vara · proof ledger</span>
        <span className={`ledger-status ${missing === 0 ? 'ok' : ''}`}>
          <i className={`dot ${missing === 0 ? 'ok-dot' : 'warn-dot'}`} />
          {running ? copy.running : summary}
        </span>
      </div>

      <div className="ledger-task" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
        <span className="ledger-small-label">{copy.ledgerTaskLabel}</span>
        <p>{copy.ledgerTask}</p>
      </div>

      <div className="ledger-rows">
        {copy.checks.map((c, i) => {
          const ok = passed[i];
          const runningThis = running && (i === 0 || (i === 1 && !passed[1]) || (i === 2 && !passed[2]));
          return (
            <div key={c.name} className={`ledger-row ${ok ? 'is-proven' : 'is-unproven'}`}>
              <div className="lr-main">
                <span className="lr-indicator" aria-hidden>
                  {runningThis ? <span className="spinner" /> : ok ? <CheckIcon /> : <span className="hollow-dot" />}
                </span>
                <div className="lr-text">
                  <div className="lr-name">
                    <span>{c.name}</span>
                    <span className={`sr-state ${ok ? 'ok' : 'warn'}`}>
                      {ok ? copy.provenLabel : copy.unprovenLabel}
                    </span>
                  </div>
                  <bdi dir="ltr" className="mono lr-cmd">{c.cmd}</bdi>
                </div>
              </div>
              <span className="mono lr-meta" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
                {runningThis ? '…' : ok ? c.detail : c.detail}
              </span>
            </div>
          );
        })}
      </div>

      <div className="ledger-bottom">
        <button
          type="button"
          className="ledger-run-btn"
          disabled={running}
          onClick={() => setRunning(true)}
        >
          <span className={`play-tri${running ? ' spin' : ''}`} aria-hidden />
          {running ? copy.running : copy.runChecks}
        </button>
        {missing > 0 && (
          <span className="lr-missing" dir={lang === 'ar' ? 'rtl' : 'ltr'}>{copy.ledgerMissing.replace('{n}', String(missing))}</span>
        )}
      </div>
    </div>
  );
}
