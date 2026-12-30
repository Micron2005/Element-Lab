/**
 * Makes src/lib/build/letters.ts: the outlines of letters that can be raised on a part or cut into it.
 * They are read from Geist Regular, which comes with Next.js. Copyright 2024 The Geist Project Authors, SIL Open Font License 1.1.
 * Run: node scripts/letters.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";

const b=readFileSync("node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf"); const u16=o=>b.readUInt16BE(o), i16=o=>b.readInt16BE(o), u32=o=>b.readUInt32BE(o);
const T={}; for(let i=0;i<u16(4);i++){const o=12+i*16; T[b.toString("latin1",o,o+4)]=u32(o+8);}
const upm=u16(T.head+18), long=i16(T.head+50), nh=u16(T.hhea+34); 
const loca=g=>T.glyf+(long?u32(T.loca+4*g):2*u16(T.loca+2*g)); const adv=g=>u16(T.hmtx+4*Math.min(g,nh-1));
let cm=0; for(let i=0;i<u16(T.cmap+2);i++){const o=T.cmap+4+i*8; const t=T.cmap+u32(o+4); if(u16(t)===4)cm=t;}
const gid=c=>{const n=u16(cm+6)/2; for(let i=0;i<n;i++){const end=u16(cm+14+2*i); if(c<=end){const st=u16(cm+16+2*n+2*i); if(c<st)return 0; const d=u16(cm+16+4*n+2*i), ro=cm+16+6*n+2*i, r=u16(ro); if(!r)return (c+d)&65535; const g=u16(ro+r+2*(c-st)); return g?(g+d)&65535:0;}}
  return 0;
};
function glyph(g){const o=loca(g); if(loca(g+1)===o)return []; const nc=i16(o); if(nc>=0){let p=o+10; const ends=[]; for(let i=0;i<nc;i++,p+=2)ends.push(u16(p)); p+=2+u16(p); const n=ends[nc-1]+1, f=[]; while(f.length<n){const v=b[p++]; f.push(v); if(v&8){let r=b[p++]; while(r--)f.push(v);}}
 const rd=(s,m)=>{let v=0; return f.map(k=>{if(k&s){const d=b[p++]; v+=k&m?d:-d;} else if(!(k&m)){v+=i16(p); p+=2;} return v;});}; const xs=rd(2,16), ys=rd(4,32); const out=[]; let a=0; for(const e of ends){out.push(Array.from({length:e-a+1},(_,i)=>[xs[a+i],ys[a+i],f[a+i]&1])); a=e+1;} return out;}
 let p=o+10, out=[], fl; do{fl=u16(p); const gi=u16(p+2); p+=4; let dx,dy; if(fl&1){dx=i16(p);dy=i16(p+2);p+=4;}else{dx=b.readInt8(p);dy=b.readInt8(p+1);p+=2;} if(!(fl&2))throw 1; let m=[1,0,0,1]; const F=()=>{const v=i16(p)/16384;p+=2;return v;}; if(fl&8){const s=F();m=[s,0,0,s];}else if(fl&64){m=[F(),0,0,F()];}else if(fl&128)m=[F(),F(),F(),F()]; out.push(...glyph(gi).map(c=>c.map(([x,y,k])=>[m[0]*x+m[2]*y+dx,m[1]*x+m[3]*y+dy,k])));}while(fl&32); return out;}
// path: per contour, points; off-curve marked with '~'
const chars=[...Array.from({length:95},(_,i)=>String.fromCharCode(32+i)),...Array.from({length:95},(_,i)=>String.fromCharCode(161+i)).filter(c=>c!=="\u00ad"),..."–—‘’“”•…€™Ωπ√≈≠≤≥→←↑↓"]; const W={},P={}; const miss=[];
for(const c of chars){const g=gid(c.codePointAt(0)); if(!g){miss.push(c);continue;} W[c]=Math.round(adv(g)*1000/upm); const cs=glyph(g).map(ct=>ct.map(([x,y,k])=>`${Math.round(x*1000/upm)}${"," }${Math.round(y*1000/upm)}${k?"":"~"}`).join(" ")).join("|"); if(cs)P[c]=cs;}
if (miss.length) throw new Error(`Not in the font: ${miss.join("")}`);
writeFileSync("src/lib/build/letters.ts", `/**
 * Outlines of letters, made by scripts/letters.mjs from Geist Regular.
 * Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font.git), SIL Open Font License 1.1 (https://openfontlicense.org).
 * Numbers are thousandths of the letter size. "~" marks a point that only bends the line, and "|" starts the next loop.
 */
export const LETTERS: Record<string, string> = ${JSON.stringify(P)};
`);
writeFileSync("src/lib/build/letterWidths.ts", `/** How far each letter moves the next one on, made by scripts/letters.mjs (see letters.ts for where they come from). */
export const LETTER_WIDTHS: Record<string, number> = ${JSON.stringify(W)};
`);
