// node render.mjs <from frame> <to frame> <out.mkv> [page width height]: 60 fps, 16 samples over a 180 degree shutter (motion blur)
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
const pw=createRequire(import.meta.url)(process.env.PW??'playwright-core')
const [a,b,out,page='film.html',W='1920',H='1080']=process.argv.slice(2),A=+a,B=+b,S=+(process.env.SAMPLES??16),FPS=60,K=+(process.env.SCALE??1)
const br=await pw.chromium.launch({executablePath:process.env.CHROME??'/usr/bin/google-chrome',args:['--no-sandbox','--disable-gpu','--force-color-profile=srgb','--font-render-hinting=none']})
const p=await (await br.newContext({viewport:{width:+W,height:+H},deviceScaleFactor:K})).newPage();p.on('pageerror',e=>{console.log('ERR',e.message);process.exit(1)})
await p.goto('http://127.0.0.1:7801/'+page);await p.waitForFunction('window.READY')
const cdp=await p.context().newCDPSession(p)
const ff=spawn('ffmpeg',['-y','-loglevel','error','-threads','2','-f','image2pipe','-c:v','png','-framerate',String(FPS*S),'-i','-','-vf',`format=gbrp,tmix=frames=${S},select='not(mod(n-${S-1},${S}))',setpts=N/${FPS}/TB,scale=out_color_matrix=bt709:out_range=tv,format=yuv444p`,'-r',String(FPS),'-c:v','libx264','-preset','veryfast','-crf','8','-colorspace','bt709',out],{stdio:['pipe','inherit','inherit']})
let prev='',buf=null,shots=0;const t0=Date.now()
for(let f=A;f<B;f++)for(let s=0;s<S;s++){const t=f/FPS+s/S/(FPS*2);const st=await p.evaluate(x=>{seek(x);return state()},t);if(st!==prev||!buf){buf=Buffer.from((await cdp.send('Page.captureScreenshot',{format:'png',optimizeForSpeed:true})).data,'base64');prev=st;shots++}
  if(!ff.stdin.write(buf))await once(ff.stdin,'drain')}
ff.stdin.end();await once(ff,'close');console.log(A,B,'shots',shots,((Date.now()-t0)/1000).toFixed(0)+'s');await br.close()
