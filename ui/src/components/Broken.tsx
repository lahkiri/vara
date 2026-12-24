import { Component, type ReactNode } from 'react'
import { useT } from '../i18n'
import { Button } from './ui'

function Said({ error, again }: { error: Error; again: () => void }) {
  const t = useT()
  return (
    <div className="preview-start" role="alert">
      <h1>{t('bk_title')}</h1>
      <p className="t2">{t('bk_help')}</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Button kind="primary" onClick={again}>{t('bk_again')}</Button>
        <Button onClick={() => ((window.location.hash = '#/'), again())}>{t('bk_home')}</Button>
        <Button onClick={() => void navigator.clipboard?.writeText(`${error.message}\n${(error.stack ?? '').slice(0, 1500)}`).catch(() => {})}>{t('bk_copy')}</Button>
      </div>
      <p className="m t3" dir="ltr">{error.message}</p>
    </div>
  )
}

/** One broken part says so in its own place; without this React takes the whole page away and leaves it black. */
export class Broken extends Component<{ children: ReactNode; /** Another chat or page: a fresh start. */ of?: string }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null }
  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }
  override componentDidUpdate(before: { of?: string }): void {
    if (before.of !== this.props.of && this.state.error) this.setState({ error: null })
  }
  override render(): ReactNode {
    return this.state.error ? <Said error={this.state.error} again={() => this.setState({ error: null })} /> : this.props.children
  }
}
