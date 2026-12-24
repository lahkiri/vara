/**
 * VARA's GitHub App. The client id is public (it is in every sign-in address), and the sign-in by code needs no
 * secret, so nothing here has to be kept from anyone. Empty: this build has no app, and the card offers a key made on
 * GitHub for the chosen repositories only. An operator may bring their own app with the two variables.
 */
const CLIENT_ID = ''
const SLUG = ''

export const githubClientId = (env: NodeJS.ProcessEnv = process.env): string => (env['VARA_GITHUB_CLIENT_ID'] ?? CLIENT_ID).trim()
const slug = (env: NodeJS.ProcessEnv = process.env): string => (env['VARA_GITHUB_APP'] ?? SLUG).trim()

/** Where the person says which repositories the app may open. */
export const installPage = (): string => (slug() ? `https://github.com/apps/${encodeURIComponent(slug())}/installations/new` : 'https://github.com/settings/installations')

/**
 * GitHub's own form for a key, filled in with no more than was chosen on the card, for the repositories the person picks
 * there. Not a classic token, which opens every repository of the account.
 */
export const keyPage = (access: 'read' | 'write'): string =>
  `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({
    name: 'VARA',
    description: 'Lets VARA work in the repositories you choose. Pick them under "Repository access".',
    expires_in: '90',
    contents: access,
    issues: access,
    pull_requests: access,
  }).toString()}`
