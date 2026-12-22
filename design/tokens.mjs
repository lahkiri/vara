// The one source of VARA's design tokens. `node scripts/build-tokens.mjs` writes it as CSS for the web interface; the
// terminal (src/tui/theme.ts) and the app (Theme.kt) carry the same values, and a test fails when a copy drifts.
// The rules behind them are in DESIGN.md.
//
// Names say what a colour is FOR, not what it looks like. Colour carries meaning only: ok is proven or working, warn
// waits for you, run is in progress, err is removed, refused or broken. Buttons and surfaces stay neutral.

export const FONT_UI = '"IBM Plex Sans", "IBM Plex Sans Arabic", "Segoe UI", system-ui, sans-serif'
export const FONT_CODE = '"IBM Plex Mono", ui-monospace, "Cascadia Code", "SF Mono", Menlo, Consolas, monospace'

// Every key exists in every theme, so a missing value is a bug the test can see.
export const THEMES = {
  dark: {
    '--bg': '#0E0F10',
    '--surface': '#151617',
    '--surface-2': '#1C1D1F',
    '--surface-3': '#27292B',
    '--border': 'rgb(255 255 255/.085)',
    '--text': '#ECEDEE',
    '--text-2': '#ABADB1',
    '--muted': '#8B8E93',
    '--ok': '#5CC492',
    '--warn': '#E7B450',
    '--err': '#F08790',
    '--run': '#A695FF',
    '--pri': '#ECEDEE',
    '--on-pri': '#151617',
    '--add': '#15291F',
    '--add-w': '#22573D',
    '--del': '#2D1B1E',
    '--del-w': '#6A2B33',
    '--syn-k': '#C3A6FF',
    '--syn-s': '#9CCFA8',
    '--syn-f': '#8FB8F0',
    '--syn-n': '#E5B98A',
    '--shade': 'rgb(0 0 0/.45)',
  },
  light: {
    '--bg': '#F2F3F3',
    '--surface': '#FFFFFF',
    '--surface-2': '#F6F7F7',
    '--surface-3': '#E6E8E8',
    '--border': 'rgb(18 22 24/.1)',
    '--text': '#17191A',
    '--text-2': '#4C5053',
    '--muted': '#62666A',
    '--ok': '#137449',
    '--warn': '#845600',
    '--err': '#B92B3A',
    '--run': '#5638D2',
    '--pri': '#17191A',
    '--on-pri': '#FFFFFF',
    '--add': '#E8F6EE',
    '--add-w': '#B5E3C8',
    '--del': '#FBECED',
    '--del-w': '#F5C2C7',
    '--syn-k': '#6B35C9',
    '--syn-s': '#1B6E3C',
    '--syn-f': '#1D55AE',
    '--syn-n': '#9A4B00',
    '--shade': 'rgb(20 24 28/.18)',
  },
  contrast: {
    '--bg': '#000000',
    '--surface': '#000000',
    '--surface-2': '#101112',
    '--surface-3': '#303336',
    '--border': 'rgb(255 255 255/.5)',
    '--text': '#FFFFFF',
    '--text-2': '#F0F1F2',
    '--muted': '#D0D3D6',
    '--ok': '#7BE8B2',
    '--warn': '#FFD36B',
    '--err': '#FFA7AF',
    '--run': '#CABFFF',
    '--pri': '#FFFFFF',
    '--on-pri': '#000000',
    '--add': '#0B2C1C',
    '--add-w': '#14643F',
    '--del': '#350F14',
    '--del-w': '#7E2430',
    '--syn-k': '#DCCBFF',
    '--syn-s': '#BDEBC7',
    '--syn-f': '#B8D4FF',
    '--syn-n': '#FFD3A8',
    '--shade': 'rgb(0 0 0/.8)',
  },
}

/** Row heights. Compact is the default: it is a tool, not a page. */
export const DENSITY = {
  compact: { '--row': '32px', '--ctl': '30px', '--gap-y': '14px' },
  comfortable: { '--row': '38px', '--ctl': '34px', '--gap-y': '20px' },
}

/** The nine colours a person can give their own agents. They mark a name, never a state. */
export const AGENT_COLORS = { blue: '#3B82F6', green: '#22A55B', purple: '#8B5CF6', orange: '#F97316', red: '#EF4444', teal: '#14B8A6', pink: '#EC4899', yellow: '#EAB308', gray: '#8A8F98' }

/** The hosted interface (html.simple) keeps one blue for its main button, so it sits well inside a hosting panel. */
export const HOSTED = { '--pri': '#2563EB', '--on-pri': '#FFFFFF' }

const decls = (o) => Object.entries(o).map(([k, v]) => `${k}:${v}`).join(';')

/** `:root` is dark so the page is right before any attribute is set. `vara` is the dark theme's saved name. */
export function tokensCss() {
  return `/* Generated from design/tokens.mjs by scripts/build-tokens.mjs. Do not edit. */
:root{color-scheme:dark;${decls(THEMES.dark)};--font:${FONT_UI};--mono:${FONT_CODE};${decls(DENSITY.compact)};--r-sm:6px;--r:8px;--r-lg:10px;--ease:cubic-bezier(.2,.8,.2,1)}
:root[data-theme="light"]{color-scheme:light;${decls(THEMES.light)}}
:root[data-theme="contrast"]{color-scheme:dark;${decls(THEMES.contrast)}}
@media (prefers-color-scheme:light){:root[data-theme="system"]{color-scheme:light;${decls(THEMES.light)}}}
:root[data-density="comfortable"]{${decls(DENSITY.comfortable)}}
:root.simple{${decls(HOSTED)}}
${Object.entries(AGENT_COLORS).map(([k, v]) => `[data-c="${k}"]{--ag:${v}}`).join('\n')}
`
}
