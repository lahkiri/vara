"""The three pictures for the "Built with Claude" form: real screens of VARA, a headline, nothing else. python3 build.py"""
import sys, subprocess, os
sys.path.insert(0,'/root/vara-brand'); os.chdir('/root/vara-brand')
from kit import *
FC=open('/root/vara-brand/fonts.css').read()
OUT='/root/vara-bwc/'
def word(h,col='#ECEDEE'):
    _,d,ww=word_svg(col); return f'<svg width="{h*ww/160:.0f}" height="{h}" viewBox="0 0 {f(ww)} 160"><path fill="{col}" d="{d}"/></svg>'
BASE=f'''<style>{FC}
*{{box-sizing:border-box;margin:0}} html{{background:#0E0F10}} body{{width:1200px;height:675px;overflow:hidden}}
body{{background:#0E0F10!important;color:#ECEDEE;font-family:"IBM Plex Sans",sans-serif;-webkit-font-smoothing:antialiased;position:relative}}
h1{{font-weight:600;letter-spacing:-.018em;line-height:1.08}} p{{color:#ABADB1;font-weight:400;line-height:1.45}}
.win{{position:absolute;border-radius:12px;overflow:hidden;box-shadow:0 0 0 1px rgb(255 255 255/.12),0 30px 70px rgb(0 0 0/.6)}} .win img{{display:block;width:100%}}
.ph{{position:absolute;border-radius:30px;overflow:hidden;background:#151617;box-shadow:0 0 0 1px rgb(255 255 255/.2),0 0 0 7px #08090A,0 0 0 8px rgb(255 255 255/.14),0 34px 70px rgb(0 0 0/.75)}} .ph img{{display:block;width:100%}}
</style>'''
R='file:///root/vara-bwc/raw/'
hero=BASE+f'''
<div style="position:absolute;left:60px;top:54px">{word(30)}</div>
<div style="position:absolute;left:60px;top:190px;width:400px"><h1 style="font-size:52px">The coding<br>agent that<br>proves its work</h1>
<p style="font-size:20px;margin-top:22px;width:345px">In your terminal, your browser and on your Android phone. Open source, with the model you choose.</p></div>
<div class="win" style="left:478px;top:54px;width:676px;height:523px"><img src="{R}proof.png" style="width:838px;max-width:none;margin:0 0 0 -162px"></div>
<div class="ph" style="left:508px;top:306px;width:218px"><img src="{R}phone-proven-hd.png"></div>'''
proof=BASE+f'''
<div style="position:absolute;left:60px;top:54px">{word(30)}</div>
<div style="position:absolute;left:60px;top:226px;width:460px"><h1 style="font-size:56px">Done means proven</h1>
<p style="font-size:21px;margin-top:22px;width:400px">Each point has the check that shows it. What nobody checked is listed too.</p></div>
<div class="win" style="left:660px;top:28px;width:466px;height:619px"><img src="{R}proof.png" style="width:1090px;max-width:none;margin:-47px 0 0 -621px"></div>'''
ask=BASE+f'''
<div style="position:absolute;left:60px;top:54px">{word(30)}</div>
<div style="position:absolute;left:60px;top:226px;width:440px"><h1 style="font-size:56px">You decide what it may do</h1>
<p style="font-size:21px;margin-top:22px;width:390px">It says why, what it touches and where it connects, then waits for you.</p></div>
<div class="win" style="left:560px;top:29px;width:900px;height:616px"><img src="{R}approval.png" style="width:1290px;max-width:none;margin:-190px 0 0 -252px"></div>'''
for n,h in (('vara-1-hero',hero),('vara-2-proof',proof),('vara-3-approval',ask)):
    p=f'/root/vara-bwc/{n}.html'; open(p,'w').write('<!doctype html><meta charset=utf-8>'+h)
    subprocess.run(['/opt/ktai-chrome/chrome-linux64/chrome','--headless=new','--no-sandbox','--hide-scrollbars','--allow-file-access-from-files','--force-device-scale-factor=2','--window-size=1200,900','--virtual-time-budget=4000',f'--screenshot={OUT}{n}.png','file://'+p],stderr=subprocess.DEVNULL)
    from PIL import Image; im=Image.open(f'{OUT}{n}.png').convert('RGB').crop((0,0,2400,1350)); im.save(f'{OUT}{n}.png',optimize=True)
