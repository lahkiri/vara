/**
 * Private files by name: every dot-entry except a short list of project files (".aws", ".ssh", ".claude", ".vara",
 * ".env", ".git" with its tokens…), and key or credential files ("id_rsa", "*.pem", "credentials.json"…).
 *
 * One rule, used where the owner's files meet someone else: the file browser (the browser and the app never list,
 * search, read or download them) and the file tools of a GUEST's agent. The owner's own agent still reads them: it
 * works for the owner, and its shell could read them anyway.
 */
const DOT_ALLOWED = new Set(['.github', '.gitignore', '.gitattributes', '.editorconfig', '.prettierrc', '.prettierignore', '.eslintrc', '.eslintrc.json', '.eslintrc.js', '.eslintrc.cjs', '.eslintignore', '.nvmrc', '.node-version', '.dockerignore', '.vscode', '.devcontainer', '.husky', '.changeset', '.storybook'])
const SECRET_NAME = /^(id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|.*\.(pem|key|p12|pfx|jks|keystore|kdbx|ovpn)|credentials(\.json)?|secrets?\.(json|ya?ml|toml|env)|service[-_]account.*\.json|known_hosts|authorized_keys|htpasswd|shadow)$/i

export function hiddenName(name: string): boolean {
  if (name.startsWith('.')) return !DOT_ALLOWED.has(name.toLowerCase())
  return SECRET_NAME.test(name)
}

/** A relative path ("a/b/.env", "config\\server.key") with any private segment. */
export function hiddenPath(rel: string): boolean {
  return rel.split(/[\\/]/).some((s) => s !== '' && s !== '.' && s !== '..' && hiddenName(s))
}

export const GUEST_PRIVATE = (p: string): string => `${p} is one of the owner's private files (dot-files, .env, keys, credentials): a guest's agent cannot open, list or search it.`
