import { useState } from 'react';

interface FaqItem {
  q: string;
  a: string;
}

export default function FaqList({ items }: { items: FaqItem[] }) {
  const [open, setOpen] = useState<number | null>(0);

  return (
    <div className="hairline-accordion">
      {items.map((item, i) => {
        const isOpen = open === i;
        return (
          <div key={item.q} className={`acc-item${isOpen ? ' is-open' : ''}`}>
            <h3 className="acc-h">
              <button
                type="button"
                className="acc-trigger"
                aria-expanded={isOpen}
                aria-controls={`faq-panel-${i}`}
                id={`faq-btn-${i}`}
                onClick={() => setOpen(isOpen ? null : i)}
              >
                <span className="acc-index mono">{String(i + 1).padStart(2, '0')}</span>
                <span className="acc-q">{item.q}</span>
                <span className="acc-plus" aria-hidden>{isOpen ? '−' : '+'}</span>
              </button>
            </h3>
            <div
              id={`faq-panel-${i}`}
              role="region"
              aria-labelledby={`faq-btn-${i}`}
              className="acc-panel"
              hidden={!isOpen}
            >
              <p>{item.a}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
