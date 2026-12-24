import { describe, expect, it } from 'vitest'
import { browserWish } from '../src/browser/intent.js'

describe("a wish for a browser, in the person's own words", () => {
  it.each(['open a browser', 'Open the browser', 'start your browser please', 'can you open a browser?', 'launch browser', 'شغلي متصفح', 'شغل متصفح', 'شغّل المتصفح', 'افتح المتصفح', 'افتحلي براوزر', 'ممكن تفتح لي متصفح', 'ابي متصفح'])('opens it and says so: %s', (t) => expect(browserWish(t)).toEqual({ only: true }))
  it.each(['open a browser and find the price of a train to Tunis', 'شغلي متصفح وسوي كذا', 'شغلي متصفح وادخل ويكيبيديا', 'use the browser to check example.com', 'افتح المتصفح على wikipedia.org'])('opens it and goes on: %s', (t) => expect(browserWish(t)).toEqual({ only: false }))
  it.each(['open the page in the browser', 'fix the browser bug', 'write browser tests', 'open the browser console code and fix it', "don't open a browser", 'لا تفتح المتصفح', 'اعرض النتيجة في المتصفح', 'why is the browser slow?', 'make a game that runs in a browser', 'build the project, then run the linter and afterwards open a browser'])('leaves it to the model: %s', (t) => expect(browserWish(t)).toBeNull())
})
