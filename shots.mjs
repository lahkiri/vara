import { createRequire } from 'node:module'
const pw=createRequire(import.meta.url)('/root/ktai-browser-engine/node_modules/playwright-core')
const q=process.env.Q??'',tall=/v=1/.test(q),ts=process.argv.slice(3).map(Number),out=process.argv[2]
const b=await pw.chromium.launch({executablePath:'/opt/ktai-chrome/chrome-linux64/chrome',args:['--no-sandbox','--disable-gpu','--force-color-profile=srgb','--font-render-hinting=none']})
const p=await (await b.newContext({viewport:tall?{width:1080,height:1920}:{width:1920,height:1080}})).newPage();p.on('pageerror',e=>console.log('ERR',e.message,e.stack?.split('\n')[1]));p.on('console',m=>m.type()!=='log'&&console.log(m.text()))
await p.goto('http://127.0.0.1:7801/film.html?'+q);await p.waitForFunction('window.READY',{timeout:20000}).catch(()=>console.log('not ready'))
for(const t of ts){await p.evaluate(x=>seek(x),t);await p.screenshot({path:`${out}/f${t.toFixed(2).padStart(5,'0')}.png`})}
await b.close()
