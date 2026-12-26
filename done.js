// "Done": one word, one rod, one point. The rod is the text cursor and the logo's stroke; the point is the proof.
// Green is earned: nothing in the film is green before a check has passed. 120 BPM, a beat is half a second.
const c=document.getElementById('c'),g=c.getContext('2d'),W=1920,H=1080
const C={bg:'#0E0F10',paper:'#ECEDEE',t2:'#ABADB1',mut:'#8B8E93',dim:'#45484C',ok:'#5CC492',okL:'#1FA366',warn:'#E7B450',err:'#F08790',errL:'#B92B3A',ink:'#151617',light:'#F2F3F3',line:'#D9DBDC'}
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)),mix=(a,b,p)=>a+(b-a)*p
const bez=(x1,y1,x2,y2)=>x=>{if(x<=0)return 0;if(x>=1)return 1;let a=0,b=1,u=x;for(let i=0;i<24;i++){const v=3*(1-u)*(1-u)*u*x1+3*(1-u)*u*u*x2+u*u*u;if(v<x)a=u;else b=u;u=(a+b)/2}return 3*(1-u)*(1-u)*u*y1+3*(1-u)*u*u*y2+u*u*u}
const E={lin:x=>x,out:bez(.16,1,.3,1),in:bez(.7,0,.84,0),io:bez(.76,0,.24,1),cam:bez(.72,0,.1,1),pop:x=>x<=0?0:x>=1?1:1-Math.exp(-7*x)*Math.cos(10*x)*(1-x*x*x)}
const k=(t,a,b,e=E.out)=>e(clamp((t-a)/(b-a)))
const hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)),col=(a,b,p)=>{const x=hex(a),y=hex(b);return`rgb(${x.map((v,i)=>Math.round(mix(v,y[i],p)))})`}
const rnd=n=>{const x=Math.sin(n*127.1+311.7)*43758.5453;return x-Math.floor(x)}
const img=s=>new Promise(r=>{const i=new Image;i.onload=()=>r(i);i.src=s})
const [web,ask,term,phone]=await Promise.all(['done/proven.png','done/gate.png','term.png','phone.png'].map(img))
await Promise.all([document.fonts.load('500 40px Mono'),document.fonts.load('400 40px Mono'),document.fonts.load('600 40px Plex'),document.fonts.load('500 40px Plex')])

const mono=(s,w=500)=>`${w} ${s}px Mono`,sans=(s,w=600)=>`${w} ${s}px Plex`
const wide=(s,f,ls=0)=>{g.font=f;g.letterSpacing=ls+'px';const w=g.measureText(s).width;g.letterSpacing='0px';return w}
function text(s,x,y,f,color,{ls=0,align='left',a=1,stroke=0}={}){if(a<=0||!s)return;g.save();g.globalAlpha*=a;g.font=f;g.letterSpacing=ls+'px';g.textAlign=align;g.textBaseline='alphabetic'
  if(stroke){g.strokeStyle=color;g.lineWidth=stroke;g.lineJoin='round';g.strokeText(s,x,y)}else{g.fillStyle=color;g.fillText(s,x,y)}g.restore()}
const box=(x,y,w,h,color,r=0,a=1)=>{if(a<=0||w<=0||h<=0)return;g.save();g.globalAlpha*=a;g.fillStyle=color;g.beginPath();g.roundRect(x,y,w,h,r);g.fill();g.restore()}
const ring=(x,y,r,color,lw,a=1)=>{if(a<=0||r<=0)return;g.save();g.globalAlpha*=a;g.strokeStyle=color;g.lineWidth=lw;g.beginPath();g.arc(x,y,r,0,7);g.stroke();g.restore()}
const disc=(x,y,r,color,a=1)=>{if(a<=0||r<=0)return;g.save();g.globalAlpha*=a;g.fillStyle=color;g.beginPath();g.arc(x,y,r,0,7);g.fill();g.restore()}
const line=(x1,y1,x2,y2,color,lw,a=1)=>{if(a<=0)return;g.save();g.globalAlpha*=a;g.strokeStyle=color;g.lineWidth=lw;g.beginPath();g.moveTo(x1,y1);g.lineTo(x2,y2);g.stroke();g.restore()}
const clip=(x,y,w,h,f)=>{if(w<=0||h<=0)return;g.save();g.beginPath();g.rect(x,y,w,h);g.clip();f();g.restore()}
const fill=c=>box(0,0,W,H,c)
/** The rod: a text cursor that is also a measure (a vara is an old unit of length), so it carries a scale. */
function rod(x,y,h,color,{w=8,ticks=0,label='',a=1,side=1}={}){box(x-w/2,y,w,h,color,w/2,a);if(ticks>0){const n=Math.round(h/27);for(let i=1;i<n;i++){const long=i%5===0;line(x+side*w,y+i*h/n,x+side*(w+(long?26:13)*ticks),y+i*h/n,color,2,a*(long?.75:.4))}}
  if(label)text(label,x+side*(w+38),y+30,mono(25),color,{a:a*ticks,align:side>0?'left':'right'})}
const typed=(s,t,a,b)=>s.slice(0,Math.floor(clamp((t-a)/(b-a))*s.length+.0001))

// ---------- the lines: everyone says "done"
const SAY=[['agent: "','"'],['✓ ',''],['git commit -m "','"'],['return "','"'],['// ',', trust me'],['status = "','"'],['<b>','</b>'],['"All ','!"'],['log("','")'],['TODO → ',''],['echo ',''],['{ "state": "','" }'],['- [x] ',''],['# ',' :)'],['"Should be ','"'],['reply: "','."']]
const SEEN=['3 of 3','45 passed','exit 0','failed before','passes now','npm test','2 of 2','node --test','4 of 4','final code']
const F0=132,CW=wide('done',mono(F0)),ROW=176,COL=3300,XD=W/2-CW/2,BASE=H/2+42
/** One line of the wall. off: how hollow the word is (0 solid, 1 outline); ok: how proven it is. */
function say(i,col_,y,{bright=0,off=0,ok=0,z=1,ev=0,dim=1}={}){const s=SAY[((i%SAY.length)+SAY.length)%SAY.length],x=XD+col_*COL,side=col(C.dim,C.mut,bright)
  if(ev<1){text(s[0],x,y,mono(F0),side,{align:'right',a:(1-ev*.55)*dim});text(s[1],x+CW+(off>0||ok>0?96*Math.max(off,ok):0),y,mono(F0),side,{a:clamp(1-ev*4)*dim})}
  const solid=1-off*(1-ok);if(solid>0)text('done',x,y,mono(F0),col('#A9ABAE',C.paper,Math.max(bright,ok)),{a:solid*dim});if(solid<1)text('done',x,y,mono(F0),col('#5A5D61',C.paper,bright),{stroke:2.2/Math.sqrt(z),a:(1-solid)*dim})
  const px=x+CW+52,py=y-30;if(off>0&&ok<1)ring(px,py,24*E.pop(off),col('#5A5D61',C.paper,bright),4/Math.sqrt(z),dim);if(ok>0)disc(px,py,26*E.pop(ok),C.ok,dim)
  if(ev>0)text(SEEN[Math.floor(rnd(i*3.7+col_*9)*SEEN.length)],x+CW+130,y,mono(F0,400),C.t2,{a:clamp(ev*1.5-.5)*dim})}
/** Which line sits in the middle: a step a beat, faster while the camera pulls away. */
const step=t=>{let v=0;for(let i=0;i<4;i++)v+=k(t,i*.5-.02,i*.5+.3,E.io);return v+k(t,2,4.1,bez(.5,0,.5,1))*14}
function wall(t,z,pos,o){g.save();g.translate(W/2,H/2);g.scale(z,z);g.translate(-W/2,-H/2);const n=Math.ceil(H/z/ROW/2)+1,cols=z<.6?[-1,0,1]:[0]
  for(const q of cols)for(let r=-n;r<=n;r++){const i=Math.round(pos)+r,y=BASE+(i-pos)*ROW;say(i+q*5,q,y,o(i,q,Math.abs(i-pos),Math.hypot(q*2.2,(i-pos)/9)))}g.restore()}

const shots=[]
const shot=(a,b,f)=>shots.push([a,b,f])
// 0-4: the word, said by everyone; then how many say it
const Z=.165,zoomOut=t=>Math.exp(mix(0,Math.log(Z),k(t,2,3.9,E.cam)))
shot(0,4,t=>{fill(C.bg);const z=zoomOut(t),pos=step(t);wall(t,z,pos,(i,q,d)=>({z,bright:mix(clamp(1-d*1.2),.75,k(t,2.2,3.6)),dim:q?k(t,2.2,2.9):1}))
  const a=1-k(t,2,2.35,E.in);rod(XD+CW+26,H/2-86,172*mix(.0,1,k(t,.0,.35)),C.paper,{w:9,a,ticks:0})})
// 4-6.4: the question. The words lose their weight.
const Q='// did anything actually run?'
const hollow=(t,d)=>k(t,5.02+d*.17,5.26+d*.17,E.out)
shot(4,6.5,t=>{fill(C.bg);const zi=k(t,6,7,E.cam),z=Math.exp(mix(Math.log(Z),0,zi)),pos=step(4);const dd=mix(.55,.8,zi)*mix(1,.62,k(t,4,4.4))
  wall(t,z,pos,(i,q,d,far)=>({z,bright:mix(.35,clamp(1-d*1.2),zi),off:hollow(t,far),dim:dd}))
  const out=k(t,6,6.3,E.in),h=126*k(t,3.98,4.3);box(0,H/2-h/2,W,h,C.bg,0,1-out);line(0,H/2-h/2,W,H/2-h/2,'#2A2C2F',2,(1-out));line(0,H/2+h/2,W,H/2+h/2,'#2A2C2F',2,(1-out))
  const s=typed(Q,t,4.12,5.02),f=mono(56),x=W/2-wide(Q,f)/2;text(s.slice(0,3),x,H/2+18,f,C.mut,{a:1-out});text(s.slice(3),x+wide('// ',f),H/2+18,f,C.paper,{a:1-out});rod(x+wide(s,f)+12,H/2-36,72,C.paper,{w:6,a:(1-out)*(t>5.1&&Math.floor(t*4)%2?0:1)})})
// 6.4-8: into one of them; the rod selects it and it opens
shot(6.5,8,t=>{fill(C.bg);const z=Math.exp(mix(Math.log(Z),0,k(t,6,7,E.cam))),pos=step(4);wall(t,z,pos,(i,q,d,far)=>({z,bright:mix(.35,clamp(1-d*1.2),k(t,6,7,E.cam)),off:1,dim:mix(.68,.8,k(t,6,7))*(d<.5&&q===0?1:1)}))
  const x0=XD-14,w=CW+96+18,p=k(t,7.02,7.4,E.io),b=k(t,7.55,8,E.in);const y0=H/2-84,h=168
  if(p>0){const L=mix(x0,-60,b),R=mix(x0+w*p,W+60,b),T=mix(y0,-60,b),B=mix(y0+h,H+60,b);box(L,T,R-L,B-T,C.light);clip(L,T,R-L,B-T,()=>{g.save();g.translate(XD+CW/2,H/2);g.scale(1+b*2.1,1+b*2.1);g.translate(-(XD+CW/2),-H/2);text('done',XD,BASE,mono(F0),C.ink,{stroke:2.4,a:1-k(t,7.8,8)});ring(XD+CW+52,BASE-30,24,C.ink,4,1-k(t,7.8,8));g.restore()});rod(R+4,mix(y0-8,-60,b),mix(h+16,H+120,b),C.paper,{w:9,a:1-b})}
  else rod(x0-6,H/2-92,184*k(t,6.7,7),C.paper,{w:9})})

// 8-14: what proof is made of. One idea a bar, light and dark in turn.
const BIG=248,LS=-10
function guides(color,a,seed){for(let i=0;i<9;i++)line(i*240,0,i*240,H,color,1.5,a*k(seed,i*.02,.35+i*.02));for(let i=1;i<5;i++)line(0,i*216,W,i*216,color,1.5,a*k(seed,i*.03,.4+i*.03))}
/** Big letters that rise one by one behind their own line; the rod writes them. */
function big(s,x,y,t,a,color,{size=BIG,rodc=color,label='',hold=9,stroke=0,rodOff=false}={}){const f=sans(size),ls=LS*size/BIG;let end=x,n=0;clip(0,y-size*.86,W,size*1.13,()=>{for(let i=0;i<s.length;i++){const p=k(t,a+i*.026,a+i*.026+.34);const w=wide(s.slice(0,i),f,ls);if(p>0){text(s[i],x+w,y+(1-p)*size,f,color,{stroke});n=i+1}}})
  end=x+wide(s.slice(0,n),f,ls);if(!rodOff)rod(end+size*.1,y-size*.83,size*1.03*k(t,a-.05,a+.2),rodc,{w:10,ticks:k(t,a+.25,a+.55),label});return end}
shot(8,9.5,t=>{fill(C.light);guides(C.line,.9,t-8);big('Say what must',130,520,t,8.0,C.ink,{rodOff:t>8.55});if(t>8.5){const e=big('be true',130,800,t,8.55,C.ink,{rodOff:true});ring(e+44,772,27*k(t,8.85,9.15,E.pop),C.ink,8);rod(mix(e+30,e+118,k(t,8.8,9.05)),594,256,C.ink,{w:10,ticks:k(t,8.8,9.1),a:k(t,8.5,8.6)})}
  text('Tax is charged once when a coupon is applied',142,930,sans(40,500),'#62666A',{a:k(t,8.85,9.1)});
  const p=k(t,9.22,9.5,E.in);if(p>0){box(0,H*(1-p),W,H*p+2,C.bg)}})
shot(9.5,11,t=>{fill(C.bg);guides('#1D1F21',1,t-9.5)
  const cut=k(t,10,10.16,E.out)*(1-k(t,10.62,10.9,E.io)),y=560;const word=()=>big('See it fail.',130,y,t,9.5,C.paper,{rodOff:t>9.98});if(cut<=0)word();else{clip(0,0,W,y-92,()=>{g.save();g.translate(-46*cut,0);word();g.restore()});clip(0,y-92,W,H,()=>{g.save();g.translate(58*cut,8*cut);word();g.restore()});line(0,y-92,W,y-92,C.err,4,cut)}
  const s=typed('node --test src/checkout/coupons.test.ts',t,9.75,10.05);text('$ ',142,760,mono(42),C.mut,{a:k(t,9.7,9.8)});text(s,192,760,mono(42),C.t2);text('✕ 3 failed',142,836,mono(42),C.err,{a:k(t,10,10.08)});text('on the old code',430,836,mono(42),C.mut,{a:k(t,10.15,10.35)})
  if(t<9.98||t>10.3)rod(1754,300,460*k(t,9.5,9.8),C.paper,{w:10,ticks:k(t,9.8,10.1),side:-1,a:t<9.98?0:k(t,10.3,10.5)})
  const p=k(t,10.74,11,E.in);if(p>0)box(W*(1-p),0,W*p+2,H,C.light)})
// the same cart: the digits turn
const D0='125.32',D1='106.20'
shot(11,12.5,t=>{fill(C.light);guides(C.line,.9,t-11);const S=430,f=sans(S),ls=-16,dw=wide('0',f,ls),y=690,xs=[],w0=wide('$',f,ls);let x=140;text('$',x,y+(1-k(t,11,11.3))*60,f,C.ink,{ls,a:k(t,11,11.2)});x+=w0
  clip(0,y-S*.78,W,S*.84,()=>{for(let i=0;i<D0.length;i++){const dot=D0[i]==='.',w=dot?wide('.',f,ls):dw;if(dot)text('.',x,y+(1-k(t,11.06,11.4))*S,f,C.ink);else{const a=+D0[i],b=+D1[i],turns=((b-a+10)%10||10)+10*0,p=k(t,11.5+i*.055,11.95+i*.055,E.io),v=a+turns*p,n=Math.floor(v),fr=v-n,inn=(1-k(t,11+i*.03,11.36+i*.03))*S;const cc=col(C.errL,C.ink,p);g.save();text(String(n%10),x+dw/2+ls/2,y+inn-fr*S,f,cc,{align:'center'});if(fr>0)text(String((n+1)%10),x+dw/2+ls/2,y+S-fr*S,f,cc,{align:'center'});g.restore()}x+=w}})
  text('The same $100 cart, with a 10% coupon',150,860,sans(44,500),'#4C5053',{a:k(t,11.15,11.4)});const b=k(t,11.5,11.7);text('before the fix',150,250,mono(38),C.errL,{a:k(t,11.05,11.25)*(1-b)});text('after the fix',150,250,mono(38),C.ink,{a:b})
  rod(mix(120,1800,k(t,11.46,12.15,E.io)),200,600*k(t,11.2,11.5),C.ink,{w:10,ticks:k(t,11.3,11.6)})
  const p=k(t,12.24,12.5,E.in);if(p>0)box(0,0,W,H*p+2,C.bg)})
// 45 checks: the first green of the film
const DX=1010,DY=262,DG=104,at45=i=>({x:DX+(i%9)*DG,y:DY+Math.floor(i/9)*DG*1.33}),LASTI=22
shot(12.5,14,t=>{fill(C.bg);let n=0;const push=k(t,13.6,14.02,E.in),L=at45(LASTI),z=1+push*24;g.save();g.translate(mix(L.x,W/2,push),mix(L.y,H/2,push));g.scale(z,z);g.translate(-L.x,-L.y)
  for(let i=0;i<45;i++){const q=at45(i),on=12.72+Math.pow(i/44,.82)*.72,p=k(t,on,on+.22,E.pop);if(t>=on)n++;ring(q.x,q.y,30*k(t,12.5+(i%9)*.012,12.72+(i%9)*.012),'#3A3D40',4,1-clamp(p));if(t>=on)disc(q.x,q.y,32*p,C.ok)}
  text(String(n),120,650,sans(420),C.paper,{ls:-18});text('passed',142,800,sans(120,500),C.t2,{ls:-3,a:k(t,12.6,12.85)});text('$ npm test',148,890,mono(42),C.mut,{a:k(t,12.6,12.8)});g.restore()})

// 14-18: the same proof in three places
const PL=[{im:web,n:'Browser',w:1500,x:960},{im:term,n:'Terminal',w:1240,x:960},{im:phone,n:'Phone',w:560,x:960}],PY=330
function place(i,t=0){const p=PL[i],h=p.w*p.im.height/p.im.width,x=p.x-p.w/2,R=i===2?52:18;text(p.n,204,262,sans(236),C.ink,{ls:-9});disc(204+wide(p.n,sans(236),-9)+34,262-26,26,C.okL)
  text('Real interface, demo project',1716,262,mono(27,400),'#62666A',{align:'right'})
  g.save();g.shadowColor='rgba(20,24,28,.3)';g.shadowBlur=70;g.shadowOffsetY=24;box(x,PY,p.w,h,C.bg,R);g.restore();g.save();g.beginPath();g.roundRect(x,PY,p.w,h,R);g.clip();if(i===2){const q=p.w/p.im.width,up=k(t,16.95,17.6,E.cam)*760*q;g.drawImage(p.im,x,PY-up,p.w,h);g.drawImage(p.im,0,0,p.im.width,204,x,PY,p.w,204*q)}else g.drawImage(p.im,x,PY,p.w,h);g.restore()}
shot(14,18,t=>{fill(C.light);const s=PL[0].w/1280,dx=W/2-PL[0].w/2+625.5*s,dy=PY+31.5*s
  const inn=k(t,14.25,15.05,E.cam),z=Math.exp(mix(Math.log(5.2),0,inn)),fx=mix(dx+70,W/2,inn),fy=mix(dy,H/2,inn)
  const S1=k(t,15.4,15.86,E.io),S2=k(t,16.5,16.96,E.io),x1=mix(-60,W+60,S1),x2=mix(-60,W+60,S2)
  const scene=i=>{fill(C.light);place(i,t)}
  if(t<15.4){g.save();g.translate(W/2,H/2);g.scale(z,z);g.translate(-fx,-fy);box(fx-W,fy-H,2*W,2*H,C.light);place(0,t);g.restore()}
  else if(t<16.5){clip(x1,0,W-x1,H,()=>scene(0));clip(0,0,Math.max(0,x1),H,()=>scene(1));if(S1<1)rod(x1,-20,H+40,C.ink,{w:14,ticks:1})}
  else{clip(x2,0,W-x2,H,()=>scene(1));clip(0,0,Math.max(0,x2),H,()=>scene(2));if(S2<1)rod(x2,-20,H+40,C.ink,{w:14,ticks:1})}
  const q=k(t,14,14.5,E.cam);if(q<1){const r=mix(1300,4*s*z,q),ex=W/2+(dx-fx)*z,ey=H/2+(dy-fy)*z;disc(mix(W/2,ex,q),mix(H/2,ey,q),r,C.ok)}
  const o=k(t,17.72,18,E.in);if(o>0)box(0,0,W*o+2,H,C.bg)})

// 18-22: your rules
const RULE=[['npm test','allow',C.paper,C.ink],['npm install decimal.js','ask me',C.warn,C.ink],['git push --force','never',C.err,C.ink]]
shot(18,22,t=>{fill(C.bg);const zoom=k(t,20,20.62,E.cam),X=170,sz=72
  g.save();const zz=1+zoom*.9;g.translate(W/2,H/2);g.scale(zz,zz);g.translate(-mix(W/2,1430,zoom),-mix(H/2,560,zoom))
  text('You set the rules.',X,250,sans(104),C.paper,{ls:-4,a:(1-zoom)*k(t,18,18.25)})
  RULE.forEach((r,i)=>{const a=18.25+i*.5,y=430+i*180,s=typed(r[0],t,a,a+.3),f=mono(sz),w=wide(r[0],f),al=i===1?1:1-zoom;text(s,X,y,f,i===2?C.mut:C.paper,{a:al});if(t>=a&&t<a+.42)rod(X+wide(s,f)+14,y-62,80,C.paper,{w:7})
    const p=k(t,a+.34,a+.62,E.pop),vf=sans(52),vw=wide(r[1],vf)+64;line(X+w+36,y-22,mix(X+w+36,1750-vw-24,k(t,a+.28,a+.5)),y-22,'#3A3D40',3,al);if(t>a+.34){g.save();g.translate(1750-vw/2,y-22);g.scale(p,p);if(i===2){g.strokeStyle=C.err;g.lineWidth=4;g.globalAlpha=al;g.beginPath();g.roundRect(-vw/2,-44,vw,88,44);g.stroke();text(r[1],0,18,vf,C.err,{align:'center',a:1})}else{box(-vw/2,-44,vw,88,r[2],44,al);text(r[1],0,18,vf,r[3],{align:'center',a:al})}g.restore()}})
  g.restore()
  const c0=k(t,20.42,20.9,E.cam);if(c0>0){box(0,0,W,H,C.bg,0,k(t,20.42,20.75));const cw=416,ch=ask.height/ask.width*416,sc=mix(1.6,2.9,c0),w=cw*sc,h=ch*sc,x=W/2-w/2,y=H/2-h/2;for(let i=5;i>0;i--){g.save();g.globalAlpha=.5*c0*(1-i/6);g.strokeStyle=C.warn;g.lineWidth=1.5;g.beginPath();const o=i*46*c0;g.roundRect(x-o,y-o,w+2*o,h+2*o,24+o);g.stroke();g.restore()}
    g.save();g.globalAlpha=k(t,20.42,20.7);g.beginPath();g.roundRect(x,y,w,h,8*sc);g.clip();g.drawImage(ask,x,y,w,h);g.restore()
    const bx=x+55*sc,by=y+215*sc,m=k(t,20.8,21.3,E.io),px=mix(W+60,bx+30,m),py=mix(H-60,by+16,m),pr=k(t,21.4,21.5)*(1-k(t,21.52,21.7));ring(bx,by,mix(20,170,k(t,21.46,21.95)),C.paper,5,t>21.46?1-k(t,21.5,21.95):0)
    g.save();g.translate(px,py);const q=4.2*(1-.12*pr);g.scale(q,q);g.beginPath();g.moveTo(0,0);for(const[a,b]of[[0,17.2],[4.7,12.8],[7.6,19.4],[10.8,18],[7.9,11.5],[14.2,11.5]])g.lineTo(a,b);g.closePath();g.fillStyle='#fff';g.fill();g.strokeStyle=C.bg;g.lineWidth=1.3;g.lineJoin='round';g.stroke();g.restore()}
  const o=k(t,21.8,22,E.in);if(o>0)box(0,0,W,H,C.bg,0,o)})

// 22-25: everyone says it again, and now it holds
const wx=(q,z)=>W/2+(XD+q*COL+CW+52-W/2)*z,wy=(i,pos,z)=>H/2+(BASE+(i-pos)*ROW-30-H/2)*z
const PT={x:W/2+0,y:0},LG=1.72,LX=W/2-128*LG,LY=196,pt={x:LX+208*LG,y:LY+58.72*LG,r:34*LG}
shot(22,25.02,t=>{fill(C.bg);const z=Math.exp(mix(Math.log(.72),Math.log(Z),k(t,22.2,23.5,E.cam))),pos=22+k(t,22,24.4,E.lin)*1.5,fade=1-k(t,24.0,24.35,E.io)
  const okAt=far=>22.25+far*.42
  if(fade>0)wall(t,z,pos,(i,q,d,far)=>({z,off:1,ok:k(t,okAt(far),okAt(far)+.4),ev:k(t,okAt(far)+.12,okAt(far)+.45),bright:.5,dim:fade}))
  // every point keeps its thread and comes home
  const n=Math.ceil(H/z/ROW/2)+1;if(t>23.9)for(const q of[-1,0,1])for(let r=-n;r<=n;r++){const i=Math.round(pos)+r,x=wx(q,z),y=wy(i,pos,z),s=24.0+rnd(i*7+q*31)*.42,p=k(t,s,Math.min(s+.55,24.98),E.in);if(y<-20||y>H+20)continue
    const bend=(rnd(i+q*17)-.5)*260,qx=u=>{const m=1-u;return m*m*x+2*m*u*((x+pt.x)/2+bend)+u*u*pt.x},qy=u=>{const m=1-u;return m*m*y+2*m*u*((y+pt.y)/2-bend*.4)+u*u*pt.y};const a=Math.max(0,p-.28);if(p>0&&p<1){g.save();g.globalAlpha=.62;g.strokeStyle=C.ok;g.lineWidth=3;g.beginPath();for(let j=0;j<=12;j++){const u=mix(a,p,j/12);j?g.lineTo(qx(u),qy(u)):g.moveTo(qx(u),qy(u))}g.stroke();g.restore()}
    if(p<1)disc(qx(p),qy(p),34*z*(1+p*.5),C.ok)}
  const got=k(t,24.35,25,E.in);if(got>0)disc(pt.x,pt.y,pt.r*got,C.ok)})
// 25-29: the rod opens into the V, the point is already there
const MARK=new Path2D('M21.15 74.22A31 31 0 0 1 74.85 43.22L128 135.28L162.16 76.11Q164.16 72.65 165.54 76.4A46 46 0 0 0 213.91 104.34Q217.85 103.65 215.85 107.11L154.85 212.78A31 31 0 0 1 101.15 212.78Z')
const NAME=new Path2D('M1.88 21A14 14 0 0 1 26.12 7L90.21 118L154.3 7A14 14 0 0 1 178.54 21L102.33 153A14 14 0 0 1 78.09 153ZM135.82 139A14 14 0 0 0 160.07 153L224.16 42L288.24 153A14 14 0 0 0 312.49 139L236.28 7A14 14 0 0 0 212.03 7ZM372.37 146A14 14 0 0 1 344.37 146L344.37 14A14 14 0 0 1 372.37 14ZM358.37 0H404.37A51.62 51.62 0 0 1 404.37 103.24H358.37Z M372.37 28V75.24H404.37A23.62 23.62 0 0 0 404.37 28ZM382.24 96.24A14 14 0 0 1 406.49 82.24L439.26 139A14 14 0 0 1 415.01 153ZM459.01 139A14 14 0 0 0 483.26 153L547.35 42L611.43 153A14 14 0 0 0 635.68 139L559.47 7A14 14 0 0 0 535.22 7Z')
shot(25,29.6,t=>{fill(C.bg);
  // the lockup: the mark moves left, the name comes out from behind it
  const m=k(t,26,26.6,E.cam),sN=1.02,full=909.9*sN,s=mix(LG,.9615*sN,m),mx=mix(LX,W/2-full/2-16.35*sN,m),my=mix(LY,360-22.12*sN,m)
  const open=k(t,25,25.5,E.pop),bite=k(t,25.34,25.5),an=Math.PI/6*open,LEN=160,th=mix(9/LG,62,k(t,25,25.4)),bounce=1+.12*Math.sin(clamp((t-25)/.3)*Math.PI)
  g.save();g.translate(mx,my);g.scale(s,s);if(t<25.55){const drop=k(t,25,25.22);for(const sg of[-1,1]){g.save();if(sg>0){g.beginPath();g.rect(-400,-400,1200,1200);g.arc(208,58.72,46*bite,0,7,true);g.clip('evenodd')}line2(128,197.28,128+sg*Math.sin(an)*LEN*drop,197.28-Math.cos(an)*LEN*drop,th);g.restore()}}else{g.fillStyle=C.paper;g.fill(MARK)}
  g.restore();disc(mx+208*s,my+58.72*s,34*s*bounce,C.ok)
  if(m>0){const nx=W/2-full/2+272.35*sN,ny=360+20*sN;g.save();g.beginPath();g.rect(mx+262*s,ny-20,1200,240);g.clip();g.translate(nx-(1-m)*300,ny);g.scale(sN,sN);g.globalAlpha=k(t,26.2,26.5);g.fillStyle=C.paper;g.fill(NAME);g.restore()}
  const f=sans(76,600),a='Done means ',b='proven',ls=-2,wA=wide(a,f,ls),wB=wide(b,f,ls),x=W/2-(wA+wB+30)/2,y=725,s1=typed(a+b,t,26.6,27.25),sa=s1.slice(0,a.length),sb=s1.slice(a.length);text(sa,x,y,f,C.t2,{ls});text(sb,x+wA,y,f,C.paper,{ls});const p=k(t,27.5,27.8,E.pop)
  if(t>=26.55&&t<27.5)rod(x+wide(s1,f,ls)+12,y-62,80,C.paper,{w:7});if(t>=27.5)disc(x+wA+wB+17,y-9,12*p,C.ok)
  text('Free and open source.  github.com/lahkiri/vara',W/2,850,mono(34,400),C.mut,{align:'center',a:k(t,27.65,28)})})
function line2(x1,y1,x2,y2,w){g.strokeStyle=C.paper;g.lineWidth=w;g.lineCap='round';g.beginPath();g.moveTo(x1,y1);g.lineTo(x2,y2);g.stroke()}

window.seek=t=>{g.setTransform(1,0,0,1,0,0);g.globalAlpha=1;for(const[a,b,f]of shots)if(t>=a&&t<b){f(t);break}}
window.state=()=>String(performance.now());window.READY=true;seek(0)
