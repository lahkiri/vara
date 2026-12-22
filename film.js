const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)]
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)), mix=(a,b,p)=>a+(b-a)*p
// ---------- eases
const bez=(x1,y1,x2,y2)=>x=>{if(x<=0)return 0;if(x>=1)return 1;let a=0,b=1,u=x;for(let i=0;i<28;i++){const v=3*(1-u)*(1-u)*u*x1+3*(1-u)*u*u*x2+u*u*u;if(v<x)a=u;else b=u;u=(a+b)/2}return 3*(1-u)*(1-u)*u*y1+3*(1-u)*u*u*y2+u*u*u}
const E={lin:x=>clamp(x),out:bez(.16,1,.3,1),in:bez(.7,0,.84,0),io:bez(.76,0,.24,1),cam:bez(.72,0,.08,1),soft:bez(.45,0,.15,1),spring:x=>{x=clamp(x);return x===0?0:x===1?1:1-Math.exp(-7.2*x)*Math.cos(9.5*x)*(1-x*x*x)}}
const k=(t,a,b,e=E.out)=>e(clamp((t-a)/(b-a)))
const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)), col=(a,b,p)=>{const x=rgb(a),y=rgb(b);return`rgb(${x.map((v,i)=>Math.round(mix(v,y[i],p))).join(',')})`}
const C={bg:'#0E0F10',txt:'#ECEDEE',t2:'#ABADB1',mut:'#8B8E93',ok:'#5CC492',warn:'#E7B450',run:'#A695FF',ink:'#131415',light:'#F2F3F3'}
// ---------- the frame: 16:9 as made, or 9:16 laid out again (?v=1); and the short cuts (?cut=15, ?cut=6)
const Q=new URLSearchParams(location.search),VT=Q.get('v')==='1',CUT=+(Q.get('cut')??30),o=(wide,tall)=>VT?tall:wide,CXM=o(960,540)
if(VT){$('#stage').style.width='1080px';$('#stage').style.height='1920px';Object.assign($('#note').style,{left:'84px',top:CUT===30?'1430px':'1488px',fontSize:'30px'})}
/** What each cut keeps of the film, in film seconds. The score is cut from the same list (music.py). */
const KEEP={30:[[0,30]],15:[[0,3],[15,21.5],[24,25.5],[25.5,29.5]],6:[[1.5,3],[16.5,18.5],[26,28.5]]}[CUT]
let last=''; const st=(el,o)=>{for(const p in o){const v=String(o[p]);if(el['_'+p]!==v){el['_'+p]=v;el.style[p]=v}}}
const show=(el,on)=>st(el,{display:on?'block':'none'})

// ---------- words: every letter on its own, behind a mask, ending in the dot
const words=[]
function word(host,text,{x,y,size,fit,color=C.txt,weight=600,family,gap=.085,track}){
  const el=document.createElement('div');el.className='w';if(family)el.style.fontFamily=family;if(track!==undefined)el.style.letterSpacing=track+'em';el.style.fontWeight=weight;el.style.color=color
  for(const ch of text){const s=document.createElement('span');s.textContent=ch===' '?' ':ch;el.append(s)}
  el.append(document.createElement('b'));$(host).append(el)
  const set=f=>{el.style.fontSize=f+'px'};set(size??300)
  const wide=()=>{const r=document.createRange();r.setStartBefore(el.firstChild);r.setEndAfter(el.lastChild);return r.getBoundingClientRect().width}
  if(fit){size=300*fit/wide();set(size)}
  el.style.left='0px';el.style.top='0px';const base=$('b',el).getBoundingClientRect().bottom, left=el.children[0].getBoundingClientRect().left
  el.style.left=(x-left)+'px';el.style.top=(y-base)+'px'
  const w={el,L:$$('span',el),size,right:x+wide()+size*(-(track??-.045)*-1)*0,x,y};w.end=x+wide();words.push(w);return w}
function play(w,t,a,b,{step=.022,din=.62,dout=.3,from=1,ostep=.012}={}){
  const on=t>=a-.001&&t<b+dout+ostep*w.L.length;show(w.el,on);if(!on)return
  w.L.forEach((s,i)=>{const p=k(t,a+i*step,a+i*step+din,E.out),q=k(t,b+i*ostep,b+i*ostep+dout,E.in);st(s,{transform:`translateY(${((1-p)*118*from-q*118)}%)`})})}
const full=(w,r)=>({x:w.end+w.size*.085+r*.82,y:w.y-r,r})

// ---------- camera over a real screen: css point (cx,cy) sits at (sx,sy) at zoom z
const cam=(el,z,cx,cy,sx,sy)=>st(el,{transform:`matrix(${z.toFixed(5)},0,0,${z.toFixed(5)},${(sx-cx*z).toFixed(3)},${(sy-cy*z).toFixed(3)})`})
const move=(ks,t)=>{let i=0;while(i<ks.length-1&&t>=ks[i+1].t0)i++;const a=ks[Math.max(0,i-0)],p0=ks[i-1];if(i===0)return ks[0];const p=k(t,a.t0,a.t1,a.e??E.cam);const o={};for(const n of['cx','cy','sx','sy'])o[n]=mix(p0[n],a[n],p);o.z=Math.exp(mix(Math.log(p0.z),Math.log(a.z),p));return o}
const doc=id=>$('#'+id).contentDocument, at=(e)=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height,cx:r.x+r.width/2,cy:r.y+r.height/2}}
const row=(e,p,dy=12)=>st(e,{opacity:p.toFixed(4),transform:`translateY(${((1-p)*dy).toFixed(3)}px)`})

await document.fonts.ready; await document.fonts.load('600 100px Plex');await document.fonts.load('500 40px Mono')
await new Promise(r=>document.readyState==='complete'?r():addEventListener('load',r))
for(const i of'ABCDW')await doc(i).fonts.ready

// ---------- words
const X=o(150,84),BY=o(742,1010),W=o(1370,770),R0=o(54,34)
const hook=['Done','Fixed','Works','Trust me'].map(s=>word('#titles',s,{x:X,y:BY,fit:W})), prove=word('#titles','Prove it',{x:X,y:BY,fit:W})
const P0={x:X+W+o(48,30)+R0,y:BY-R0,r:R0}
const V=o(164,172),VX=o(112,84),VY=o(600,470),r1=15,T1=o(486,420),T2=o(640,580),TS=o(124,140)
const finds=word('#titles','Finds it',{x:VX,y:VY,size:V}),tests=word('#titles','Tests it',{x:VX,y:VY,size:V}),fixes=word('#titles','Fixes it',{x:VX,y:VY,size:V})
const risk=word('#titlesA','Risky step?',{x:VX,y:T1,size:TS,color:C.ink}),asks=word('#titlesA','It asks',{x:VX,y:T2,size:TS,color:C.ink})
const ev=word('#titles','Every point,',{x:VX,y:T1,size:TS}),chk=word('#titles','checked',{x:VX,y:T2,size:TS})
const cap=word('#green','The same $100 cart, with a 10% coupon',{x:o(150,84),y:o(300,640),size:50,color:C.ink,weight:500,track:-.02})
const bef=word('#green','Before the fix',{x:o(150,84),y:o(880,1090),size:o(50,56),color:C.ink,weight:500,track:-.02}),aft=word('#green','After the fix',{x:o(150,84),y:o(880,1090),size:o(50,56),color:C.ink,weight:500,track:-.02})
const o3=150
const dn=['Browser','Terminal','Phone'].map(s=>word('#titles2',s,{x:VX,y:o(192,420),size:o(128,o3),color:C.ink})), three=word('#titles2','One agent. All three',{x:VX,y:o(192,420),size:o(128,98),color:C.ink})
const line1=word('#end','Open source. Your own key.',{x:0,y:o(742,1120),size:o(52,58),color:C.t2,weight:500,track:-.02}),url=word('#end','github.com/lahkiri/vara',{x:0,y:o(842,1216),size:o(40,46),color:C.txt,weight:500,family:'Mono',track:-.01})
for(const w of[line1,url]){const d=CXM-(w.end-w.x)/2;w.el.style.left=parseFloat(w.el.style.left)+d+'px'}

// ---------- screen A: the work
const A=doc('A'),aDot=$('.top-state .dot',A);aDot.style.visibility='hidden';$('.wb-nav',A).style.filter='grayscale(1)'
const aRows=$$('.thread > *',A),aChrome=[$('.wb-nav',A),$('header.top',A),$('.work',A),$('.cmp',A),$('.splitter',A)]
const [aYou,aRead,aRun,aSay,aAdd,aFail,aBusy]=aRows
const p=$('p',aSay),txt=p.textContent;p.textContent='';const sayW=txt.split(/(?<= )/).map(w=>{const s=A.createElement('span');s.textContent=w;p.append(s);return s})
const under=A.createElement('i');under.style.cssText='position:absolute;height:1.6px;border-radius:2px;background:#A695FF;transform-origin:0 50%;z-index:9';A.body.append(under)
const uw=sayW.slice(sayW.findIndex(s=>/already/.test(s.textContent)),sayW.findIndex(s=>/tax\. ?$/.test(s.textContent))+1).map(at),u0=uw[0],uSame=uw.filter(u=>Math.abs(u.y-u0.y)<2),uL=uSame.at(-1)
Object.assign(under.style,{left:u0.x+'px',top:(u0.y+u0.h+.5)+'px',width:(uL.x+uL.w-u0.x-3)+'px'})
const aSheet=$('.sheet',A),aApp=$('.app',A),rA=aRows.map(at)
const sheetStyle=A.createElement('style');sheetStyle.textContent='.app{background:rgb(14 15 16/var(--s,1))!important;border-radius:10px;box-shadow:0 0 0 1px rgb(255 255 255/calc(var(--s,1)*.09))}.sheet{background:rgb(21 22 23/var(--s,1))!important}.sheet::after{opacity:var(--s,1)!important}';A.head.append(sheetStyle)

// ---------- screen B: the change
const B=doc('B');$('.wb-nav',B).style.visibility='hidden';for(const s of['header.top','.talk','.tabs','.splitter'])$$(s,B).forEach(e=>e.style.visibility='hidden')
const bs=B.createElement('style');bs.textContent='.app,.sheet,.work,.diff,.dh{background:transparent!important}.sheet::after{display:none}.sheet,.wb-editors,.wb-editor,.session,.split,.work,.diff,.diff *:not(.dl):not(.dl *){overflow:visible!important}.work{border:0!important;box-shadow:none!important}';B.head.append(bs)
$$('.work *',B).forEach(e=>{if(e.matches('.tree, .tree *, .tree-sum, .diff-note'))e.style.visibility='hidden'})
const body=$('.diff-body',B),dls=$$('.dl',body),fold=$$('.fold',body);$$('.diff-body',B).slice(1).forEach(e=>e.style.display='none');$$('.dh',B).slice(1).forEach(e=>e.style.display='none')
const dl=dls.map((e,i)=>({e,h:e.offsetHeight,a:e.classList.contains('a'),d:e.classList.contains('d'),i}));const bb=at(body)
dl.forEach(o=>{o.e.style.overflow='hidden';o.e.style.width='540px'})
const adds=dl.filter(o=>o.a),dels=dl.filter(o=>o.d)
const bh=at($('.dh',B))

// ---------- screen C: the question
const CD=doc('C'),gate=$('.gate',CD);const cs=CD.createElement('style');cs.textContent='*{visibility:hidden}.gate,.gate *{visibility:visible}.gate{background:#1C1D1F!important;box-shadow:0 18px 50px rgb(0 0 0/.35)!important}.app,.app *{overflow:visible!important}.icon-btn{visibility:hidden!important}';CD.head.append(cs);{const y=gate.getBoundingClientRect().y;$('.thread',CD).style.transform=`translateY(${200-y}px)`}
const g=at(gate),allow=$('.btn-primary',gate),al=at(allow),gBits=[$('.gate-head',gate),$('.gate-cmd',gate),...(()=>{const f=[...$('.facts',gate).children],o=[];for(let i=0;i<f.length;i+=2)o.push([f[i],f[i+1]]);return o})(),$('.gate-bar',gate)]

// ---------- screen D: the proof
const D=doc('D');const ds=D.createElement('style');ds.textContent='*{visibility:hidden}.app,.app *{overflow:visible!important}.proof h1,.proof h1 *,.proof .t2,.proof .mx,.proof .mx *{visibility:visible}.proof .two *,.proof .ba *,.proof .two,.proof .ba{visibility:hidden!important}.late,.late *{white-space:nowrap}.ck{position:relative}.app .proof .hm{display:block;overflow:hidden!important;position:relative;height:28px}.app .proof .hm span{display:block;position:absolute;left:0;top:0;visibility:visible}';D.head.append(ds)
const h1=$('.proof h1',D),sub=$('.proof h1 + .t2',D);h1.innerHTML='<span class="hm"><span>Not proven yet</span><span>All 3 points are proven</span></span>';const[hA,hB]=$$('.hm span',h1)
const trs=$$('.proof .mx tbody tr',D).map(tr=>{const ck=$('.ck',tr),ok=$('.ok',ck),path=$('path',ok),ds=[...ck.children[1].children],late=D.createElement('div');late.className='late t3';late.textContent='Checked at the end';late.style.cssText='position:absolute;left:24px;top:0';ck.append(late);const ring=D.createElement('i');ring.style.cssText='position:absolute;left:4px;top:6px;width:8px;height:8px;border-radius:50%;background:#8B8E93;visibility:visible';ck.append(ring);path.setAttribute('pathLength','1');path.style.strokeDasharray='1 2';return{tr,ok,path,ds,late,ring,td:$('td',tr)}})
const pr=at(h1)

// ---------- green: the price, digit by digit
const G=$('#green'),price=document.createElement('div');price.className='abs';price.style.cssText='left:0;top:0;transform-origin:0 0;font:600 400px/1 Plex;font-variant-numeric:tabular-nums;letter-spacing:-.04em;white-space:pre;color:#131415;height:480px';$('#stage').insertBefore(price,$('#end'))
const from='$125.32',to='$106.20',cells=[];let px=0
for(let i=0;i<7;i++){const c=document.createElement('div');c.className='abs';c.textContent=to[i];c.style.top='40px';price.append(c);const w=c.getBoundingClientRect().width;c.style.left=px+'px';if(/\d/.test(to[i])){c.textContent='';const a=+from[i],b=+to[i];if(a===b)c.textContent=to[i];else{c.style.cssText+=`;top:0;height:480px;width:${w}px;overflow:hidden;-webkit-mask:linear-gradient(transparent 1%,#000 16%,#000 84%,transparent 99%)`;const s=document.createElement('div');s.className='abs';const n=((a-b+10)%10||10)+10*(1+(i>4?1:0)+(i===6?1:0));for(let j=0;j<=n;j++){const q=document.createElement('div');q.textContent=((a-j)%10+10)%10;q.style.cssText='height:480px;line-height:480px;';s.append(q)}c.append(s);cells.push({s,n,i})}}px+=w}
const PW=px;price.style.width=PW+'px'

// ---------- three places
const WD=doc('W');$$('.scroller',WD).forEach(()=>{});const wBig=$('.ba .big.ok',WD),rg=WD.createRange();rg.selectNodeContents(wBig);const wp=at(rg)
const N=o({x:1320,y:838,w:84},{x:680,y:1312,w:96})
const TW=3876,TH=2672,PWH=1440,PH=3200
const devs={web:{el:$('#web'),z:N.w/wp.w,w:1280,h:720,px:wp.cx,py:wp.cy,r:12},term:{el:$('#term'),z:N.w/231,w:TW,h:TH,px:2458,py:1616,r:12},phone:{el:$('#phone'),z:N.w/266,w:PWH,h:PH,px:912,py:2225,r:34}}
for(const d of Object.values(devs)){d.W=d.w*d.z;d.H=d.h*d.z;Object.assign(d.el.style,{width:d.W+'px',height:d.H+'px',borderRadius:d.r+'px',transformOrigin:'0 0'});d.x=N.x-d.px*d.z;d.y=N.y-d.py*d.z}
$('#W').style.transform=`scale(${devs.web.z})`;devs.phone.el.style.boxShadow='0 0 0 9px #1C1D1F,0 0 0 10px #3a3d40,0 40px 90px rgb(10 14 18/.28)';for(const n of['web','term'])devs[n].el.style.boxShadow='0 0 0 1px rgb(0 0 0/.5),0 40px 90px rgb(10 14 18/.28)'

// ---------- logo
const LZ=o(1.02,.96),LW=909.9*LZ,LX=CXM-LW/2,LY=o(392,760),svg=`<svg class="abs" viewBox="0 0 909.9 200" style="left:${LX}px;top:${LY}px;width:${LW}px;overflow:visible"><defs><mask id="kk" maskUnits="userSpaceOnUse" x="-40" y="-40" width="340" height="340"><rect x="-40" y="-40" width="340" height="340" fill="#fff"/><circle id="hole" r="46" fill="#000"/></mask><clipPath id="wm"><rect id="wmr" x="260" y="0" width="660" height="200"/></clipPath></defs><g transform="translate(-16.35 -22.12) scale(0.9615)"><g mask="url(#kk)"><path id="rod" d="M48 58.72L128 197.28L208 58.72" pathLength="1" fill="none" stroke="#ECEDEE" stroke-width="62" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="1 2"/></g></g><g clip-path="url(#wm)">${$('#behind path').getAttribute('d').split(/(?=M)/).length?'':''}<g id="wl"></g></g></svg>`
$('#end').insertAdjacentHTML('afterbegin',svg)
const full4=['M1.88 21A14 14 0 0 1 26.12 7L90.21 118L154.3 7A14 14 0 0 1 178.54 21L102.33 153A14 14 0 0 1 78.09 153Z','M135.82 139A14 14 0 0 0 160.07 153L224.16 42L288.24 153A14 14 0 0 0 312.49 139L236.28 7A14 14 0 0 0 212.03 7Z','M372.37 146A14 14 0 0 1 344.37 146L344.37 14A14 14 0 0 1 372.37 14ZM358.37 0H404.37A51.62 51.62 0 0 1 404.37 103.24H358.37Z M372.37 28V75.24H404.37A23.62 23.62 0 0 0 404.37 28ZM382.24 96.24A14 14 0 0 1 406.49 82.24L439.26 139A14 14 0 0 1 415.01 153Z','M459.01 139A14 14 0 0 0 483.26 153L547.35 42L611.43 153A14 14 0 0 0 635.68 139L559.47 7A14 14 0 0 0 535.22 7Z']
$('#wl').innerHTML=full4.map(d=>`<g><path transform="translate(272.35 20)" fill="#ECEDEE" d="${d}"/></g>`).join('');const wl=$$('#wl > g')
const mk=(x,y)=>({x:LX+(x*.9615-16.35)*LZ,y:LY+(y*.9615-22.12)*LZ}),mS=mk(48,58.72),mM=mk(128,197.28),mE=mk(208,58.72),mR=34*.9615*LZ

// ---------- the dot's journey
const D1=full(finds,r1),D2=full(tests,r1),D3=full(fixes,r1),D5=full(chk,13),D6=dn.map(w=>full(w,13)),D7=full(three,13)
const BIG=2300
const cur=$('#cur'),dot=$('#dot'),world=$('#world'),amber=$('#amber'),green=$('#green'),light=$('#light')
const camA=VT?[{t0:0,t1:0,z:R0/4,cx:625.5,cy:31.5,sx:P0.x,sy:P0.y},{t0:3.25,t1:4.85,z:.78,cx:625.5,cy:31.5,sx:41+625.5*.78,sy:800+31.5*.78},{t0:5.4,t1:6.15,z:2.12,cx:296,cy:rA[0].y,sx:104,sy:640,e:E.io},{t0:7.4,t1:8.0,z:2.12,cx:296,cy:rA[4].y,sx:104,sy:880,e:E.io},{t0:9.08,t1:9.5,z:2.12,cx:296,cy:rA[4].y,sx:-1200,sy:880,e:E.in}]:[{t0:0,t1:0,z:R0/4,cx:625.5,cy:31.5,sx:P0.x,sy:P0.y},{t0:3.25,t1:4.85,z:1.1,cx:625.5,cy:31.5,sx:256+625.5*1.1,sy:318+31.5*1.1},{t0:5.4,t1:6.15,z:2.5,cx:296,cy:rA[0].y,sx:842,sy:232,e:E.io},{t0:7.4,t1:8.0,z:2.5,cx:296,cy:rA[4].y,sx:842,sy:492,e:E.io},{t0:9.08,t1:9.5,z:2.5,cx:296,cy:rA[4].y,sx:-1100,sy:492,e:E.in}]
const circle=(el,x,y,r)=>st(el,{clipPath:`circle(${Math.max(0,r).toFixed(2)}px at ${x.toFixed(2)}px ${y.toFixed(2)}px)`})

window.DUR=KEEP.reduce((n,[a,b])=>n+b-a,0)
/** Output time to film time, and where the dot was when a cut happened: it travels across the cut instead of jumping. */
const where=x=>{let n=0;for(let i=0;i<KEEP.length;i++){const[a,b]=KEEP[i];if(x<n+b-a||i===KEEP.length-1)return{t:a+x-n,since:x-n,from:i&&KEEP[i-1][1]!==a?KEEP[i-1][1]-1e-4:null};n+=b-a}}
const SHORT=CUT===6,w0=t=>t-KEEP[1][0]
let dotAt=null
window.seek=x=>{const w=where(x);let from=null;if(w.from!==null&&w.since<.45){film(w.from);from=dotAt}film(w.t,from,k(w.since,0,.45,E.io))}
const film=(t,from=null,over=1)=>{
  // ground
  const s2=k(t,3.2,3.9,E.soft)*(1-k(t,5.35,5.9,E.soft));st($('#ground'),{background:col(C.bg,'#1B1C1E',s2)})
  // 1. claims, then the demand
  const cuts=[0,.75,1.125,1.5,2.0];hook.forEach((w,i)=>{const on=t>=cuts[i]&&t<cuts[i+1];show(w.el,on)})
  play(prove,t,2.0,2.78,{step:.014,din:.5,dout:.24,ostep:.006})
  // 2-3. the real screen
  const aOn=t>=3.0&&t<9.8;show($('#A'),aOn);show($('#behind'),t>3.9&&t<6.1)
  if(aOn){const c=move(camA,t);cam($('#A'),c.z,c.cx,c.cy,c.sx,c.sy)
    const open=t<3.02?0:1,ro=4+1500*k(t,3.02,3.75,E.in);st($('#A'),{clipPath:t<3.76?`circle(${ro.toFixed(3)}px at 625.5px 31.5px)`:'none'});const iso=1-k(t,5.4,5.85,E.soft);aApp.style.setProperty('--s',iso.toFixed(4));st(aApp,{opacity:open.toFixed(4)});aChrome.forEach((e,i)=>e&&st(e,{opacity:iso.toFixed(4)}))
    row(aYou,Math.max(1-k(t,7.35,7.7,E.soft),0),0)
    const gone=1-k(t,7.35,7.75,E.soft)*.86
    row(aRead,k(t,4.3,4.8)*gone);row(aRun,k(t,6.25,6.75)*gone);st(aSay,{opacity:gone.toFixed(4)});$('.nd',aSay).style.opacity=k(t,6.5,6.8)
    sayW.forEach((s,i)=>st(s,{opacity:k(t,6.5+i*.026,6.72+i*.026,E.soft).toFixed(4)}))
    st(under,{transform:`scaleX(${k(t,7.0,7.4,E.io).toFixed(4)})`,opacity:(1-k(t,7.35,7.6,E.lin)).toFixed(3)})
    row(aAdd,k(t,7.95,8.4));row(aFail,k(t,8.45,8.85));st(aBusy,{opacity:0})
    const f=$('.bad',aFail),q=k(t,8.75,9.25,E.spring);st(f,{display:'inline-block',opacity:t>=8.75?1:0,transform:`scale(${mix(1.9,1,q).toFixed(4)})`,transformOrigin:'0 60%'})}
  if(t>3.9&&t<6.1){const u=k(t,4.05,5.0,E.out),d=k(t,5.4,6.0,E.io);st($('#behind'),{width:o('1340px','912px'),left:o('290px','84px'),top:(mix(o(430,900),o(92,540),u)-d*560).toFixed(2)+'px',transform:`scale(${mix(1,1.5,d).toFixed(4)})`})}
  const xo={dout:.2,ostep:.008};play(finds,t,5.75,7.2,xo);play(tests,t,7.46,9.12,xo);play(fixes,t,9.46,11.62)
  const nt=CUT===30?t>6&&t<11.6:t>=15&&t<18.8;show($('#note'),nt);if(CUT!==30){if(nt)st($('#note'),{opacity:(k(w0(t),0,.4,E.soft)*(1-k(t,18.4,18.7,E.soft))).toFixed(3)})}else if(t>6)st($('#note'),{opacity:(k(t,6.1,6.6,E.soft)*(1-k(t,11.1,11.4,E.soft))).toFixed(3)})
  const bOn=t>=9.44&&t<12.1;show($('#B'),bOn)
  if(bOn){const e=k(t,9.44,10.05,E.out),z=o(2.02,1.86);cam($('#B'),z,bh.x,bh.y,mix(o(2100,1200),o(798,38),e),o(118,590)-k(t,10.2,11.4,E.soft)*10)
    dels.forEach((o,i)=>{const q=k(t,10.0+i*.045,10.3+i*.045,E.io);st(o.e,{background:`linear-gradient(90deg,#2D1B1E ${(q*100).toFixed(2)}%,transparent ${(q*100).toFixed(2)}%)`});$$('em',o.e).forEach(m=>st(m,{backgroundColor:`rgb(106 43 51/${q.toFixed(3)})`}));st($('u',o.e),{opacity:q.toFixed(3)})})
    adds.forEach((o,i)=>{const a=10.4+i*.105,q=k(t,a,a+.36,E.out),v=k(t,a+.08,a+.42,E.io);st(o.e,{height:(o.h*q).toFixed(2)+'px',background:`linear-gradient(90deg,#15291F ${(v*100).toFixed(2)}%,transparent ${(v*100).toFixed(2)}%)`,opacity:clamp(q*1.4).toFixed(3)})})}
  // 4. amber: it asks
  const aIn=k(t,11.5,12.05,E.in),aOut=k(t,14.62,15.18,E.io),amR=t<14.6?mix(r1,BIG,aIn):mix(BIG,13,aOut),amC=t<14.6?D3:D5
  const amOn=CUT===30&&t>=11.5&&t<15.2;show(amber,amOn);if(amOn){st(amber,{background:C.warn});circle(amber,amC.x,amC.y,amR)
    play(risk,t,11.95,15.5);play(asks,t,12.45,15.5)
    const e=k(t,11.95,12.7,E.out),z=o(2.3,2.04),sx=o(860,CXM-g.w*2.04/2),sy=o(540-g.h*z/2,740);const press=k(t,14.42,14.5,E.soft)*(1-k(t,14.52,14.8,E.out));cam($('#C'),z,g.x,g.y,sx,mix(o(1150,2000),sy,e))
    gBits.forEach((b,i)=>{const q=k(t,12.3+i*.14,12.8+i*.14);(Array.isArray(b)?b:[b]).forEach(x=>row(x,q,10))})
    st(allow,{transform:`scale(${(1-press*.09).toFixed(4)})`,filter:`brightness(${(1-press*.18).toFixed(3)})`,transformOrigin:'50% 50%'})
    const bx=sx+(al.cx+14-g.x)*z,by=sy+(al.cy+3-g.y)*z,m=k(t,13.35,14.3,E.cam),arc=Math.sin(m*Math.PI)*-70
    show(cur,t>13.3);st(cur,{left:mix(o(1990,1130),bx,m).toFixed(2)+'px',top:(mix(o(1010,1800),by,m)+arc).toFixed(2)+'px',transform:`scale(${(1-press*.1).toFixed(4)})`,transformOrigin:'17% 9%'})}
  // 5. proof
  const dOn=t>=14.6&&t<19.1;show($('#D'),dOn);play(ev,t,15.0,18.7);play(chk,t,15.12,18.7)
  if(dOn){const z=o(2.02,1.72);cam($('#D'),z,pr.x,pr.y,o(836,84),o(122,700))
    const hq=k(t,17.95,18.4,E.out),hi=k(t,15.1,15.6);st(hA,{transform:`translateY(${((1-hi)*110-hq*110).toFixed(2)}%)`});st(hB,{transform:`translateY(${((1-hq)*110).toFixed(2)}%)`});st(sub,{opacity:hq.toFixed(3)})
    trs.forEach((o,i)=>{const a=15.3+i*.13,q=k(t,a,a+.55);row(o.tr,q,26);const b=16.5+i*.5,c=k(t,b,b+.26,E.io),f=k(t,b-.06,b+.1,E.lin)
      st(o.late,{opacity:(1-f).toFixed(3),transform:`translateY(${(-8*f).toFixed(2)}px)`});st(o.ring,{transform:`scale(${(1-f).toFixed(3)})`})
      st(o.path,{strokeDashoffset:(1-c).toFixed(4),opacity:t>=b?1:0});st(o.ok,{transform:`scale(${mix(1.7,1,k(t,b,b+.5,E.spring)).toFixed(4)})`,transformOrigin:'8px 10px'})
      o.ds.forEach((x,j)=>row(x,k(t,b+.04+j*.07,b+.45+j*.07),10))})}
  // 6. green: the number
  const gIn=k(t,18.5,19.0,E.in),gOut=k(t,21.5,22.0,E.io),gOn=t>=18.5&&t<22.02;show(green,gOn)
  if(gOn){st(green,{background:C.ok});const c=t<21.4?D5:D6[0];circle(green,c.x,c.y,t<21.4?mix(13,BIG,gIn):mix(BIG,13,gOut));play(cap,t,18.95,21.3,{step:.006,ostep:.002});play(bef,t,19.1,19.72,{step:.008,ostep:.004,dout:.22});play(aft,t,20.2,21.3,{step:.008,ostep:.004})}
  const pOn=t>=18.92&&t<22.12;show(price,pOn)
  if(pOn){const q=k(t,21.45,22.1,E.io),z0=o(1620,920)/PW,z1=N.w/PW,z=Math.exp(mix(Math.log(z0),Math.log(z1),q)),e=k(t,18.95,19.5,E.out)
    const x=mix(CXM,N.x,q),y=mix(o(585,860),N.y,q);st(price,{transform:`matrix(${z.toFixed(5)},0,0,${z.toFixed(5)},${(x-PW*z/2).toFixed(3)},${(y-240*z).toFixed(3)})`,color:col(C.ink,C.ok,k(t,21.75,22.05,E.soft)),clipPath:`inset(${((1-e)*100).toFixed(2)}% -5% 0% -5%)`})
    cells.forEach((c,j)=>{const a=19.6+j*.07,b=20.42+j*.12,p=k(t,a,b,bez(.5,0,.12,1));st(c.s,{transform:`translateY(${(-480*c.n*p).toFixed(2)}px)`})})}
  // 7. three places, one number
  const lOn=t>=21.4&&t<26.3;show(light,lOn);show($('#devs'),lOn);show($('#titles2'),lOn)
  if(lOn){const T=[21.72,22.5,23.25],pull=k(t,24.0,24.6,E.io),drop=k(t,25.42,25.9,E.in)
    const lay=VT?{web:{x:42,y:520,s:.86},term:{x:42,y:1010,s:.49},phone:{x:668,y:860,s:.62}}:{web:{x:462,y:326,s:1.04},term:{x:112,y:512,s:.54},phone:{x:1524,y:372,s:.62}}
    Object.entries(devs).forEach(([n,d],i)=>{const on=t>=T[i]&&(t>=24.0||i===2||t<T[i+1]);show(d.el,on);if(!on)return
      const e=i===0?k(t,T[0],T[0]+.5,E.out):1,L=lay[n],pz=mix(1.16,1,k(t,21.72,24.0,E.out)),x=mix(N.x+(d.x-N.x)*pz,L.x,pull),y=mix(N.y+(d.y-N.y)*pz,L.y,pull),s=mix(pz,L.s,pull)
      const hid=i<2&&pull<.02?0:1;st(d.el,{opacity:(t<24.0?e:hid).toFixed(3),transform:`translate(${x.toFixed(2)}px,${(y+(1-e)*60+drop*(o(1100,1700)+i*90)).toFixed(2)}px) scale(${s.toFixed(4)})`,zIndex:n==='web'?1:n==='term'?0:2})})
    dn.forEach((w,i)=>CUT!==30?show(w.el,false):play(w,t,T[i]+(i?-.02:.05),i<2?T[i+1]-.16:23.94,{step:.016,din:.45,dout:.16,ostep:.006}));play(three,t,24.1,25.42,{step:.012,din:.5,dout:.25,ostep:.004})}
  // 8. the mark
  const eIn=k(t,25.55,26.1,E.io),eOn=t>=25.55;show($('#end'),eOn)
  const path=u=>u<.5?{x:mix(mS.x,mM.x,u*2),y:mix(mS.y,mM.y,u*2)}:{x:mix(mM.x,mE.x,u*2-1),y:mix(mM.y,mE.y,u*2-1)},u=k(t,26.35,27.25,bez(.6,0,.2,1))
  if(eOn){st($('#end'),{background:C.bg});circle($('#end'),D7.x,D7.y,mix(0,BIG,eIn))
    const rod=$('#rod'),hole=$('#hole');st(rod,{strokeDashoffset:(1-u).toFixed(4),opacity:t>=26.34?1:0});const h=u<.5?{x:mix(48,128,u*2),y:mix(58.72,197.28,u*2)}:{x:mix(128,208,u*2-1),y:mix(197.28,58.72,u*2-1)};hole.setAttribute('cx',h.x.toFixed(2));hole.setAttribute('cy',h.y.toFixed(2))
    wl.forEach((x,i)=>{const q=k(t,26.95+i*.07,27.6+i*.07,E.out);x.setAttribute('transform',`translate(0 ${((1-q)*205).toFixed(2)})`)})
    play(line1,t,SHORT?27.15:27.5,99,{step:.01,din:.6});play(url,t,SHORT?27.35:27.95,99,{step:.01,din:.6})}
  // the dot, always
  let d
  if(t<3.25)d={...P0,c:t<2.0?C.mut:t<3?C.mut:col(C.mut,C.run,k(t,3.0,3.3,E.soft))}
  else if(t<5.85){const c=move(camA,t);d={x:c.sx+(625.5-c.cx)*c.z,y:c.sy+(31.5-c.cy)*c.z,r:4*c.z,c:C.run};const q=k(t,5.4,6.05,E.io);if(q>0){const c0=camA[1];const p0={x:c0.sx,y:c0.sy,r:4.4};d={x:mix(p0.x,D1.x,q),y:mix(p0.y,D1.y,q)-Math.sin(q*Math.PI)*60,r:mix(p0.r,r1,q),c:C.run}}}
  else{const hop=(a,b,t0,t1,e=E.io,h=0)=>{const q=k(t,t0,t1,e);return{x:mix(a.x,b.x,q),y:mix(a.y,b.y,q)-Math.sin(q*Math.PI)*h,r:mix(a.r,b.r,q)}}
    if(t<7.4){const c0={x:camA[1].sx,y:camA[1].sy,r:4.4};d={...hop(c0,D1,5.4,6.05,E.io,60),c:C.run}}
    else if(t<9.35)d={...hop(D1,D2,7.45,7.85),c:C.run}
    else if(t<11.5)d={...hop(D2,D3,9.42,9.8),c:col(C.run,C.warn,k(t,11.2,11.5,E.soft))}
    else if(t<14.62)d={x:amC.x,y:amC.y,r:mix(r1,0,k(t,11.9,12,E.lin)),c:C.warn}
    else if(t<21.5)d={...D5,c:t<17.95?col(C.warn,C.mut,CUT===30?k(t,15.1,15.5,E.soft):1):col(C.mut,C.ok,k(t,17.95,18.05,E.soft)),r:t>18.5&&t<18.9?13:t>=18.9?0:13*(1+.55*Math.sin(clamp((t-17.95)/.4)*Math.PI))}
    else if(t<22.45)d={...D6[0],c:C.ok}
    else if(t<23.2)d={...hop(D6[0],D6[1],22.47,22.75),c:C.ok}
    else if(t<24.0)d={...hop(D6[1],D6[2],23.22,23.5),c:C.ok}
    else if(t<25.7)d={...hop(D6[2],D7,24.05,24.5),c:C.ok}
    else{const q=k(t,25.7,26.35,E.io),a=D7,p=path(u);d=t<26.35?{x:mix(a.x,mS.x,q),y:mix(a.y,mS.y,q)-Math.sin(q*Math.PI)*90,r:mix(a.r,mR,q),c:C.ok}:{...p,r:mR*(1+.13*Math.sin(clamp((t-27.25)/.35)*Math.PI)),c:C.ok}}}
  const hideDot=t>=12&&t<14.62||t>=18.9&&t<21.5;show(dot,!hideDot);if(from&&over<1&&!hideDot)d={x:mix(from.x,d.x,over),y:mix(from.y,d.y,over)-Math.sin(over*Math.PI)*40,r:mix(from.r,d.r,over),c:over<.5?from.c:d.c};dotAt=hideDot?null:d;const s=Math.max(d.r,.01)*2
  st(dot,{width:'200px',height:'200px',left:'-100px',top:'-100px',background:d.c,transform:`translate(${d.x.toFixed(3)}px,${d.y.toFixed(3)}px) scale(${(s/200).toFixed(5)})`})
}
window.state=()=>{const o=[];const w=document.createTreeWalker($('#stage'),1);let n;const h=(d)=>{for(const e of d.querySelectorAll('[style]'))o.push(e.style.cssText)};h(document);for(const i of'ABCDW')if($('#'+i).style.display!=='none')h(doc(i));o.push($('#hole').getAttribute('cx'),...wl.map(x=>x.getAttribute('transform')));return o.join('|')}
seek(0);window.READY=true
