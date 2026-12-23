// Positions for the speed drills, taken from real Lichess bullet games and checked with Stockfish.
// Run next to tools/clones/hook.mjs, with li_<name>.ndjson game files and a native Stockfish (paths below).
import fs from 'fs'; import { spawn } from 'child_process'; import { Chess } from 'chess.js';
const J='/home/claude/hypechess/site/js/', T=await import(J+'tactics.js'), OUT='/home/claude/hypechess/site/data/drills/', DIR='/home/claude/bench/';
class SF{constructor(){this.p=spawn('/home/claude/bench/sf/stockfish/stockfish-ubuntu-x86-64-avx2');this.b='';this.q=[];this.p.stdout.on('data',d=>{this.b+=d;let i;while((i=this.b.indexOf('\n'))>=0){const l=this.b.slice(0,i);this.b=this.b.slice(i+1);this.on&&this.on(l);}});this.s('uci');}
 s(x){this.p.stdin.write(x+'\n')} go(fen,nodes,k){return new Promise(r=>{const m=[];this.on=l=>{if(l.startsWith('bestmove')){this.on=null;r(m.filter(Boolean))}else{const q=/ multipv (\d+) .*score (cp|mate) (-?\d+).* pv (\S+)/.exec(l);if(q)m[q[1]-1]={u:q[4],w:q[2]==='mate'?(+q[3]>0?1:0):1/(1+Math.exp(-.0037*+q[3])),cp:q[2]==='mate'?(+q[3]>0?9999:-9999):+q[3]}}};this.s('setoption name MultiPV value '+k);this.s('position fen '+fen);this.s('go nodes '+nodes)})}}
let seed=7; const rnd=()=>(seed=(seed*1103515245+12345)&0x7fffffff)/0x7fffffff, sf=new SF();
let G=[]; for(const f of fs.readdirSync(DIR).filter(x=>/^li_.*ndjson$/.test(x))) for(const l of fs.readFileSync(DIR+f,'utf8').split('\n')){ if(!l) continue; try{const g=JSON.parse(l); if(g.variant==='standard'&&/bullet/i.test(g.speed)&&g.moves&&g.moves.length>120)G.push(g.moves.split(' '))}catch(e){} }
G=G.map(g=>[rnd(),g]).sort((a,b)=>a[0]-b[0]).map(x=>x[1]); console.log('games',G.length);
const WANT=700, out={hang:[],retake:[],dodge:[],check:[],premove:[],scramble:[]}, seen=new Set(), need=k=>out[k].length<(k==='scramble'?160:k==='premove'?600:WANT), uci=m=>m.from+m.to+(m.promotion||''), pre={y:0,n:0};
const short=f=>f.split(' ').slice(0,4).join(' ');
for(const g of G){ if(!Object.keys(out).some(need)) break; const ch=new Chess(), F=[ch.fen()], M=[]; try{for(const s of g){M.push(ch.move(s));F.push(ch.fen())}}catch(e){continue}
 for(let tries=0;tries<9;tries++){ const i=10+Math.floor(rnd()*Math.max(1,M.length-14)); if(i>=M.length) continue; const before=F[i],mv=M[i],fen=F[i+1],k=short(fen); if(seen.has(k)) continue; seen.add(k); const c=new Chess(fen); if(c.isGameOver()) continue; const me=c.turn(),B=T.squares(fen);
  // one enemy piece hangs, and taking it really is best
  if(need('hang')&&!c.inCheck()){ const t=new Map(); for(const m of c.moves({verbose:true})) if(m.captured&&!m.promotion){const w=T.see(B,T.idx(m.to),me,T.idx(m.from)); if(w>=2) t.set(m.to,Math.max(t.get(m.to)||0,w))} if(t.size===1&&[...t.values()][0]>=3){const sq=[...t.keys()][0],r=await sf.go(fen,40000,1); if(r[0]&&r[0].u.slice(2,4)===sq){out.hang.push([k,uci(mv),sq]);continue}} }
  // they take, you take back
  if(need('retake')&&mv.captured&&mv.captured!=='p'){ const rec=c.moves({verbose:true}).filter(m=>m.to===mv.to); if(rec.length){const r=await sf.go(fen,40000,4),top=r[0]; if(top&&top.u.slice(2,4)===mv.to){const ok=r.filter(x=>x.u.slice(2,4)===mv.to&&top.w-x.w<=.05).map(x=>x.u); out.retake.push([short(before),uci(mv),ok.join(' ')]);continue}} }
  // their last move threatens something real, and most moves ignore it
  if(need('dodge')&&!mv.captured&&!c.inCheck()){ const p=T.passed(fen),q=T.passed(before.replace(/ [wb] /,x=>x)); if(p){ const thr=T.mateIn1(p)?9:T.bestGrab(p).gain; if(thr>=3){ const old=new Chess(before),o=T.mateIn1(old)?9:T.bestGrab(old).gain; if(o<2){ let safe=0,all=0; for(const m of c.moves({verbose:true})){all++;const r=T.risk(fen,uci(m)); if(!r.mate&&r.lose<2)safe++} if(safe>=1&&safe<=all*.55){out.dodge.push([short(before),uci(mv)]);continue} } } } }
  // a check to find: few ways to give one
  if(need('check')&&!c.inCheck()&&rnd()<.5){ const cs=c.moves({verbose:true}).filter(m=>/[+#]/.test(m.san)); if(cs.length>=1&&cs.length<=3){out.check.push([k,uci(mv)]);continue} }
  // the move that was really played next, judged as a premove: is it fine against every reply?
  if(need('premove')&&i+2<M.length&&!M[i+1].san.includes('+')&&rnd()<.8){ const mine=M[i+1]; /* fen before = they are to move, mine is entered before mv */ let bad=null; const u=uci(mine),o=new Chess(before); let legal=0; for(const r of o.moves({verbose:true})){ const a=new Chess(r.after); let m=null; try{m=a.move({from:mine.from,to:mine.to,promotion:mine.promotion||'q'})}catch(e){} if(!m) continue; legal++; const z=T.risk(r.after,u); if(z.mate||z.lose>=3){ const without=new Chess(r.after); bad=uci(r); if(uci(r)!==uci(mv)) { bad=uci(r); } break } } if(legal<4) continue; const kind=bad?'n':'y'; if(pre[kind]<300){pre[kind]++; out.premove.push([short(before),u,bad||'']);continue} }
  if(need('scramble')&&i>50){ const n=B.filter(Boolean).length; if(n>=9&&n<=18&&!c.inCheck()){const r=await sf.go(fen,40000,1); if(r[0]&&Math.abs(r[0].cp)<250){out.scramble.push([k]);continue}} }
 } }
for(const [k,v] of Object.entries(out)){fs.writeFileSync(OUT+k+'.json',JSON.stringify(v));console.log(k,v.length,fs.statSync(OUT+k+'.json').size,JSON.stringify(v[0]))} process.exit(0);
