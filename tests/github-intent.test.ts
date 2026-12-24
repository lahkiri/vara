import { describe, expect, it } from 'vitest'
import { githubWish, repoIn } from '../src/github/intent.js'

describe('a wish to connect GitHub, in the person\'s own words', () => {
  it.each([
    'connect my repo', 'Connect my GitHub', 'connect github', 'connect my GitHub repo', 'Trying to connect my repo', 'how do I connect my github account?', 'link my repository please',
    'can you connect to my private repo', 'sign in to GitHub', 'log into github', 'I want to connect my repo to VARA', 'set up GitHub', 'open my repo', 'clone my private repo', 'hook up my github', 'I cannot open a terminal. connect my repo for me',
    'اربط GitHub', 'اربط مستودعي', 'اربط مستودعي على GitHub', 'ابي اربط الريبو حقي', 'ممكن تربط لي جيتهاب', 'كيف اربط حسابي على github', 'ربط المستودع', 'وصلني بجيت هاب', 'سجل دخولي في github', 'افتح مستودعي', 'اربط قيت هب', 'أريد ربط مستودعي بـ VARA',
  ])('hears it: %s', (t) => expect(githubWish(t)).not.toBeNull())

  it.each([
    'add a link to my GitHub in the README', 'add a github button to the footer', 'build a login form with GitHub OAuth', 'connect the button to the api', 'fix the repo map bug', 'what is in this repository?', "don't connect my github", 'why does the build fail?',
    'implement sign in with GitHub for our users', 'write a workflow for the repository', 'link the stylesheet to the page', 'review the pull request', 'اشرح لي كيف نُظّم هذا المستودع', 'أضف زر GitHub في الصفحة', 'شغّل الاختبارات', 'اربط الزر بالصفحة', 'لا تربط github',
  ])('leaves it to the model: %s', (t) => expect(githubWish(t)).toBeNull())

  it('takes the repository named, and tells a plain wish from one with more to do', () => {
    expect(githubWish('connect my repo acme/shop')).toEqual({ repo: 'acme/shop', only: true })
    expect(githubWish('connect my repo https://github.com/acme/shop.git')).toEqual({ repo: 'acme/shop', only: true })
    expect(githubWish('اربط مستودعي acme/shop')).toEqual({ repo: 'acme/shop', only: true })
    expect(githubWish('اربط مستودعي على GitHub')).toEqual({ only: true })
    expect(githubWish('connect my repo and fix the failing checkout test')?.only).toBe(false)
    expect(githubWish('اربط مستودعي ثم أصلح مشكلة السلة في الدفع')?.only).toBe(false)
  })

  it('a long message is work to read, not a button', () => {
    expect(githubWish(`connect my repo ${'and then change the colours '.repeat(12)}`)).toBeNull()
  })

  it('reads owner/name in every form an address has', () => {
    expect(repoIn('git@github.com:acme/shop.git')).toBe('acme/shop')
    expect(repoIn('https://github.com/acme/shop/tree/main')).toBe('acme/shop')
    expect(repoIn('see github.com/acme/my.site.')).toBe('acme/my.site')
    expect(repoIn('no repository here')).toBeUndefined()
  })
})
