"""The score, 120 BPM. Every sound is a recording of a real instrument (VCSL, CC0). No whooshes, no dings:
each action on screen is played by an instrument, on the beat."""
import numpy as np,glob,re,os,sys
CUT=int(sys.argv[1]) if len(sys.argv)>1 else 30
# The same list as in film.js: what each cut keeps of the film, in film seconds. A note outside it is not played;
# one inside it rings on over the cut, as it would in a room.
KEEP={30:[(0,30)],15:[(0,3),(15,21.5),(24,25.5),(25.5,29.5)],6:[(1.5,3),(16.5,18.5),(26,28.5)]}[CUT]
def when(t):
    o=0.
    for a,b in KEEP:
        if a-1e-6<=t<b-1e-6: return o+t-a
        o+=b-a
    return None
SR=48000; D=float(sum(b-a for a,b in KEEP)); rng=np.random.default_rng(7)
os.chdir('/root/vara-film/snd'); L=int((D+3)*SR)
NAME={'C':0,'G':7,'F':5,'B':11}
def load(f):
    x=np.fromfile(f,'<f4').reshape(-1,2).astype(np.float64); m=abs(x).max(1); pk=m.max(); on=max(0,int(np.argmax(m>.09*pk))-48)
    x=x[on:]/pk; x[:24]*=np.linspace(0,1,24)[:,None]; x[-2400:]*=np.linspace(1,0,2400)[:,None]; return x
S={os.path.basename(f)[:-4]:load(f) for f in glob.glob('*.f32')}
def bank(rx):
    b={}
    for n,x in S.items():
        m=re.match(rx,n)
        if m: b[12*(int(m[2])+2)+NAME[m[1]]]=x
    return b
mar=bank(r'Marimba_hit_Outrigger_([CGFB])(\d)_med'); mas=bank(r'Marimba_hit_Outrigger_([CGFB])(\d)_soft'); pno=bank(r'Upright1_Sus_([CG])(\d)_vl2'); pns=bank(r'Upright1_Sus_([CG])(\d)_vl1')
buses={k:np.zeros((L,2)) for k in('mar','pno','drm','air','low')}
def put(bus,x,t,g,pan=0.,human=.0025):
    j=rng.normal(0,human) if t>.05 else 0.; t=when(t)
    if t is None: return
    i=int(max(0,t+j)*SR); n=min(len(x),L-i)
    if n>0: buses[bus][i:i+n]+=x[:n]*g*np.array([np.cos((pan+1)*np.pi/4),np.sin((pan+1)*np.pi/4)])*1.414
def pitched(b,m):
    k=min(b,key=lambda q:abs(q-m)); r=2**((m-k)/12); x=b[k]
    if r==1: return x
    p=np.arange(0,len(x)-2,r); i=p.astype(int); f=(p-i)[:,None]; return x[i]*(1-f)+x[i+1]*f
def env(x,hold,rel):
    n=int((hold+rel)*SR); x=x[:n].copy(); h=int(hold*SR)
    if len(x)>h: x[h:]*=np.exp(-np.arange(len(x)-h)/SR/(rel/4))[:,None]
    return x
def M(m,t,v=.7,pan=0.,hold=None):
    x=pitched(mar if v>.45 else mas,m); x=env(x,hold,.12) if hold else x; put('mar',x,t,v**1.4*.62,pan)
def P(m,t,v=.6,hold=6.,pan=0.,rel=.5,human=.003): put('pno',env(pitched(pno if v>.42 else pns,m),hold,rel),t,v**1.3*.55,pan,human)
def chord(ns,t,v=.6,hold=2.,roll=.012,**k):
    for i,n in enumerate(ns): P(n,t+i*roll,v*(1 if i else 1.06),hold,(-.25+.5*i/max(1,len(ns)-1)),**k)
cnt={}
def rr(*names):
    k=names[0]; cnt[k]=cnt.get(k,-1)+1; return S[names[cnt[k]%len(names)]]
kick=lambda t,v=.8:(put('low',rr('BDrumNew_hit_v3_rr1_Sum','BDrumNew_hit_v3_rr2_Sum'),t,v*.75),put('drm',rr('Cajon_hit1_f_rr1','Cajon_hit1_f_rr2'),t,v*.42))
boom=lambda t,v=.9:(put('low',rr('BDrumNew_hit_v5_rr1_Sum','BDrumNew_hit_v5_rr2_Sum'),t,v*.95),put('drm',S['Cajon_hit1_fff_rr1'],t,v*.35))
slap=lambda t,v=.6:put('drm',rr('Cajon_hit3_mp_rr1','Cajon_hit3_f_rr1','Cajon_hit3_mp_rr2','Cajon_hit3_f_rr2'),t,v*.5,.12)
ghost=lambda t,v=.3:put('drm',rr('Cajon_hit2_pp_rr1','Cajon_hit2_pp_rr2','Cajon_hit2_mp_rr1'),t,v*.42,-.15)
def clap(t,v=.7):
    for j,(p,d) in enumerate(((-.45,0),(.4,.006),(0,.011))): put('drm',rr('Clap_rr1','Clap_rr3','Clap_rr5','Clap_rr2','Clap_rr4'),t+d,v*(.34 if j<2 else .26),p)
snap=lambda t,v=.6:put('drm',rr('SoloClap_vl2','SoloClap_vl3'),t,v*.42,.2)
wood=lambda t,v=.5,p=.3:put('drm',rr('wood_click_pp_rr1','wood_click_pp_rr2','wood_click_pp_rr3'),t,v*.4,p)
tick=lambda t,v=.6,p=0:put('drm',S['wood_click3_vl2'],t,v*.5,p)
def shake(a,b,v=.3,div=.125):
    i=0;t=a
    while t<b-1e-6:
        dn=i%2==0; acc=(1. if i%4==2 else .72 if dn else .48); put('air',rr('Mid_ShakerHighFaster_Down_rr1','Mid_ShakerHighFaster_Down_rr2') if dn else rr('Mid_ShakerHighFaster_Up_rr1','Mid_ShakerHighFaster_Up_rr2'),t+(.012 if not dn else 0),v*acc,-.35); i+=1;t=a+i*div
conga=lambda n,t,v=.5,p=.25:put('drm',rr(*n),t,v*.42,p)
hi=('Quinto_HitN_v2_rr1_Sum','Quinto_HitN_v2_rr2_Sum');md=('Conga_HitN_v2_rr1_Sum','Conga_HitN_v2_rr2_Sum');lo=('Tumba_HitN_v3_rr1_Sum','Tumba_HitN_v3_rr2_Sum')
def ost(a,b,notes,v=.5,div=.125,pat=None):
    i=0;t=a
    while t<b-1e-6:
        n=notes[i%len(notes)]
        if n is not None:
            acc=1. if i%8==0 else .86 if i%4==0 else .62; M(n,t,v*acc*rng.uniform(.93,1.05),.28*np.sin(i*.9),.22)
        i+=1;t=a+i*div
_=None
# --- 0 to 3: four claims, four dry hits; then the demand, and air
P(38,0,.8,.42,rel=.12,human=0);P(50,0,.7,.42,rel=.12,human=0);put('drm',S['Cajon_hit1_f_rr1'],0,.5)
for t,n in((.75,50),(1.125,53),(1.5,57)): M(n+12,t,.62,0,.10); tick(t,.55); P(n,t,.5,.10,rel=.06)
boom(2.0,.8);P(26+12,2.0,.8,3.2);P(50,2.0,.62,3.2);P(57,2.012,.5,3.2);P(65,2.02,.45,3.0)
# --- 3 to 5.5: the dot opens
for i,t in enumerate((3.0,3.25,3.5,3.625,3.75,3.875)): M(74,t,.34+.04*i,.1,.2)
ost(4.0,5.5,[62,_,69,74,_,69,77,_],.5);shake(4.5,5.5,.16);kick(4.5,.62);chord([50,57,64,65],4.5,.5,1.6);ghost(5.0,.5);ghost(5.25,.4);kick(5.375,.4)
# --- 5.5 to 11.5: finds, tests, fixes
def bar(t,bass,ch,notes,lvl):
    kick(t,.78);kick(t+.75,.42);kick(t+1.25,.55);slap(t+.5,.62);slap(t+1.5,.68)
    for g in(.375,.875,1.125,1.625,1.875): ghost(t+g,.42)
    P(bass,t,.62,1.75);P(bass+12,t+.75,.36,.4);chord(ch,t+.004,.4*lvl,1.7);P(ch[-1]+0,t+1.25,.34*lvl,.6);ost(t,t+2,notes,.56*lvl);shake(t,t+2,.2)
bar(5.5,38,[57,64,65],[62,_,69,74,_,69,77,69],.9)
bar(7.5,34,[57,62,65],[62,_,65,74,_,69,77,74],1.)
bar(9.5,36,[55,62,64],[64,_,67,74,_,67,79,74],1.06)
for t in(6.25,6.5): M(81,t,.42,.35,.25)
M(86,7.0,.45,.35,.3);M(81,7.95,.44,.35,.25)
P(41,8.75,.62,.5,rel=.2);P(40,8.752,.55,.5,rel=.2);tick(8.75,.8)              # the test fails: a half step, once
for i,t in enumerate((10.4,10.505,10.61,10.715,10.82)): M((76,79,81,84,86)[i],t,.46+.03*i,.3,.3)   # one note per added line
for i in range(4): conga((hi,md,md,lo)[i],11.0+i*.125,.4+.08*i)
# --- 11.5 to 15: amber. Everything stops and waits.
boom(11.5,.75);chord([45,52,57,62],11.5,.55,3.0);P(33,11.5,.55,3.0)
for i in range(11): wood(12.0+i*.25,.62 if i%2==0 else .36,.25 if i%2==0 else -.25)
for t,n in((12.3,69),(12.44,71),(12.58,74),(12.72,76),(12.86,81)): M(n,t,.36,.3,.3)
put('drm',S['wood_click2_mp'],14.46,.62);put('drm',S['Cajon_hit1_f_rr2'],14.46,.30);P(57,14.62,.3,.3,rel=.2)
# --- 15 to 18.5: not proven yet, then one, two, three
P(38,15.0,.42,1.5);P(50,15.01,.3,1.4)
for i in range(4): wood(15.5+i*.25,.3)
for t,ns,c in((16.5,[41,53,60],0),(17.0,[43,55,62],1),(17.5,[45,57,64],2)):
    kick(t,.6+.1*c);[P(n,t+j*.006,.52+.05*c,.46,rel=.25) for j,n in enumerate(ns)];M(ns[-1]+12,t,.62,0,.5);M(ns[-1]+24,t,.38,.2,.4);snap(t,.4+.12*c)
boom(18.0,.85);chord([41,53,60,64,67,72],18.0,.68,1.0,roll=.016);M(84,18.0,.62,0,.6);M(89,18.05,.5,.2,.6);clap(18.0,.62)
for i in range(8): conga((lo,lo,md,lo,md,md,hi,hi)[i],18.5+i*.125,.30+.07*i,.3-.08*i)
# --- 19.5 to 25.5: proven
def big(t,bass,ch,notes,fill=False):
    kick(t,.92);kick(t+.75,.55);kick(t+1.0,.62);kick(t+1.375,.45);clap(t+.5,.72);clap(t+1.5,.78)
    for g in(.25,.625,.875,1.25,1.625,1.875): ghost(t+g,.5)
    P(bass,t,.7,1.8);P(bass+12,t+.375,.42,.3);P(bass+12,t+1.0,.44,.4);chord(ch,t+.004,.56,1.0);chord(ch,t+.75,.4,.3,rel=.2);chord(ch,t+1.375,.42,.6);ost(t,t+2,notes,.66);shake(t,t+2,.27);conga(md,t+.875,.3);conga(hi,t+1.75,.34)
big(19.5,41,[57,60,64,67],[65,_,72,77,_,72,81,79])
for i in range(8): M(96-[0,2,4,7,9,12,14,16][i],19.62+i*.105,.40+.01*i,.4-.1*i,.2)      # the digits come down
M(89,20.5,.6,.1,.5);M(84,20.5,.6,-.1,.5);clap(20.5,.4)
big(21.5,34,[57,62,65,69],[65,_,69,74,_,69,81,77])
big(23.5,36,[58,60,64,67],[64,_,67,72,_,67,79,76])
for t,n in((21.72,86),(22.5,84),(23.25,88),(24.0,91)): M(n,t,.55,.2,.35);snap(t,.5)
for i in range(4): conga((md,hi,md,lo)[i],25.0+i*.125,.42+.06*i)
# --- 25.5 to 30: the mark. The dot goes down one arm and up the other.
boom(25.5,.9);chord([29,41,48,57],25.5,.6,2.0)
for t,n in((26.35,81),(26.5,77),(26.62,72),(26.74,69),(26.86,72),(26.98,77),(27.1,81)): M(n,t,.42,(n-75)/20,.4)
boom(27.25,.72);chord([29,41,53,60,64,67],27.25,.62,2.6,roll=.02);M(84,27.25,.6,0,.9);M(89,27.27,.5,.15,.9)
M(79,27.75,.36,-.2,.6);M(84,28.25,.34,.2,.6);M(88,28.5,.28,.1,.8)
# --- what a cut needs so that a new picture does not enter in silence
if CUT==15: P(36,24.0,.66,1.4);P(48,24.0,.4,.5);chord([58,60,64,67],24.004,.5,1.3)
if CUT==6: chord([29,41,48,57],26.0,.55,1.4)
# --- mix
def fft_filter(x,lo=None,hi=None,o=2):
    n=1<<int(np.ceil(np.log2(len(x)+4096)));F=np.fft.rfft(x,n,axis=0);f=np.fft.rfftfreq(n,1/SR);g=np.ones_like(f)
    if lo: g*=1/np.sqrt(1+(lo/np.maximum(f,1e-3))**(2*o))
    if hi: g*=1/np.sqrt(1+(f/hi)**(2*o))
    return np.fft.irfft(F*g[:,None],n,axis=0)[:len(x)]
def room(x,t60,pre,hi,lo=220):
    n=int(t60*1.3*SR);ir=rng.normal(0,1,(n,2))*np.exp(-6.9*np.arange(n)/SR/t60)[:,None];ir[:int(.004*SR)]*=.2;ir=fft_filter(ir,lo,hi);ir/=np.sqrt((ir**2).sum(0));p=int(pre*SR)
    N=1<<int(np.ceil(np.log2(len(x)+n+p)));return np.roll(np.fft.irfft(np.fft.rfft(x,N,axis=0)*np.fft.rfft(ir,N,axis=0),N,axis=0),p,axis=0)[:len(x)]
b=buses;b['pno']=fft_filter(b['pno'],38,5200,1);b['mar']=fft_filter(b['mar'],90,None,1);b['drm']=fft_filter(b['drm'],70,None,1);b['air']=fft_filter(b['air'],2500,13000,1);b['low']=fft_filter(b['low'],32,900,1)
dry=b['mar']*1.0+b['pno']*1.05+b['drm']*1.0+b['air']*.55+b['low']*.9
wet=room(b['mar']*.9+b['pno']*.55+b['drm']*.5+b['air']*.3,1.5,.018,6500)*.20+room(b['drm']+b['mar']*.4,.35,.004,9000,300)*.16
x=dry+wet
def comp(x,th=.32,ratio=2.2,att=.012,rel=.16):
    e=abs(x).max(1);n=240;fr=e[:len(e)//n*n].reshape(-1,n).max(1);y=np.zeros_like(fr);a=np.exp(-n/SR/att);r=np.exp(-n/SR/rel);v=0
    for i,q in enumerate(fr): v=(a if q>v else r)*v+(1-(a if q>v else r))*q;y[i]=v
    g=np.where(y>th,(y/th)**(1/ratio-1),1.);return x*np.interp(np.arange(len(x)),np.arange(len(g))*n+n/2,g)[:,None]
x/=np.percentile(abs(x),99.95)
ride=[(0,.86),(2.9,.8),(4.4,.62),(9.4,.72),(11.4,.78),(11.5,.95),(14.9,.9),(16.4,.86),(17.9,1.0),(19.4,.95),(19.5,1.16),(25.4,1.2),(25.5,1.1),(30,1.15),(33,1.15)]
if CUT!=30: ride=sorted([(when(t),v) for t,v in [(a,np.interp(a,*zip(*ride))) for a,_ in KEEP]+[(b-.02,np.interp(b-.02,*zip(*ride))) for _,b in KEEP]+ride if when(t) is not None])
x=comp(x,.42,1.7);x*=np.interp(np.arange(len(x))/SR,*zip(*ride))[:,None];x=np.tanh(x*1.05)/np.tanh(1.05)
x=x[:int(D*SR)];x[-int(.35*SR):]*=np.linspace(1,0,int(.35*SR))[:,None]**1.5;x*=.89/abs(x).max()
import wave
w=wave.open('/root/vara-film/score%s.wav'%('' if CUT==30 else f'-{CUT}'),'wb');w.setnchannels(2);w.setsampwidth(3);w.setframerate(SR)
q=(np.clip(x,-1,1)*8388607).astype('<i4').reshape(-1);w.writeframes(q.view(np.uint8).reshape(-1,4)[:,:3].tobytes());w.close()
rms=[20*np.log10(np.sqrt((x[int(i*SR/2):int((i+1)*SR/2)]**2).mean())+1e-9) for i in range(int(D*2))];print(' '.join(f'{i/2:.1f}:{v:.0f}' for i,v in enumerate(rms)))
