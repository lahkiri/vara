/** The browser tab shows how the session stands: the point of the mark takes the colour of its state (docs/brand). */
const POINT: Record<string, string> = { running: 'A695FF', waiting_user: 'E7B450', paused: 'E7B450', failed: 'F08790', interrupted: 'F08790' }
let first: string | null = null
let shown = ''

export function showState(state: string | null): void {
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (!link) return
  first ??= link.getAttribute('href')
  const point = (state && POINT[state]) || ''
  if (!first || point === shown) return
  shown = point
  link.setAttribute('href', point ? first.replace(/%235CC492/i, `%23${point}`) : first)
}
