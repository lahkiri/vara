import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement>;
const base = (p: P) => ({
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  ...p,
});

export const Chevron = (p: P) => (
  <svg {...base({ width: 15, height: 15, ...p })} className={`icon-chevron ${p.className ?? ''}`}>
    <path d="m9 5 7 7-7 7" />
  </svg>
);

export const ArrowUpRight = (p: P) => (
  <svg {...base(p)} className={`icon-ext ${p.className ?? ''}`}>
    <path d="M7 17 17 7M8 7h9v9" />
  </svg>
);

export const DownloadIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 3v12m0 0 4.5-4.5M12 15l-4.5-4.5M4 17v3h16v-3" />
  </svg>
);

export const CopyIcon = (p: P) => (
  <svg {...base({ width: 15, height: 15, ...p })}>
    <rect x="9" y="9" width="11" height="11" rx="1.5" />
    <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
  </svg>
);

export const CheckIcon = (p: P) => (
  <svg {...base({ width: 15, height: 15, ...p })}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);

export const MenuIcon = (p: P) => (
  <svg {...base({ width: 20, height: 20, ...p })}>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </svg>
);

export const CloseIcon = (p: P) => (
  <svg {...base({ width: 20, height: 20, ...p })}>
    <path d="m6 6 12 12M18 6 6 18" />
  </svg>
);

export const ShieldIcon = (p: P) => (
  <svg {...base({ width: 16, height: 16, ...p })}>
    <path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.1 7.5 9.5 4.3-1.4 7.5-4.9 7.5-9.5V6L12 3Z" />
    <path d="m8.8 12 2.2 2.2 4.2-4.4" />
  </svg>
);

export const GitHubIcon = (p: P) => (
  <svg width={18} height={18} viewBox="0 0 24 24" fill="currentColor" aria-hidden {...p}>
    <path d="M12 .8a11.2 11.2 0 0 0-3.54 21.83c.56.1.77-.24.77-.54v-1.92c-3.12.68-3.78-1.5-3.78-1.5-.51-1.3-1.25-1.64-1.25-1.64-1.02-.7.08-.69.08-.69 1.13.08 1.72 1.16 1.72 1.16 1 .1.72 1.99 2.96 1.42.09-.72.39-1.22.7-1.5-2.49-.28-5.11-1.25-5.11-5.54 0-1.22.44-2.22 1.15-3-.12-.29-.5-1.43.11-2.98 0 0 .94-.3 3.08 1.15a10.7 10.7 0 0 1 5.6 0c2.14-1.45 3.07-1.15 3.07-1.15.61 1.55.23 2.69.11 2.98.72.78 1.15 1.78 1.15 3 0 4.3-2.63 5.25-5.13 5.53.4.35.76 1.03.76 2.08v3.08c0 .3.2.66.78.55A11.2 11.2 0 0 0 12 .8Z" />
  </svg>
);

export const OsLogo = ({ os, size = 28 }: { os: string; size?: number }) => {
  if (os === 'windows') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d="M3 5.2 10.4 4.2v7.3H3V5.2Zm8.6-1.2L21 3v8.5h-9.4V4ZM3 12.7h7.4v7.1L3 18.8v-6.1Zm8.6 0H21V21l-9.4-1.3v-7Z" />
      </svg>
    );
  }
  if (os === 'macos') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d="M16.6 12.7c0-2.2 1.8-3.3 1.9-3.4-1-1.5-2.6-1.7-3.2-1.7-1.4-.1-2.6.8-3.3.8-.7 0-1.7-.8-2.9-.8-1.5 0-2.9.9-3.7 2.2-1.6 2.7-.4 6.7 1.1 8.9.7 1 1.6 2.2 2.8 2.1 1.1 0 1.5-.7 2.9-.7s1.7.7 2.9.7c1.2 0 2-1 2.7-2.1.9-1.2 1.2-2.4 1.2-2.5-.1 0-2.4-.9-2.4-3.5ZM14.2 6c.6-.8 1-1.8.9-2.9-.9 0-1.9.6-2.5 1.4-.5.6-1 1.7-.9 2.7 1 .1 2-.4 2.5-1.2Z" />
      </svg>
    );
  }
  if (os === 'linux') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <rect x="3" y="4" width="18" height="16" rx="2.5" />
        <path d="m7 9 3 3-3 3M12.5 15H17" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M17.6 9.5H6.4c-.5 0-.9.4-.9.9v7.3c0 .5.4.9.9.9h1v1.8a1.3 1.3 0 0 0 2.6 0v-1.8h3.8v1.8a1.3 1.3 0 0 0 2.6 0v-1.8h1c.5 0 .9-.4.9-.9v-7.3c0-.5-.4-.9-.8-.9ZM3.6 9.7a1.3 1.3 0 0 0-1.3 1.3v5.4a1.3 1.3 0 0 0 2.6 0V11c0-.7-.6-1.3-1.3-1.3Zm16.8 0a1.3 1.3 0 0 0-1.3 1.3v5.4a1.3 1.3 0 0 0 2.6 0V11c0-.7-.6-1.3-1.3-1.3ZM15.4 4.6l1-1.5a.2.2 0 0 0-.3-.3l-1.2 1.7a5.6 5.6 0 0 0-5.8 0L7.9 2.8a.2.2 0 0 0-.3.3l1 1.5a5.6 5.6 0 0 0-2.8 4.4h12.4a5.6 5.6 0 0 0-2.8-4.4ZM9.5 7.3a.7.7 0 1 1 0-1.4.7.7 0 0 1 0 1.4Zm5 0a.7.7 0 1 1 0-1.4.7.7 0 0 1 0 1.4Z" />
    </svg>
  );
};
