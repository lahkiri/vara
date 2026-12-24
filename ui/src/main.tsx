import { createRoot } from 'react-dom/client'
import { App } from './components/App'
import { Broken } from './components/Broken'
import { applySize, savedPrefs } from './prefs'
import { applyDensity, applyFont, savedDensity, savedFont } from './theme'
import './fonts.css'
import './tokens.css'
import './app.css'
import './settings.css'
import './simple.css'

applyFont(savedFont())
applyDensity(savedDensity())
applySize(savedPrefs().size)
createRoot(document.getElementById('root')!).render(<Broken><App /></Broken>)
