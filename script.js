
/* fonts load without blocking the first paint; the canvases redraw once they arrive */
(function(){var u=["https://fonts.googleapis.com/css2?family=Asta+Sans:wght@300..800&display=swap","https://use.typekit.net/uhj0jka.css"];
u.forEach(function(h){var l=document.createElement("link");l.rel="stylesheet";l.href=h;l.media="print";l.onload=function(){l.media="all"};l.onerror=function(){l.media="all"};document.head.appendChild(l)});
if(document.fonts&&document.fonts.addEventListener)document.fonts.addEventListener("loadingdone",function(){window.dispatchEvent(new Event("resize"))})})();
;

var MODEL = (function () {
  'use strict';
  var MAXC = 192, TAU = 6.283185307, PAD = 3, NCUM = 288;
  var PROFILES = [
    [[7.5, 2.2, 0.85], [21.5, 2.6, 0.90]],
    [[5.5, 1.8, 0.70], [11.5, 2.0, 0.95], [19.5, 2.2, 0.55]],
    [[9.0, 2.4, 0.80], [12.5, 1.6, 0.50], [22.0, 2.0, 0.75]],
    [[5.0, 1.6, 0.90], [8.5, 1.5, 0.85], [21.0, 1.6, 0.90]],
    [[10.5, 2.8, 0.55], [15.0, 2.0, 0.40], [23.0, 1.8, 0.60]]
  ];
  var PHASE = [0.13, 0.41, 0.67, 0.29, 0.83];
  var CF = [1.0, 1.0, 1.0, 1.1, 1.0];
  function circDiff(t, mu) { var d = (t - mu) % 24; if (d > 12) d -= 24; if (d < -12) d += 24; return d; }
  function noiseF(k, t) {
    var f = PHASE[k];
    var n = 0.5 + 0.25 * Math.sin(TAU * (t * 0.91 + f)) + 0.15 * Math.sin(TAU * (t * 1.73 + 2.1 * f)) + 0.10 * Math.sin(TAU * (t * 2.9 + 3.3 * f));
    return 0.55 + 0.9 * n;
  }
  // Value 0..100. With S.week the weekend (days 6 and 7) shifts later and softer, and every day gets its own strength.
  function value(k, t, S) {
    var pk = PROFILES[k], sh = S.shift, spr = S.spread, g = S.gain;
    if (S.week) {
      var dd = Math.floor(t / 24), dow = ((dd % 7) + 7) % 7;
      g *= 0.82 + 0.34 * h3(dd, k, 77);
      if (dow >= 5) { sh += 2.2; spr *= 1.25; g *= 0.9; }
    }
    var prof = S.base;
    for (var i = 0; i < pk.length; i++) {
      var d = circDiff(t, pk[i][0] + sh) / (pk[i][1] * spr);
      prof += pk[i][2] * Math.exp(-0.5 * d * d);
    }
    var v = g * prof * noiseF(k, t + (S.nOff || 0)) * S.lvl[k];
    return 100 * Math.pow(Math.max(0, Math.min(1, v)), 1.45);
  }
  function radiusOf(v, L, c) {
    var x = Math.max(0, Math.min(1, v / 100));
    var a0 = 0.09 * L.u, b0 = 1.05 * L.u;
    var r0 = Math.sqrt(a0 * a0 + (b0 * b0 - a0 * a0) * x);
    var kk = 1 + 3.2 * c;
    var xs = Math.pow(x, kk) / (Math.pow(x, kk) + Math.pow(1 - x, kk));
    var a1 = (0.09 - 0.055 * c) * L.u, b1 = (1.3 + 0.75 * c) * L.u;
    var r1 = a1 + (b1 - a1) * xs;
    return r0 + (r1 - r0) * c;
  }
  function h3(a, b, c) {
    var h = (Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2246822519)) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  var xs = new Float32Array(MAXC), px = new Float32Array(MAXC * 5), hx = new Float32Array(MAXC * 5), rr = new Float32Array(MAXC * 5), yy = new Float32Array(MAXC * 5), cf = new Float32Array(MAXC * 5);
  var cum = new Float32Array(NCUM + 1), mday = new Float32Array(NCUM), cumKey = '';
  var MAXP = 40000, pA = new Int16Array(MAXP), pB = new Int16Array(MAXP), pReq = new Float32Array(MAXP), pWa = new Float32Array(MAXP);
  var GK = 0.12, G0 = 1.5;
  function pairGap(ra, rb) { return G0 + GK * Math.min(ra, rb); }

  // S.span is the number of hours laid out along the strip (168 for a week), S.ring wraps the random jitter so the ends meet.
  function build(S, L, shapeOf, out) {
    var span = S.span || 24, step = span / (S.dens - 1), sc = S.scatter, i, j, k, ka, kb, ja, jb, it;
    GK = S.gapK === undefined ? 0.12 : S.gapK; G0 = S.gap0 === undefined ? 1.5 : S.gap0;
    var dtau = 24 / NCUM, mean = 0, acc = 0;
    var wkey = [S.week ? 1 : 0, S.span, S.nOff || 0, S.shift, S.spread, S.gain, S.base, S.contrast, S.size, S.warp, L.u, S.lvl.join(',')].join('|');
    if (wkey !== cumKey) {
      for (i = 0; i < NCUM; i++) {
        var u = (i + 0.5) * dtau, m = 0;
        for (k = 0; k < 5; k++) m += radiusOf(value(k, u, S), L, S.contrast);
        m = m / 5 * S.size + 0.35 * L.u;
        mday[i] = m; mean += m;
      }
      mean /= NCUM;
      cum[0] = 0;
      for (i = 0; i < NCUM; i++) { acc += Math.max(0.2, 1 + S.warp * (mday[i] / mean - 1)); cum[i + 1] = acc; }
      cumKey = wkey;
    }
    var tot = cum[NCUM], dayW = L.plotW / (span / 24), k0 = dayW / tot;
    function C(tau) {
      var d = Math.floor(tau / 24), f = (tau - d * 24) / dtau, i0 = Math.min(NCUM - 1, Math.floor(f));
      return (d * tot + cum[i0] + (cum[i0 + 1] - cum[i0]) * (f - i0)) * k0;
    }
    var c0 = C(S.t0);
    function xAt(tau) { return L.x0 + C(tau) - c0; }
    var s0 = Math.floor(S.t0 / step) - 1 - PAD;
    var nc = Math.min(MAXC, Math.ceil(span / step) + 3 + 2 * PAD);
    var x0 = L.x0, x1 = L.x0 + L.plotW, dxAvg = L.plotW * step / span;
    var rmax = (1.3 + 0.75 * S.contrast) * L.u * S.size, yC = L.yC; window.__RMAX = rmax;
    var rows = S.rows || 0;
    var ymin = 16, ymax = L.axisTop - 10, mix = S.seedMix, ampl = S.amp || 0.9 * rmax;
    var ncyc = Math.max(1, Math.round(span / step));
    for (j = 0; j < nc; j++) {
      var ts = (s0 + j) * step;
      xs[j] = xAt(ts);
      var jj = s0 + j;
      if (S.ring) jj = ((jj % ncyc) + ncyc) % ncyc;
      for (k = 0; k < 5; k++) {
        var p = k * MAXC + j, v = value(k, ts, S);
        out[p * 3 + 2] = v;
        rr[p] = radiusOf(v, L, S.contrast) * S.size;
        cf[p] = CF[shapeOf[k]];
        hx[p] = px[p] = xs[j];
        var hA = h3(jj, k, S.seed), hB = mix < 1 ? h3(jj, k, S.seedPrev) : hA;
        var hh = hB + (hA - hB) * mix; if (rows > 1) hh = Math.round(hh * (rows - 1)) / (rows - 1);
        yy[p] = yC + (hh * 2 - 1) * ampl;
      }
    }
    var maxShift = Math.max(0.5 * dxAvg, 0.22 * rmax) * (S.shiftMul || 1), reachX = (2.3 + GK) * rmax + G0 + 8 + 2 * maxShift, IT = S.iters || 24, np = 0;
    for (ja = 0; ja < nc; ja++) {
      for (ka = 0; ka < 5; ka++) {
        var pa = ka * MAXC + ja, ra = rr[pa] * cf[pa];
        if (ra < 0.3) continue;
        for (jb = ja; jb < nc && np < MAXP; jb++) {
          var ddx = xs[jb] - xs[ja];
          if (ddx > reachX) break;
          for (kb = (jb === ja ? ka + 1 : 0); kb < 5; kb++) {
            var pb = kb * MAXC + jb, rb = rr[pb] * cf[pb];
            if (rb < 0.3) continue;
            var D = ra + rb + pairGap(ra, rb);
            if (ddx >= D + 2 * maxShift) continue;
            pA[np] = pa; pB[np] = pb; pReq[np] = D; pWa[np] = rb * rb / (ra * ra + rb * rb);
            np++;
          }
        }
      }
    }
    for (it = 0; it < IT; it++) {
      if (it < IT - 6) {
        for (ja = 0; ja < nc; ja++) for (ka = 0; ka < 5; ka++) {
          var pg = ka * MAXC + ja;
          yy[pg] += (yC - yy[pg]) * (S.pull === undefined ? 0.1 : S.pull); px[pg] += (hx[pg] - px[pg]) * 0.04;
        }
      }
      for (var q = 0; q < np; q++) {
        var qa = pA[q], qb = pB[q], ex = px[qb] - px[qa], ey = yy[qb] - yy[qa], Dq = pReq[q];
        var d2 = ex * ex + ey * ey;
        if (d2 >= Dq * Dq) continue;
        var dist = Math.sqrt(d2);
        if (dist < 1e-3) { ex = ((qa + qb) & 1) ? 0.01 : -0.01; ey = ((qa * 7 + qb) & 1) ? 0.01 : -0.01; dist = 0.0142; }
        var push = (Dq - dist) / dist, wa = pWa[q];
        px[qa] -= ex * push * wa; yy[qa] -= ey * push * wa;
        px[qb] += ex * push * (1 - wa); yy[qb] += ey * push * (1 - wa);
      }
      for (ja = 0; ja < nc; ja++) for (ka = 0; ka < 5; ka++) {
        var pq = ka * MAXC + ja, rq = rr[pq] * cf[pq];
        yy[pq] = Math.min(Math.max(yy[pq], ymin + rq), Math.max(ymin + rq, ymax - rq));
        px[pq] = Math.min(Math.max(px[pq], hx[pq] - maxShift), hx[pq] + maxShift);
      }
    }
    for (j = 0; j < nc; j++) {
      var taper = 1;
      if (!S.ring) {
        var outside = Math.max(x0 - xs[j], xs[j] - x1, 0), tt = Math.min(1, outside / (0.9 * dxAvg));
        taper = 1 - tt * tt * (3 - 2 * tt);
      }
      for (k = 0; k < 5; k++) {
        var idx = (k * MAXC + j) * 3, pj = k * MAXC + j;
        out[idx] = yy[pj];
        out[idx + 1] = rr[pj] * taper;
      }
    }
    for (var pass = 0; pass < 2; pass++) {
      for (ja = 0; ja < nc; ja++) {
        for (ka = 0; ka < 5; ka++) {
          var ia = (ka * MAXC + ja) * 3;
          if (out[ia + 1] < 0.3) continue;
          for (jb = ja; jb < nc; jb++) {
            if (xs[jb] - xs[ja] > reachX) break;
            for (kb = (jb === ja ? ka + 1 : 0); kb < 5; kb++) {
              var ib = (kb * MAXC + jb) * 3;
              if (out[ib + 1] < 0.3) continue;
              var dxx = px[kb * MAXC + jb] - px[ka * MAXC + ja], ddy = out[ib] - out[ia], d = Math.sqrt(dxx * dxx + ddy * ddy);
              var fa = CF[shapeOf[ka]], fb = CF[shapeOf[kb]];
              var rA = out[ia + 1] * fa, rB = out[ib + 1] * fb;
              var need = rA + rB + pairGap(rA, rB) - d;
              if (need <= 0) continue;
              var aBig = rA >= rB, rl = aBig ? rA : rB, rs = aBig ? rB : rA;
              var cut = Math.min(need, rl * 0.3);
              rl -= cut; need -= cut;
              if (need > 0) rs = Math.max(rs * 0.25, rs - need);
              if (aBig) { out[ia + 1] = rl / fa; out[ib + 1] = rs / fb; }
              else { out[ib + 1] = rl / fb; out[ia + 1] = rs / fa; }
            }
          }
        }
      }
    }
    return { nc: nc, s0: s0, step: step, xs: xs, px: px, xAt: xAt, span: span };
  }
  return { MAXC: MAXC, value: value, build: build };
})();
;
/* eero-card.js (Feel your Time 그래픽) */
/* eero-card.js — 키오스크(index.html)와 휴대폰 저장 페이지(card.html)가 함께 쓰는 카드 렌더러 */
(function (G) {
'use strict';

/* ================= 그래픽 설정 ================= */
const CARD = {
  MERGE: 2.5,              // Metaball 병합 강도
  SOFT: 0,                 // Metaball 가장자리 부드러움 (0 = 번짐 없이 또렷하게)
  R_MIN: 0.045,            // '완전히 그래요'일 때 입자 반지름 (카드 너비 대비)
  R_MAX: 0.23,             // '전혀 아니에요'일 때 입자 반지름
  GLOSS: 0.60,             // Shape 3D 광택
  TINT: 0.95,              // Shape 3D 색농도
  SQUISH: 0.7,            // 말랑함 (누를 때 출렁임 · 표면 일렁임)
  REFR: 0.45,              // 굴절 (원본 기본값)
  CY: 0.79,                // 입자 무리의 세로 중심 (카드 너비 대비)
  RATIO: 1.48,             // 카드 세로/가로 비율 (1080 × 1598)
  SHOW_PCT: true,          // 카드에 속성별 퍼센트 표시
};

/* 질문 ↔ eero 변수 (Droplet Day의 색·도형) */
const QS = [
  { q:'지금 나는 내 일정의 시작과 끝을 조율할 수 있나요?',      name:'시간 조정 자율성', hex:'#D2F05E', ui:'#A5DA32', g:['#A5DA32','#DDF56E','#F8F53D'], sg:['#A5DA32','#D9F57A','#F8F53D'], sh:0 },
  { q:'지금 나는 내가 하고 싶은 행동을 선택할 수 있나요?',      name:'행동 선택 가능성', hex:'#4FD0CC', ui:'#1FC8C9', g:['#1FC8C9','#A6E4DE','#A9E9C6'], sg:['#1FC8C9','#5FD6CF','#B2EBCB'], sh:1 },
  { q:'지금 나는 업무/과제에 신경을 끄고 있나요?',             name:'심리적 분리',     hex:'#B98CFF', ui:'#A27BFF', g:['#A27BFF','#D9A6FF','#D3BCFF'], sg:['#9A7BFF','#B592FF','#F2B6FF'], sh:2 },
  { q:'지금 나는 꼭 일을 하지 않고 쉬어도 괜찮다고 느끼나요?',  name:'생산성 압박 자유', hex:'#5FBDFF', ui:'#5FBDFF', g:['#8C9BFF','#5FBDFF','#C3E3FF'], sg:['#8F9CFF','#5FBDFF','#C4E3FF'], sh:3 },
  { q:'지금 나는 타인에게 방해받지 않을 수 있나요?',           name:'외부 개입 자유',   hex:'#F39B4A', ui:'#F39B4A', g:['#F4504F','#F39B4A','#FCC75E'], sg:['#F4504F','#F3A04B','#FCC75E'], sh:4 },
];
/* 카드 배경: 아래쪽에서 은은하게 번지는 그라디언트 (eero_svg_shapes 배경과 같은 색) */
const BG = { stops:[[0,'#E2EDF9'],[0.35,'#E9F1F2'],[0.6,'#EFF4F0'],[0.82,'#F5F8F6'],[1,'#F6F8F7']], ink:'#111111' };
// 영문은 Articulat, 한글은 Asta Sans로 자동으로 나뉘어 그려져요
const SANS = '"articulat-cf","Asta Sans","Noto Sans KR",sans-serif', MONO = SANS;

/* ================= 유틸 ================= */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
function mulberry32(a){ return function(){ a|=0; a=a+0x6D2B79F5|0; let t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }
function hexRGB(hex){ const n=parseInt(hex.slice(1),16); return [((n>>16)&255)/255, ((n>>8)&255)/255, (n&255)/255]; }
function rgba(hex,a){ const n=parseInt(hex.slice(1),16); return `rgba(${(n>>16)&255},${(n>>8)&255},${n&255},${a})`; }
function hexToLab(hex){
  const lin=c=>c<=0.04045?c/12.92:Math.pow((c+0.055)/1.055,2.4);
  const [r,g,b]=hexRGB(hex).map(lin);
  const l=Math.cbrt(0.4122214708*r+0.5363325363*g+0.0514459929*b), m=Math.cbrt(0.2119034982*r+0.6806995451*g+0.1073969566*b), s=Math.cbrt(0.0883024619*r+0.2817188376*g+0.6299787005*b);
  return [0.2104542553*l+0.7936177850*m-0.0040720468*s, 1.9779984951*l-2.4285922050*m+0.4505937099*s, 0.0259040371*l+0.7827717662*m-0.8086757660*s];
}

/* ================= 상태 · 입자 ================= */
function newState(seed){
  return { seed: seed==null ? Math.floor(Math.random()*65536) : seed, q:[80,80,80,80,80], theme:'metaball', name:'', text:'', off:[[0,0],[0,0],[0,0],[0,0],[0,0]], yaw:0.25, pitch:-0.1 };
}
function buildBase(seed){
  const R=mulberry32(seed*7919+13), a0=R()*TAU;
  return QS.map((_,k)=>({ a:a0+k*TAU/5+(R()-.5)*0.55, j:0.85+R()*0.3, p1:R()*TAU, p2:R()*TAU, f1:0.7+R()*0.6, f2:0.7+R()*0.6, rot:(R()-.5)*0.7, ph:R()*TAU, vr:0.75+0.5*R() }));
}
/* 입자의 기본 위치 (드래그 오프셋 제외, 카드 너비 1 기준) */
function homeOf(st,b,k,t){
  const neg=clamp(st.q[k]/100,0,1), dist=(0.27-0.06*neg)*b.j;
  return [0.5+Math.cos(b.a)*dist+Math.sin(t*0.33*b.f1+b.p1)*0.022, CARD.CY+Math.sin(b.a)*dist*1.08+Math.cos(t*0.29*b.f2+b.p2)*0.022];
}
/* 카드 너비 W(px) 기준 입자 목록. jig(k) → 누름 출렁임 값 */
function particles(st,base,t,W,jig){
  return base.map((b,k)=>{
    const neg=clamp(st.q[k]/100,0,1), h=homeOf(st,b,k,t);
    const rN=Math.sqrt(CARD.R_MIN**2+(CARD.R_MAX**2-CARD.R_MIN**2)*neg);
    // 위쪽은 문구·영문 문장 자리라 입자 윗부분이 넘어오지 않게 해요
    const x=clamp(h[0]+st.off[k][0],0.05,0.95), y=clamp(h[1]+st.off[k][1],Math.max(0.44,0.43+rN*0.95),1.18);
    const r=W*rN*(1+0.03*Math.sin(t*0.8+b.p1));
    return { k, x:x*W, y:y*W, r, q: jig ? jig(k) : 0 };
  });
}
const ownOf = (st,k) => 100 - Math.round(st.q[k]);

/* ================= Metaball (WebGL2, Droplet Day 필드 셰이더) ================= */
const META_FS = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform vec4 uB[5];
uniform vec3 uGC[5]; uniform vec3 uGM[5]; uniform vec3 uGB[5];
uniform float uK; uniform float uAA; uniform float uSoftG;
out vec4 outColor;
vec3 labToLinear(vec3 c){
  float l_=c.x+0.3963377774*c.y+0.2158037573*c.z, m_=c.x-0.1055613458*c.y-0.0638541728*c.z, s_=c.x-0.0894841775*c.y-1.2914855480*c.z;
  float l=l_*l_*l_, m=m_*m_*m_, s=s_*s_*s_;
  return vec3(4.0767416621*l-3.3077115913*m+0.2309699292*s, -1.2684380046*l+2.6097574011*m-0.3413193965*s, -0.0041960863*l-0.7034186147*m+1.7076147010*s);
}
vec3 toSRGB(vec3 c){ c=clamp(c,0.0,1.0); vec3 lo=c*12.92; vec3 hi=1.055*pow(c,vec3(1.0/2.4))-0.055; return mix(hi,lo,step(c,vec3(0.0031308))); }
void main(){
  vec2 p=vec2(gl_FragCoord.x, uRes.y-gl_FragCoord.y);
  float Wr=1.0-1.0/(uK*uK); Wr*=Wr;
  float F=0.0; vec2 G=vec2(0.0); vec3 labSum=vec3(0.0); float chromaSum=0.0, wSum=0.0, rSum=0.0;
  for(int k=0;k<5;k++){
    vec4 d=uB[k]; float r=d.z;
    if(r<0.5) continue;
    vec2 v=p-d.xy; float d2=dot(v,v)+0.001;
    float Rc=r*uK; float q=1.0-d2/(Rc*Rc);
    if(q<=0.0) continue;
    float f=(r*r/d2)*q*q/Wr;
    F+=f;
    G-=((r*r/Wr)*(2.0*q*q/(d2*d2)+4.0*q/(d2*Rc*Rc)))*v;
    float w=pow(f,0.7);
    vec2 u=v/r;
    vec3 g=mix(uGM[k],uGB[k],smoothstep(-0.1,0.95,u.y));
    vec2 hq=(u-vec2(0.0,-0.5))*vec2(0.78,1.0);
    float hs=1.0-smoothstep(0.0,0.95,length(hq));
    g=mix(g,uGC[k],hs*hs*(3.0-2.0*hs));
    labSum+=w*g; chromaSum+=w*length(g.yz); wSum+=w; rSum+=w*r;
  }
  if(wSum<=0.0){ outColor=vec4(0.0); return; }
  vec3 labOut=labSum/wSum;
  float c0=length(labOut.yz), cT=chromaSum/wSum;
  if(c0>0.0001){ labOut.yz*=mix(1.0,clamp(cT/c0,1.0,1.8),0.7); }
  vec3 rgb=toSRGB(labToLinear(labOut));
  float Fs=max(F,0.00000001); float h=inversesqrt(Fs);
  float gh=0.5*length(G)/(Fs*sqrt(Fs));
  float sd=mix((F-1.0)/max(length(G),0.0001), (1.0-h)/max(gh,0.0001), step(1.0,F));
  float aaE=max(uAA,uSoftG*rSum/wSum);
  float a=smoothstep(-aaE,aaE,sd); a=a*a*(3.0-2.0*a);
  outColor=vec4(rgb*a,a);
}`;
function compileProgram(gl,vs,fs){
  const sh=(type,src)=>{ const s=gl.createShader(type); gl.shaderSource(s,src); gl.compileShader(s); if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const p=gl.createProgram(); gl.attachShader(p,sh(gl.VERTEX_SHADER,vs)); gl.attachShader(p,sh(gl.FRAGMENT_SHADER,fs)); gl.linkProgram(p);
  if(!gl.getProgramParameter(p,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}
function makeMetaGL(canvas){
  const gl=canvas.getContext('webgl2',{antialias:false,alpha:true,premultipliedAlpha:true,preserveDrawingBuffer:!(canvas.id==='pMeta'||canvas.id==='pDrop')});
  if(!gl) return null;
  let prog; try{ prog=compileProgram(gl,'#version 300 es\nin vec2 aPos;\nvoid main(){gl_Position=vec4(aPos,0.0,1.0);}',META_FS); }catch(e){ console.error(e); return null; }
  gl.useProgram(prog);
  const buf=gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER,buf); gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  const a=gl.getAttribLocation(prog,'aPos'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);
  const L={}; ['uRes','uB','uGC','uGM','uGB','uK','uAA','uSoftG'].forEach(n=>L[n]=gl.getUniformLocation(prog,n));
  const GC=new Float32Array(15), GM=new Float32Array(15), GB=new Float32Array(15);
  QS.forEach((v,k)=>{ GC.set(hexToLab(v.g[0]),k*3); GM.set(hexToLab(v.g[1]),k*3); GB.set(hexToLab(v.g[2]),k*3); });
  gl.uniform3fv(L.uGC,GC); gl.uniform3fv(L.uGM,GM); gl.uniform3fv(L.uGB,GB);
  const B=new Float32Array(20);
  return function render(parts){
    gl.viewport(0,0,canvas.width,canvas.height); gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT);
    B.fill(0); parts.forEach(p=>B.set([p.x,p.y,p.r*(1+p.q*0.9),1],p.k*4));
    gl.uniform4fv(L.uB,B); gl.uniform2f(L.uRes,canvas.width,canvas.height);
    gl.uniform1f(L.uK,CARD.MERGE);
    gl.uniform1f(L.uSoftG,0.9*Math.pow(CARD.SOFT,1.3));
    gl.uniform1f(L.uAA,Math.max(0.8,canvas.width*0.0011));
    gl.drawArrays(gl.TRIANGLES,0,3);
  };
}
function drawMetaFallback(ctx,parts){
  parts.slice().sort((a,b)=>b.r-a.r).forEach(p=>{
    const G=QS[p.k].g, r=p.r*(1+p.q*0.9), gr=ctx.createRadialGradient(p.x,p.y-r*0.5,0,p.x,p.y,r*1.05);
    gr.addColorStop(0,G[0]); gr.addColorStop(0.55,G[1]); gr.addColorStop(1,G[2]);
    ctx.fillStyle=gr; ctx.beginPath(); ctx.arc(p.x,p.y,r,0,TAU); ctx.fill();
  });
}

/* ================= Shape 3D — eero_svg_shapes_smooth_inflate의 SVG 도형 · 굴절 · 눌림을 WebGL로 옮김 ================= */
const SVGS=[
 {name:'Autonomy',rect:{w:94.357,rx:14.4454,m:[0.707091,0.707123,-0.707091,0.707123,76.5327,6.354]},c:[76.53,73.08],
  grad:{t:[28.5045,-9.14953],a:74.9315,s:[112.38,145.994],local:true},stops:[[0.365192,'#A5DA32'],[0.617747,'#C8E688'],[1,'#FFFD6C']]},
 {name:'Possibility',d:'M69.6045 24.1235C86.3604 11.1921 106.683 8.38146 117.154 18.2915C128.27 28.8112 124.237 49.8339 108.347 66.1753C124.189 82.3874 128.29 103.256 117.295 113.802C106.884 123.788 86.5145 121.091 69.6582 108.236C52.9032 121.164 32.5846 123.974 22.1143 114.065C10.9996 103.546 15.0299 82.5249 30.917 66.1841C15.0803 49.9731 10.9822 29.1089 21.9756 18.564C32.3844 8.5801 52.7498 11.2734 69.6045 24.1235Z',c:[69.63,66.18],
  grad:{t:[69.6355,36.473],a:90,s:[83.5454,108.531]},stops:[[0.102239,'#1BCAC7'],[0.509615,'#ABDBDA'],[1,'#AAE4D1']]},
 {name:'Detachment',d:'M71.665 13.5351C73.2329 11.938 75.8061 11.938 77.3739 13.5351L88.4992 24.8679C89.4144 25.8002 90.7273 26.2268 92.0157 26.0105L107.677 23.3817C109.884 23.0112 111.966 24.5236 112.296 26.7372L114.635 42.4455C114.828 43.7377 115.639 44.8544 116.809 45.4368L131.024 52.5162C133.028 53.5138 133.823 55.9608 132.788 57.9454L125.448 72.0291C124.845 73.1876 124.845 74.568 125.448 75.7265L132.788 89.8102C133.823 91.7948 133.028 94.2418 131.024 95.2395L116.809 102.319C115.639 102.901 114.828 104.018 114.635 105.31L112.296 121.018C111.966 123.232 109.884 124.744 107.677 124.374L92.0157 121.745C90.7273 121.529 89.4144 121.955 88.4992 122.888L77.3739 134.221C75.8061 135.818 73.2329 135.818 71.665 134.221L60.5398 122.888C59.6246 121.955 58.3117 121.529 57.0232 121.745L41.3618 124.374C39.1547 124.744 37.073 123.232 36.7433 121.018L34.4036 105.31C34.2112 104.018 33.3998 102.901 32.2304 102.319L18.0146 95.2395C16.0113 94.2418 15.2162 91.7948 16.2505 89.8102L23.5905 75.7265C24.1943 74.568 24.1943 73.1876 23.5905 72.0291L16.2505 57.9454C15.2162 55.9608 16.0113 53.5138 18.0146 52.5162L32.2304 45.4368C33.3998 44.8544 34.2112 43.7377 34.4036 42.4455L36.7433 26.7372C37.073 24.5236 39.1547 23.0112 41.3618 23.3817L57.0232 26.0105C58.3117 26.2268 59.6246 25.8002 60.5398 24.8679L71.665 13.5351Z',c:[74.52,73.88],
  grad:{t:[74.5195,38.9813],a:90,s:[98.1469,127.498]},stops:[[0.102239,'#A27AFF'],[0.697115,'#F8B6FF'],[1,'#B5B9FF']]},
 {name:'Permission',d:'M100.28 28.8376C100.28 30.6254 101.73 32.0747 103.517 32.0747H121.681C123.469 32.0747 124.918 33.524 124.918 35.3118V97.0505C124.918 98.8383 123.469 100.288 121.681 100.288H103.517C101.73 100.288 100.28 101.737 100.28 103.525V116.782C100.28 118.57 98.831 120.019 97.0431 120.019H43.6717C41.8839 120.019 40.4346 118.57 40.4346 116.782V103.525C40.4346 101.737 38.9853 100.288 37.1974 100.288H19.034C17.2462 100.288 15.7969 98.8383 15.7969 97.0505V35.3118C15.7969 33.524 17.2462 32.0747 19.034 32.0747H37.1974C38.9853 32.0747 40.4346 30.6254 40.4346 28.8376V15.5745C40.4346 13.7867 41.8839 12.3374 43.6717 12.3374H97.0431C98.831 12.3374 100.28 13.7867 100.28 15.5745V28.8376Z',c:[70.36,66.18],
  grad:{t:[70.3574,36.4732],a:90,s:[83.5459,109.986]},stops:[[0,'#8398FF'],[0.341346,'#60C2FF'],[1,'#CDE2FF']]},
 {name:'Protection',d:'M65.0716 13.4941C67.7426 11.952 71.0333 11.952 73.7043 13.4941L118.663 39.4522C121.334 40.9942 122.979 43.8439 122.979 46.9279V98.8447C122.979 101.929 121.334 104.778 118.663 106.321L73.7043 132.279C71.0333 133.821 67.7425 133.821 65.0716 132.279L20.1129 106.321C17.4422 104.778 15.7969 101.929 15.7969 98.8447V46.9279C15.7969 43.8439 17.4422 40.9942 20.1129 39.4522L65.0716 13.4941Z',c:[69.39,72.89],
  grad:{t:[69.3879,38.7435],a:90,s:[96.0272,124.745]},stops:[[0,'#F44E4B'],[0.341346,'#F49D4B'],[1,'#FFCF5F']]}
];
const SH_COL=['#A5DA32','#1BCAC7','#A27AFF','#60C2FF','#F49D4B'];
const DNT=256, DM=60, THICK=0.5;
let DGEO=null;
function buildDropGeos(){
  if(DGEO) return DGEO;
  const pc=document.createElement('canvas').getContext('2d');
  SVGS.forEach(S=>{
    if(S.rect){ const w=S.rect.w,r=S.rect.rx,p=new Path2D(); p.moveTo(r,0); p.arcTo(w,0,w,w,r); p.arcTo(w,w,0,w,r); p.arcTo(0,w,0,0,r); p.arcTo(0,0,w,0,r); p.closePath(); S.path=p; S.m=S.rect.m; }
    else { S.path=new Path2D(S.d); S.m=[1,0,0,1,0,0]; }
    const inside=(x,y)=>{ pc.setTransform(S.m[0],S.m[1],S.m[2],S.m[3],S.m[4],S.m[5]); const v=pc.isPointInPath(S.path,x,y); pc.setTransform(1,0,0,1,0,0); return v; };
    const cast=(cx,cy)=>{ const rs=[]; for(let i=0;i<DNT;i++){ const th=i/DNT*TAU, dx=Math.cos(th), dy=-Math.sin(th); let lo=0,hi=110; for(let k=0;k<24;k++){ const mid=(lo+hi)/2; if(inside(cx+dx*mid,cy+dy*mid)) lo=mid; else hi=mid; } rs.push(lo); } return rs; };
    const rs0=cast(S.c[0],S.c[1]);
    let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
    rs0.forEach((r,i)=>{ const th=i/DNT*TAU, x=S.c[0]+Math.cos(th)*r, y=S.c[1]-Math.sin(th)*r; x0=Math.min(x0,x); x1=Math.max(x1,x); y0=Math.min(y0,y); y1=Math.max(y1,y); });
    S.c=[(x0+x1)/2,(y0+y1)/2]; S.raw=cast(S.c[0],S.c[1]);
    S.stops.forEach(st=>st[2]=hexRGB(st[1]));
  });
  const UMAX=Math.max(...SVGS.map(S=>Math.max(...S.raw)));
  const blur=(rs)=>{ const o=rs.slice(); for(let i=0;i<DNT;i++) rs[i]=(o[(i-1+DNT)%DNT]+2*o[i]+o[(i+1)%DNT])/4; };
  function levelsOf(raw){ const L=[]; const rs=raw.map(r=>r/UMAX); for(let b=0;b<4;b++) blur(rs); L.push(rs.slice()); let done=4; [12,40,120,360,900].forEach(n=>{ for(let b=done;b<n;b++) blur(rs); done=n; L.push(rs.slice()); }); return L; }
  function ringProf(L,g){ const u=Math.pow(Math.max(0,1-g),0.5)*(L.length-1), k=Math.min(Math.floor(u),L.length-2), f=u-k, a=L[k], b=L[k+1]; return a.map((v,i)=>v+(b[i]-v)*f); }
  function gradColor(S,lx,ly){
    let X=S.c[0]+lx*UMAX, Y=S.c[1]-ly*UMAX;
    if(S.grad.local){ const m=S.m, det=m[0]*m[3]-m[1]*m[2], px=X-m[4], py=Y-m[5]; X=(m[3]*px-m[2]*py)/det; Y=(-m[1]*px+m[0]*py)/det; }
    const g=S.grad, a=g.a*Math.PI/180, qx=X-g.t[0], qy=Y-g.t[1];
    const rx=qx*Math.cos(a)+qy*Math.sin(a), ry=-qx*Math.sin(a)+qy*Math.cos(a);
    const t=Math.hypot(rx/g.s[0],ry/g.s[1]), st=S.stops;
    if(t<=st[0][0]) return st[0][2];
    if(t>=st[st.length-1][0]) return st[st.length-1][2];
    for(let i=0;i<st.length-1;i++) if(t<=st[i+1][0]){ const f=(t-st[i][0])/(st[i+1][0]-st[i][0]), A=st[i][2], B=st[i+1][2]; return [A[0]+(B[0]-A[0])*f, A[1]+(B[1]-A[1])*f, A[2]+(B[2]-A[2])*f]; }
    return st[st.length-1][2];
  }
  const mk=(DNT,DM)=>SVGS.map(S=>{
    const L=levelsOf(S.raw), nv=(DM+1)*DNT;
    const pos=new Float32Array(nv*3), col=new Float32Array(nv*3), nor=new Float32Array(nv*3), idx=new Uint16Array(DM*DNT*6);
    for(let j=0;j<=DM;j++){
      const ph=-Math.PI/2+Math.PI*j/DM, c=Math.cos(ph), s=Math.sin(ph), g=Math.pow(Math.max(c,0),0.42), z=THICK*Math.sign(s)*Math.pow(Math.abs(s),0.75), rs=ringProf(L,g);
      for(let i=0;i<DNT;i++){ const th=i/DNT*TAU, r=rs[i*(256/DNT)]*g, x=r*Math.cos(th), y=r*Math.sin(th), q=(j*DNT+i)*3; pos[q]=x; pos[q+1]=y; pos[q+2]=z; const cc=gradColor(S,x,y); col[q]=cc[0]; col[q+1]=cc[1]; col[q+2]=cc[2]; }
    }
    let n=0;
    for(let j=0;j<DM;j++) for(let i=0;i<DNT;i++){ const a=j*DNT+i, b=j*DNT+(i+1)%DNT, c=(j+1)*DNT+i, e=(j+1)*DNT+(i+1)%DNT; idx[n++]=a; idx[n++]=b; idx[n++]=c; idx[n++]=b; idx[n++]=e; idx[n++]=c; }
    for(let f=0;f<idx.length;f+=3){
      const ia=idx[f]*3, ib=idx[f+1]*3, ic=idx[f+2]*3;
      const ux=pos[ib]-pos[ia], uy=pos[ib+1]-pos[ia+1], uz=pos[ib+2]-pos[ia+2], vx=pos[ic]-pos[ia], vy=pos[ic+1]-pos[ia+1], vz=pos[ic+2]-pos[ia+2];
      const nx=uy*vz-uz*vy, ny=uz*vx-ux*vz, nz=ux*vy-uy*vx;
      for(const v of [ia,ib,ic]){ nor[v]+=nx; nor[v+1]+=ny; nor[v+2]+=nz; }
    }
    let zs=0; for(let v=(DM-3)*DNT; v<(DM-1)*DNT; v++) zs+=nor[v*3+2];
    const fl=zs<0?-1:1;
    for(let v=0;v<nv;v++){ const q=v*3, l=Math.hypot(nor[q],nor[q+1],nor[q+2])||1; nor[q]*=fl/l; nor[q+1]*=fl/l; nor[q+2]*=fl/l; }
    let mr=0,mg=0,mb=0; for(let v=0;v<nv;v++){ mr+=col[v*3]; mg+=col[v*3+1]; mb+=col[v*3+2]; }
    return { pos, nor, col, idx, maxR: Math.max(...L[0]), mid:[mr/nv,mg/nv,mb/nv] };
  });
  /* the three detail levels are built the first time they are needed (the big one costs the most) */
  const TIER={hi:[256,60],mid:[128,32],lo:[64,16]}, built={};
  const tier=n=>built[n]||(built[n]=mk(TIER[n][0],TIER[n][1]));
  DGEO=[]; for(let i=0;i<SVGS.length;i++) Object.defineProperty(DGEO,i,{get:()=>tier('hi')[i]});
  Object.defineProperty(DGEO,'lo',{get:()=>tier('lo')}); Object.defineProperty(DGEO,'mid',{get:()=>tier('mid')}); DGEO.tier=tier;
  return DGEO;
}
const DROP_VS = `
attribute vec3 aPos; attribute vec3 aNor; attribute vec3 aCol;
uniform vec2 uRes; uniform vec2 uC; uniform vec3 uS; uniform mat3 uR;
uniform float uTime; uniform float uSeed; uniform vec3 uHit; uniform float uHitT; uniform float uAmp; uniform float uSoft;
varying vec3 vN; varying vec3 vC; varying vec3 vP; varying float vW;
void main(){
  vec3 p=aPos; vec3 n=aNor;
  float d=distance(p,uHit);
  float decay=exp(-uHitT*(2.6/max(uSoft,0.2)));
  float wave=uAmp*decay*sin(uHitT*13.0-d*7.0)*exp(-d*0.7);
  float dent=-uAmp*exp(-uHitT*5.0)*exp(-d*d*3.5);
  float idle=0.03*uSoft*sin(uTime*1.9+p.x*2.6+uSeed)*sin(uTime*1.5+p.y*2.8+uSeed*0.7);
  float disp=(wave*0.3+dent*0.45)*uSoft+idle;
  p+=n*disp; vW=disp;
  vec3 wp=uR*(p*uS);
  vN=normalize(uR*(n/uS)); vC=aCol; vP=p;
  vec2 sp=vec2(uC.x+wp.x, uC.y-wp.y);
  gl_Position=vec4(sp.x/uRes.x*2.0-1.0, 1.0-sp.y/uRes.y*2.0, 0.0, 1.0);
}`;
const DROP_FS = `
precision highp float;
uniform float uFade; uniform float uBack; uniform float uSSS; uniform float uPastel; uniform float uContrast; uniform float uShade; uniform vec3 uMid;
varying vec3 vN; varying vec3 vC; varying vec3 vP; varying float vW;
void main(){
  if(uBack>0.5) discard;
  vec3 N=normalize(vN);
  if(N.z<0.0) discard;
  float ndv=clamp(N.z,0.0,1.0); float fr=1.0-ndv;
  vec3 c=uMid+(vC-uMid)*uContrast;
  float lc=dot(c,vec3(0.299,0.587,0.114));
  c=mix(vec3(lc),c,1.0+(uContrast-1.0)*0.35);
  c=clamp(c,0.0,1.0);
  c=mix(c,vec3(1.0),uPastel*0.45);
  vec3 Lk=normalize(vec3(-0.55,0.75,0.6));
  float k=clamp((dot(N,Lk)+0.7)/1.7,0.0,1.0); k=k*k*(3.0-2.0*k); k=mix(1.0,k,uShade);
  vec3 warm=vec3(1.04,1.0,0.94), cool=vec3(0.80,0.86,1.0);
  vec3 col=c*mix(cool*0.86,warm*1.06,k);
  float sss=pow(fr,2.2)*(0.55+0.45*k);
  col=mix(col,mix(c,vec3(1.0,0.99,0.93),0.65),uSSS*0.55*sss);
  col+=vec3(1.0,0.97,0.88)*uSSS*0.10*pow(max(dot(N,Lk),0.0),2.0);
  col=mix(col,col*vec3(0.88,0.93,1.06),clamp(-N.y,0.0,1.0)*0.35*uShade);
  gl_FragColor=vec4(clamp(col,0.0,1.0),uFade);
}`;
/* 회전 행렬 R = Rx(x)·Ry(y), column-major */
function rotMat(x,y){ const cx=Math.cos(x), sx=Math.sin(x), cy=Math.cos(y), sy=Math.sin(y); return [ cy, sx*sy, -cx*sy,  0, cx, sx,  sy, -sx*cy, cx*cy ]; }
/* 도형 하나의 현재 자세 (회전 · 떠오름 · 출렁임) */
function dropPose(p,t,view,f){
  const ph=p.k*0.9+(p.ph||0), soft=CARD.SQUISH;
  const j = f ? f.sq*Math.exp(-f.sqT*2.4/Math.max(soft,0.2))*Math.sin(f.sqT*11)*0.14*soft : 0;
  return { rx: view.rx+Math.cos(t*0.6+ph)*0.14, ry: view.ry+Math.sin(t*0.7+ph)*0.4, fy: Math.sin(t*1.1+ph)*0.07, j };
}
function makeDropGL(canvas){
  const gl=canvas.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:true,preserveDrawingBuffer:!(canvas.id==='pMeta'||canvas.id==='pDrop')});
  if(!gl) return null;
  let prog; try{ prog=compileProgram(gl,DROP_VS,DROP_FS); }catch(e){ console.error(e); return null; }
  gl.useProgram(prog);
  const tierBufs={};
  const getBufs=name=>tierBufs[name]||(tierBufs[name]=buildDropGeos().tier(name).map(g=>{
    const mk=(data,target)=>{ const b=gl.createBuffer(); gl.bindBuffer(target,b); gl.bufferData(target,data,gl.STATIC_DRAW); return b; };
    return { pos:mk(g.pos,gl.ARRAY_BUFFER), nor:mk(g.nor,gl.ARRAY_BUFFER), col:mk(g.col,gl.ARRAY_BUFFER), idx:mk(g.idx,gl.ELEMENT_ARRAY_BUFFER), n:g.idx.length, mid:g.mid };
  }));
  const A={ pos:gl.getAttribLocation(prog,'aPos'), nor:gl.getAttribLocation(prog,'aNor'), col:gl.getAttribLocation(prog,'aCol') };
  const L={}; ['uRes','uC','uS','uR','uTime','uSeed','uHit','uHitT','uAmp','uSoft','uBg','uRefr','uTint','uBack','uGloss','uFade','uSSS','uPastel','uContrast','uShade','uMid'].forEach(n=>L[n]=gl.getUniformLocation(prog,n));
  const tex=gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D,tex);
  [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T].forEach(w=>gl.texParameteri(gl.TEXTURE_2D,w,gl.CLAMP_TO_EDGE));
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.uniform1i(L.uBg,0);
  // 굴절로 비쳐 보일 배경 (카드 배경 그라디언트)
  const bgCv=document.createElement('canvas'); let bgKey='';
  function syncBg(){
    const key=canvas.width+'x'+canvas.height; if(key===bgKey) return; bgKey=key;
    bgCv.width=canvas.width; bgCv.height=canvas.height; paintBG(bgCv.getContext('2d'),bgCv.width,bgCv.height);
    gl.bindTexture(gl.TEXTURE_2D,tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,bgCv);
  }
  function render(parts,t,view,fx){
    syncBg();
    gl.viewport(0,0,canvas.width,canvas.height); gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D,tex);
    gl.uniform2f(L.uRes,canvas.width,canvas.height); gl.uniform1f(L.uTime,t);
    gl.uniform1f(L.uSSS,1.0); gl.uniform1f(L.uPastel,0.1); gl.uniform1f(L.uContrast,1.05); gl.uniform1f(L.uShade,0.35); gl.uniform1f(L.uTint,CARD.TINT); gl.uniform1f(L.uGloss,CARD.GLOSS); gl.uniform1f(L.uSoft,CARD.SQUISH); gl.uniform1f(L.uRefr,CARD.REFR);
    const list=parts.slice().sort((a,b)=>a.x-b.x);   // overlapping: the one further right sits on top
    for(const p of list){
      const b=getBufs(p.lod===1||p.lod===true?'lo':p.lod===2?'mid':'hi')[p.k], f=('fx' in p)?p.fx:(fx&&fx[p.k]), pose=dropPose(p,t,view,f);
      gl.bindBuffer(gl.ARRAY_BUFFER,b.pos); gl.enableVertexAttribArray(A.pos); gl.vertexAttribPointer(A.pos,3,gl.FLOAT,false,0,0);
      gl.bindBuffer(gl.ARRAY_BUFFER,b.nor); gl.enableVertexAttribArray(A.nor); gl.vertexAttribPointer(A.nor,3,gl.FLOAT,false,0,0);
      gl.bindBuffer(gl.ARRAY_BUFFER,b.col); gl.enableVertexAttribArray(A.col); gl.vertexAttribPointer(A.col,3,gl.FLOAT,false,0,0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,b.idx);
      gl.uniformMatrix3fv(L.uR,false,new Float32Array(rotMat(pose.rx,pose.ry)));
      gl.uniform2f(L.uC,p.x,p.y-pose.fy*p.r);
      gl.uniform3f(L.uS,p.r*(1+pose.j*0.7),p.r*(1-pose.j),p.r*(1+pose.j*0.4));
      gl.uniform3f(L.uMid,b.mid[0],b.mid[1],b.mid[2]); gl.uniform1f(L.uSeed,p.k*1.7); gl.uniform1f(L.uFade,p.dim?0.28:1);
      gl.uniform3f(L.uHit, f?f.hit[0]:0, f?f.hit[1]:0, f?f.hit[2]:0.5);
      gl.uniform1f(L.uHitT, f?f.hitT:99); gl.uniform1f(L.uAmp, f?f.amp:0);
      gl.uniform1f(L.uBack,0); gl.drawElements(gl.TRIANGLES,b.n,gl.UNSIGNED_SHORT,0);
    }
  }
  return render;
}
/* 바닥 그림자 (원본: 도형 색으로 물든 부드러운 타원) */
function drawDropShadows(ctx,parts,t,view,fx){
  for(const p of parts){
    const pose=dropPose(p,t,view,fx&&fx[p.k]), op=clamp(0.32-pose.fy*0.6,0,1)*(p.dim?0.28:1);
    ctx.save(); ctx.translate(p.x,p.y+1.38*p.r); ctx.scale(1.2*p.r*(1-pose.fy+pose.j*0.5),0.45*p.r*(1-pose.fy));
    const g=ctx.createRadialGradient(0,0,0,0,0,1);
    g.addColorStop(0,rgba(SH_COL[p.k],0.9*op)); g.addColorStop(0.5,rgba(SH_COL[p.k],0.3*op)); g.addColorStop(1,rgba(SH_COL[p.k],0));
    ctx.fillStyle=g; ctx.beginPath(); ctx.arc(0,0,1,0,TAU); ctx.fill(); ctx.restore();
  }
}
/* 화면 좌표 → 도형 로컬 좌표 (누른 자리 계산용) */
function dropLocalHit(p,px,py,t,view,f){
  const pose=dropPose(p,t,view,f), vx=(px-p.x)/p.r, vy=-(py-(p.y-pose.fy*p.r))/p.r, vz=0.42;
  const m=rotMat(pose.rx,pose.ry); // column-major → R^T·v
  return [ m[0]*vx+m[1]*vy+m[2]*vz, m[3]*vx+m[4]*vy+m[5]*vz, m[6]*vx+m[7]*vy+m[8]*vz ];
}
function dropRadius(k){ return buildDropGeos().tier('mid')[k].maxR; }
function drawShapesFlat(ctx,parts){
  parts.forEach(p=>{ ctx.fillStyle=SH_COL[p.k]; ctx.beginPath(); ctx.arc(p.x,p.y,p.r*0.85,0,TAU); ctx.fill(); });
}

/* ================= 배경 · 카드 텍스트 ================= */
function paintBG(ctx,W,H){
  const g=ctx.createRadialGradient(W/2,H*1.05,0,W/2,H*1.05,Math.max(W*0.75,H));
  BG.stops.forEach(([o,c])=>g.addColorStop(o,c));
  ctx.fillStyle=g; ctx.fillRect(0,0,W,H);
}
const BG_CSS = `radial-gradient(${CARD.RATIO*100}% 100% at 50% 105%, ${BG.stops.map(([o,c])=>c+' '+o*100+'%').join(', ')})`;

/* 하단 eero 로고 (첨부 SVG, viewBox 1033.07 × 271.04) */
const LOGO_PATHS = [
  "M897.55,271.04c-38.68,0-74.88-16.19-100.59-44.71-25.71,28.51-61.91,44.71-100.59,44.71-74.73,0-135.52-60.79-135.52-135.52S621.65,0,696.38,0c38.68,0,74.88,16.19,100.59,44.71,25.71-28.51,61.91-44.71,100.59-44.71,74.73,0,135.52,60.79,135.52,135.52s-60.79,135.52-135.52,135.52ZM796.96,204.27l5.48,6.88c23.22,29.16,57.89,45.89,95.11,45.89,67.01,0,121.52-54.51,121.52-121.52s-54.51-121.52-121.52-121.52c-37.22,0-71.89,16.73-95.11,45.89l-5.48,6.88-5.48-6.88c-23.22-29.16-57.89-45.89-95.11-45.89-67.01,0-121.52,54.51-121.52,121.52s54.51,121.52,121.52,121.52c37.22,0,71.89-16.73,95.11-45.89l5.48-6.88Z",
  "M336.7,271.04c-38.68,0-74.88-16.19-100.59-44.71-25.71,28.51-61.91,44.71-100.59,44.71C60.79,271.04,0,210.25,0,135.52S60.79,0,135.52,0c38.68,0,74.88,16.19,100.59,44.71C261.81,16.19,298.02,0,336.7,0c74.73,0,135.52,60.79,135.52,135.52s-60.79,135.52-135.52,135.52ZM236.11,204.27l5.48,6.88c23.22,29.16,57.89,45.89,95.11,45.89,67.01,0,121.52-54.51,121.52-121.52S403.7,14,336.7,14c-37.22,0-71.89,16.73-95.11,45.89l-5.48,6.88-5.48-6.88c-23.22-29.16-57.89-45.89-95.11-45.89-67.01,0-121.52,54.51-121.52,121.52s54.51,121.52,121.52,121.52c37.22,0,71.89-16.73,95.11-45.89l5.48-6.88Z",
  "M206.01,154.07c-2.52,11.03-9.48,23.03-19.16,32.7-29.22,29.22-74.31,29.42-103.14.58-28.83-28.83-28.64-74.31.39-103.33,29.03-29.03,74.31-29.03,102.95-.39,15.87,15.87,23.41,36.96,21.48,58.63H79.26c1.55,12.38,6.77,23.8,16.25,33.28,21.67,21.67,55.54,21.48,78.57-1.55,5.81-5.81,10.25-12.19,13.16-19.74l18.77-.2ZM80.81,125.62h110.3c-1.55-11.22-7.55-21.87-15.87-30.19-21.67-21.67-55.73-21.28-78.37,1.36-8.52,8.52-13.74,18.38-16.06,28.83Z",
  "M399.77,98.69c6.02,9.58,9.58,22.99,9.58,36.67,0,41.32-31.74,73.34-72.52,73.34-40.77,0-72.79-32.29-72.79-73.34,0-41.05,32.02-73.07,72.52-73.07,22.44,0,42.69,9.58,56.65,26.27l-91.4,91.4c9.85,7.66,21.62,12.04,35.03,12.04,30.65,0,54.46-24.09,54.46-56.65,0-8.21-1.37-15.87-4.65-23.26l13.13-13.41ZM291.13,167.1l78-77.99c-9.03-6.84-20.8-10.13-32.57-10.13-30.65,0-54.46,24.36-54.46,56.38,0,12.04,3.28,22.71,9.03,31.74Z",
  "M970.89,135.36c0,41.32-32.02,73.34-73.34,73.34s-73.34-32.29-73.34-73.34,32.02-73.07,73.34-73.07,73.34,32.02,73.34,73.07ZM952.83,135.36c0-32.29-23.53-56.38-55.28-56.38s-55.28,24.09-55.28,56.38,23.53,56.65,55.28,56.65,55.28-24.09,55.28-56.65Z",
  "M674.1,202.65v-111.73h-22.67v-17.77h40.44l.7,17.53c6.78-10.29,18-17.53,32.02-17.53h30.8v17.77h-30.8c-17.53,0-31.79,10.99-31.79,29.45v82.28h-18.7Z"
  ];
const LOGO_W=1033.07, LOGO_H=271.04;
let LOGO2D=null;
function drawLogo(ctx,cx,cy,w,color){
  if(!LOGO2D){ LOGO2D=LOGO_PATHS.map(d=>new Path2D(d)); const c=new Path2D(); c.arc(516.54,79.1,14.62,0,TAU); c.moveTo(531.16,191.89); c.arc(516.54,191.89,14.62,0,TAU); LOGO2D.push(c); }
  const sc=w/LOGO_W;
  ctx.save(); ctx.translate(cx-w/2,cy-LOGO_H*sc/2); ctx.scale(sc,sc); ctx.fillStyle=color||'#000';
  LOGO2D.forEach(p=>ctx.fill(p)); ctx.restore();
}

/* ================= 추천 문장 =================
   가장 큰 입자(지금 가장 부족한 속성)에 맞춰 한 문장을 골라요. 모두 고르게 작으면 기본 문장. */
const HEADLINES = [
  [['Your Clock,\nYour Call.','내 시간의 시작은 내가 정해봐요'], ['Own the Hours.\nSet Your Pace.','시간을 내 것으로, 속도도 내 마음대로']],                                  // 시간 조정 자율성
  [['Choose What\nFeels Right.','마음이 가는 쪽을 골라요'], ['Not a Must.\nJust a Maybe.','해야 하는 일 말고, 하고 싶은 일을 해봐요!'], ['Pick Your Own\nNext Move.','다음은 내 뜻대로 움직여볼까요?']], // 행동 선택 가능성
  [['Log Off.\nYour Mind, Too.','지금은 잠시 로그아웃!'], ['Leave Work\nat the Door.','일은 문 앞에 두고 와요']],                                                            // 심리적 분리
  [['Rest Is Not\na Waste of Time.','쉬는 건 시간 낭비가 아니에요'], ['Doing Nothing\nIs Doing Something.','아무것도 안 하는 것조차 이 시간을 보내는 방법이에요']],             // 생산성 압박 자유
  [['Do Not Disturb.\nThis Time Is Mine.','방해 금지! 지금 시간은 나의 것'], ['Guard Your Hours.\nThey Are Yours.','나의 시간을 지켜요'], ['Mute the Noise.\nKeep the Moment.','소음을 끄고 이 순간을 지켜봐요']], // 외부 개입 자유
];
const HEADLINE_FREE = [['No Score. No Goal.\nJust Time!','점수도, 목표도 필요 없어요. 그냥 시간을 즐겨봐요!'], ['This Moment\nBelongs to You.','이 순간은 온전히 당신의 것이에요']];
const HEADLINE_MIN = 40;   // 가장 큰 값이 이보다 작으면(모두 충분히 소유) 기본 문장
/* [영문, 한글 번역] */
function headlineOf(st){
  const mx=Math.max(...st.q);
  if(mx<HEADLINE_MIN) return HEADLINE_FREE[st.seed%HEADLINE_FREE.length];
  const k=st.q.indexOf(mx), L=HEADLINES[k];
  return L[st.seed%L.length];
}
/* 문구 '지금 서현은 여유롭게 티타임하는 시간' → ['지금 서현은','여유롭게 티타임하는 시간'] */
function splitPhrase(text){
  const m=/^(지금 \S*?[은는])\s+(.*)$/.exec((text||'').trim());
  return m ? [m[1],m[2]] : ['',(text||'').trim()];
}
function dateStr(){ const d=new Date(); return `${d.getFullYear()}.${String(d.getMonth()+1).padStart(2,'0')}.${String(d.getDate()).padStart(2,'0')}`; }

/* 카드 위 글자: 상단 한 줄 문구 · 큰 영문 문장 · (속성별 %) · 하단 eero 로고 */
function drawLabels(ctx,W,H,st,opt){
  opt=opt||{};
  const s=W/1080;
  ctx.save(); ctx.textBaseline='alphabetic'; ctx.textAlign='left';
  // 상단: 지금 서현은 + (굵게) 문구
  let [who,phrase]=splitPhrase(st.text);
  let ghost=false;
  if(!phrase && opt.who){ who=opt.who; phrase=opt.placeholder||''; ghost=true; }
  if(who||phrase){
    const f1=`400 ${40*s}px ${SANS}`, f2=`700 ${40*s}px ${SANS}`, gap=12*s;
    ctx.font=f1; const w1=who?ctx.measureText(who).width:0;
    ctx.font=f2; const w2=phrase?ctx.measureText(phrase).width:0;
    const tw=w1+(who&&phrase?gap:0)+w2; let x=(W-tw)/2; const y=148*s;
    ctx.fillStyle='#8A8A8A'; ctx.font=f1; if(who){ ctx.fillText(who,x,y); x+=w1+gap; }
    ctx.fillStyle=ghost?'#C8C8C8':'#7A7A7A'; ctx.font=f2; if(phrase) ctx.fillText(phrase,x,y);
  }
  // 큰 영문 문장 (마지막 카드에만)
  if(opt.headline!==false){
    const [en,ko]=headlineOf(st);
    ctx.fillStyle=BG.ink; ctx.textAlign='center'; ctx.font=`500 ${80*s}px ${SANS}`;
    en.split('\n').forEach((line,i)=>ctx.fillText(line,W/2,(272+88*i)*s,W-120*s));   // 행간 88
    ctx.fillStyle='#8A8A8A'; ctx.font=`400 ${30*s}px ${SANS}`; ctx.fillText(ko,W/2,446*s,W-120*s);   // 영문 아래 여백
  }
  // 속성별 퍼센트
  if(CARD.SHOW_PCT){
    const colW=172*s, x0=W/2-colW*2.5, y=H-226*s;
    QS.forEach((v,k)=>{
      const cx=x0+colW*(k+0.5);
      ctx.font=`600 ${30*s}px ${SANS}`; const t=ownOf(st,k)+'%', tw=ctx.measureText(t).width;
      ctx.fillStyle=v.hex; ctx.beginPath(); ctx.arc(cx-tw/2-10*s,y-10*s,9*s,0,TAU); ctx.fill();
      ctx.fillStyle='#3A3A3A'; ctx.textAlign='center'; ctx.fillText(t,cx+9*s,y);
      ctx.fillStyle='#9A9A9A'; ctx.font=`400 ${19*s}px ${SANS}`; ctx.fillText(v.name,cx,y+34*s,colW-8*s);
    });
  }
  ctx.restore();
  drawLogo(ctx,W/2,H-82*s,262*s,'#000');
}
async function fontsReady(){
  try{ await Promise.all([ document.fonts.load(`400 40px "Asta Sans"`,'지금 서현은 Time'), document.fonts.load(`500 80px "articulat-cf"`,'No Score'), document.fonts.load(`600 30px "articulat-cf"`,'80%'), document.fonts.load(`700 40px "Asta Sans"`,'여유로운') ]); }catch(e){}
}

/* ================= 카드 한 장 그리기 (저장용 1080×1350) ================= */
const EXP={};
async function renderCard(st,W){
  W=W||1080; const H=Math.round(W*CARD.RATIO);
  await fontsReady();
  const c=document.createElement('canvas'); c.width=W; c.height=H;
  const ctx=c.getContext('2d');
  paintBG(ctx,W,H);
  const T=st.t||0, parts=particles(st,buildBase(st.seed),T,W);
  const key=st.theme+W;
  if(!EXP[key]){ const cv=document.createElement('canvas'); cv.width=W; cv.height=H; EXP[key]={ cv, r: st.theme==='metaball' ? makeMetaGL(cv) : makeDropGL(cv) }; }
  const E=EXP[key];
  if(st.theme==='metaball'){ if(E.r){ E.r(parts); ctx.drawImage(E.cv,0,0); } else drawMetaFallback(ctx,parts); }
  else { const view={rx:st.pitch, ry:st.yaw}; drawDropShadows(ctx,parts,T,view); if(E.r){ E.r(parts,T,view); ctx.drawImage(E.cv,0,0); } else drawShapesFlat(ctx,parts); }
  drawLabels(ctx,W,H,st);
  return c;
}


/* ================= 움직이는 GIF 만들기 =================
   카드를 짧게 여러 장 그려서(앞으로 → 뒤로 되감기) 끊김 없이 반복되는 GIF로 묶어요.
   팔레트 255색 + 순서 디더링, 바뀐 부분만 저장해서 용량을 줄여요. */
const GIF_OPT = { W: 480, FRAMES: 24, STEP: 0.2, DELAY: 9 };   // 9 = 0.09초
function buildPalette(frames,W,H){
  const hist=new Uint32Array(32768);
  frames.forEach(d=>{ for(let i=0;i<d.length;i+=8){ hist[((d[i]>>3)<<10)|((d[i+1]>>3)<<5)|(d[i+2]>>3)]++; } });
  // 배경처럼 넓은 색이 팔레트를 독차지하지 않도록 개수의 제곱근으로 가중치를 줘요
  const wt=new Float32Array(32768); for(let k=0;k<32768;k++) wt[k]=Math.sqrt(hist[k]);
  const keys=[]; for(let k=0;k<32768;k++) if(hist[k]) keys.push(k);
  const ch=(k,c)=> c===0 ? k>>10 : c===1 ? (k>>5)&31 : k&31;
  const boxStat=b=>{ let mn=[31,31,31], mx=[0,0,0], cnt=0; for(const k of b){ for(let c=0;c<3;c++){ const v=ch(k,c); if(v<mn[c]) mn[c]=v; if(v>mx[c]) mx[c]=v; } cnt+=wt[k]; } return {mn,mx,cnt}; };
  let boxes=[keys];
  while(boxes.length<255){
    let bi=-1, best=-1, axis=0;
    boxes.forEach((b,i)=>{ if(b.length<2) return; const st=boxStat(b); for(let c=0;c<3;c++){ const sc=(st.mx[c]-st.mn[c])*(st.mx[c]-st.mn[c])*Math.sqrt(st.cnt); if(sc>best){ best=sc; bi=i; axis=c; } } });
    if(bi<0) break;
    const b=boxes[bi].slice().sort((x,y)=>ch(x,axis)-ch(y,axis));
    let tot=0; b.forEach(k=>tot+=wt[k]); let acc=0, cut=1;
    for(let i=0;i<b.length-1;i++){ acc+=wt[b[i]]; if(acc>=tot/2){ cut=i+1; break; } }
    boxes.splice(bi,1,b.slice(0,cut),b.slice(cut));
  }
  const pal=new Uint8Array(256*3);
  boxes.forEach((b,i)=>{ let r=0,g=0,bl=0,n=0; for(const k of b){ const w=wt[k]; r+=ch(k,0)*w; g+=ch(k,1)*w; bl+=ch(k,2)*w; n+=w; } pal[i*3]=Math.round(r/n*8.226); pal[i*3+1]=Math.round(g/n*8.226); pal[i*3+2]=Math.round(bl/n*8.226); });
  return { pal, n: boxes.length };
}
const BAYER=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
function indexFrame(d,W,H,P,cache){
  const out=new Uint8Array(W*H);
  for(let y=0,i=0;y<H;y++) for(let x=0;x<W;x++,i++){
    const o=(BAYER[(y&3)*4+(x&3)]/16-0.47)*7, q=i*4;
    const r=clamp(d[q]+o,0,255)>>3, g=clamp(d[q+1]+o,0,255)>>3, b=clamp(d[q+2]+o,0,255)>>3, key=(r<<10)|(g<<5)|b;
    let v=cache[key];
    if(v<0){ let best=1e9; const R=r*8.226, G=g*8.226, B=b*8.226; for(let p=0;p<P.n;p++){ const dr=P.pal[p*3]-R, dg=P.pal[p*3+1]-G, db=P.pal[p*3+2]-B, e=dr*dr*2+dg*dg*4+db*db*3; if(e<best){ best=e; v=p; } } cache[key]=v; }
    out[i]=v;
  }
  return out;
}
function lzwEncode(ix,out){
  const minCode=8, clear=256, eoi=257; let size=9, next=258;
  const dict=new Map(); let cur=0, bits=0, blk=[];
  const flushBlk=()=>{ if(blk.length){ out.push(blk.length,...blk); blk=[]; } };
  const emit=code=>{ cur|=code<<bits; bits+=size; while(bits>=8){ blk.push(cur&255); cur>>>=8; bits-=8; if(blk.length===255) flushBlk(); } };
  out.push(minCode); emit(clear);
  let prefix=ix[0];
  for(let i=1;i<ix.length;i++){
    const k=ix[i], key=prefix*256+k, v=dict.get(key);
    if(v!==undefined){ prefix=v; continue; }
    emit(prefix);
    if(next<4096){ dict.set(key,next++); if(next>(1<<size) && size<12) size++; }
    else { emit(clear); dict.clear(); size=9; next=258; }
    prefix=k;
  }
  emit(prefix); if(next>=(1<<size) && size<12) size++;
  emit(eoi);
  if(bits>0) blk.push(cur&255);
  flushBlk(); out.push(0);
}
async function makeCardGif(st,onProgress){
  const W=GIF_OPT.W, H=Math.round(W*CARD.RATIO), N=GIF_OPT.FRAMES, t0=st.t||0, frames=[];
  for(let i=0;i<N;i++){
    const c=await renderCard(Object.assign({},st,{t:t0+i*GIF_OPT.STEP}),W);
    frames.push(c.getContext('2d').getImageData(0,0,W,H).data);
    onProgress && onProgress(0.6*(i+1)/N); await new Promise(r=>setTimeout(r,0));
  }
  const P=buildPalette(frames,W,H), cache=new Int16Array(32768).fill(-1), TR=255;
  const idx=[]; for(let i=0;i<N;i++){ idx.push(indexFrame(frames[i],W,H,P,cache)); onProgress && onProgress(0.6+0.2*(i+1)/N); await new Promise(r=>setTimeout(r,0)); }
  const order=[]; for(let i=0;i<N;i++) order.push(i); for(let i=N-2;i>0;i--) order.push(i);
  const out=[]; const w16=v=>out.push(v&255,(v>>8)&255);
  [...'GIF89a'].forEach(c=>out.push(c.charCodeAt(0))); w16(W); w16(H); out.push(0xF7,0,0);
  for(let i=0;i<256*3;i++) out.push(P.pal[i]);
  out.push(0x21,0xFF,0x0B,...[...'NETSCAPE2.0'].map(c=>c.charCodeAt(0)),0x03,0x01,0,0,0);
  let prev=null;
  for(let f=0;f<order.length;f++){
    const cur=idx[order[f]];
    let x0=0,y0=0,x1=W-1,y1=H-1, sub;
    if(prev){
      x0=W; y0=H; x1=-1; y1=-1;
      for(let y=0,i=0;y<H;y++) for(let x=0;x<W;x++,i++) if(cur[i]!==prev[i]){ if(x<x0)x0=x; if(x>x1)x1=x; if(y<y0)y0=y; if(y>y1)y1=y; }
      if(x1<0){ x0=0; y0=0; x1=0; y1=0; }
    }
    const w=x1-x0+1, h=y1-y0+1; sub=new Uint8Array(w*h);
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const i=(y+y0)*W+(x+x0); sub[y*w+x] = (prev && cur[i]===prev[i]) ? TR : cur[i]; }
    out.push(0x21,0xF9,0x04,(1<<2)|1); w16(GIF_OPT.DELAY); out.push(TR,0);
    out.push(0x2C); w16(x0); w16(y0); w16(w); w16(h); out.push(0);
    lzwEncode(sub,out);
    prev=cur;
    onProgress && onProgress(0.8+0.2*(f+1)/order.length); await new Promise(r=>setTimeout(r,0));
  }
  out.push(0x3B);
  return new Blob([new Uint8Array(out)],{type:'image/gif'});
}

/* ================= QR 주소용 인코딩 ================= */
function b64uEncode(str){ const bytes=new TextEncoder().encode(str); let bin=''; bytes.forEach(b=>bin+=String.fromCharCode(b)); return btoa(bin).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); }
function b64uDecode(s){ s=s.replace(/-/g,'+').replace(/_/g,'/'); while(s.length%4) s+='='; const bin=atob(s); return new TextDecoder().decode(Uint8Array.from(bin,c=>c.charCodeAt(0))); }
const h2=n=>clamp(Math.round(n),0,255).toString(16).padStart(2,'0');
const wrapA=a=>{ a=((a+Math.PI)%TAU+TAU)%TAU-Math.PI; return a; };
function encode(st){
  let s='c'+st.seed.toString(16).padStart(4,'0')+st.q.map(h2).join('')+(st.theme==='shape'?'s':'m');
  s+=st.off.map(o=>h2(o[0]*200+128)+h2(o[1]*200+128)).join('');
  s+=h2(wrapA(st.yaw)/Math.PI*127+128)+h2(clamp(st.pitch,-1.3,1.3)/1.3*127+128);
  s+=Math.round(((st.t||0)%600)*100).toString(16).padStart(4,'0');
  const t=(st.text||'').trim(); if(t) s+='.'+b64uEncode(t);
  return s;
}
function decode(hash){
  const m=/^#?c([0-9a-f]{4})([0-9a-f]{10})([ms])([0-9a-f]{20})([0-9a-f]{4})([0-9a-f]{4})(?:\.([A-Za-z0-9_-]+))?$/.exec(hash||''); if(!m) return null;
  const hx=(str,i)=>parseInt(str.slice(i,i+2),16);
  const st=newState(parseInt(m[1],16));
  st.q=[0,2,4,6,8].map(i=>clamp(hx(m[2],i),0,100));
  st.theme=m[3]==='s'?'shape':'metaball';
  st.off=[0,1,2,3,4].map(k=>[(hx(m[4],k*4)-128)/200,(hx(m[4],k*4+2)-128)/200]);
  st.yaw=(hx(m[5],0)-128)/127*Math.PI; st.pitch=(hx(m[5],2)-128)/127*1.3;
  st.t=parseInt(m[6],16)/100;
  if(m[7]){ try{ st.text=b64uDecode(m[7]); }catch(e){} }
  return st;
}

G.EeroCard = { CARD, QS, BG, BG_CSS, clamp, newState, buildBase, homeOf, particles, ownOf, makeMetaGL, makeDropGL, drawMetaFallback, drawDropShadows, dropLocalHit, dropRadius, drawShapesFlat, paintBG, drawLabels, fontsReady, renderCard, makeCardGif, encode, decode, headlineOf, splitPhrase, drawLogo };
})(window);

;

(function () {
  'use strict';
  var VARS = [
    { name: '주도적인 시간', en: 'Autonomy', hex: '#D2F05E', g: ['#A5DA32', '#DDF56E', '#F8F53D'], desc: '시간의 시작과 끝 배치를 내가 조정할 수 있는지 여부를 나타내요.' },
    { name: '선택할 수 있는 시간', en: 'Possibility', hex: '#4FD0CC', g: ['#1FC8C9', '#A6E4DE', '#A9E9C6'], desc: '현재 시간 안에서 내가 원하는 행동을 얼마나 선택할 수 있는가를 나타내요.' },
    { name: '일에서 벗어난 시간', en: 'Detachment', hex: '#B98CFF', g: ['#A27BFF', '#D9A6FF', '#D3BCFF'], desc: '현재 하지 않는 일이나 미래 일정에서 마음을 떼어둘 수 있는가를 나타내요.' },
    { name: '부담 없는 시간', en: 'Permission', hex: '#5FBDFF', g: ['#8C9BFF', '#5FBDFF', '#C3E3FF'], desc: '이 시간을 생산적으로 보내지 않아도 괜찮다고 느낄 수 있는가를 나타내요.' },
    { name: '방해 없는 시간', en: 'Protection', hex: '#F39B4A', g: ['#F4504F', '#F39B4A', '#FCC75E'], desc: '외부 요청에 의해 방해받을 가능성을 신경 쓰지 않아도 되는가를 나타내요.' }
  ];
  var DAYS = ['월', '화', '수', '목', '금', '토', '일'], DOW = ['일', '월', '화', '수', '목', '금', '토'];
  var pills = [];
  var N = 5, MAXC = MODEL.MAXC, TAU = Math.PI * 2, NBMAX = 1024, MAXL = 112, GW = 2560, SHAPE0 = [0, 0, 0, 0, 0];
  var PATTERNS = {
    weekday: { shift: 0, spread: 1, gain: 1, base: 0.06 }, weekend: { shift: 2.2, spread: 1.25, gain: 0.9, base: 0.08 },
    quiet: { shift: 0, spread: 1, gain: 0.42, base: 0.04 }, surge: { shift: -0.8, spread: 1.35, gain: 1.45, base: 0.10 }
  };
  var UI = { lvl: [75, 75, 75, 75, 75], on: [true, true, true, true, true], merge: 14, soft: 55, size: 58, contrast: 70, speed: 35, flow: true, mode: 'line', seed: 0, seedPrev: 0 };
  var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function $(id) { return document.getElementById(id); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function mapMerge(v) { return 2.0 + 4.0 * v / 100; }
  function mapSize(v) { return 0.6 + 0.8 * v / 100; }
  function hexRGB(hex) { var n = parseInt(hex.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; }
  function hexToLab(hex) {
    var c = hexRGB(hex);
    function lin(x) { return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }
    var r = lin(c[0]), g = lin(c[1]), b = lin(c[2]);
    var l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
  }

  /* ---------- Springs ---------- */
  function sp(x, eps, k, z) { return { x: x, v: 0, t: x, eps: eps || 1e-4, k: k || 1, z: z || 0 }; }
  var P = { shift: sp(0), spread: sp(1), gain: sp(1), base: sp(0.06), lvl: UI.lvl.map(function (v) { return sp(v / 60); }),
            merge: sp(mapMerge(UI.merge), 1e-3), soft: sp(UI.soft / 100), size: sp(mapSize(UI.size)), contrast: sp(UI.contrast / 100),
            seedMix: sp(1, 1e-3, 0.8), tilt: sp(0.56, 1e-3, 0.7, 1) };
  var springs = [P.shift, P.spread, P.gain, P.base, P.merge, P.soft, P.size, P.contrast, P.seedMix, P.tilt].concat(P.lvl);
  function simulate(dt) {
    var w = 9 * (reduced ? 1.8 : 1), n = Math.max(1, Math.ceil(dt * 120)), h = dt / n, moving = false;
    for (var q = 0; q < springs.length; q++) {
      var s = springs[q];
      if (s.x === s.t && s.v === 0) continue;
      var wi = w * s.k, z = s.z || (reduced ? 1 : 0.74);
      for (var j = 0; j < n; j++) { var a = -wi * wi * (s.x - s.t) - 2 * z * wi * s.v; s.v += a * h; s.x += s.v * h; }
      if (Math.abs(s.x - s.t) < s.eps && Math.abs(s.v) < s.eps * 10) { s.x = s.t; s.v = 0; } else moving = true;
    }
    return moving;
  }

  /* ---------- Date ---------- */
  var D = new Date(); D.setHours(12, 0, 0, 0);
  /* dates are tied to the real clock: nothing after today */
  function todayNoon() { var t = new Date(); t.setHours(12, 0, 0, 0); return t; }
  function limitNav() {
    var T = todayNoon(), atMax = UI.mode === 'ring' ? weekStart(D) >= weekStart(T) : D >= T;
    $('pick').max = T.getFullYear() + '-' + pad2(T.getMonth() + 1) + '-' + pad2(T.getDate());
    $('next').disabled = atMax; $('next').classList.toggle('next-off', atMax);
  }
  function dayNum(d) { return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); }
  function weekStart(d) { var e = new Date(d); e.setDate(e.getDate() - ((e.getDay() + 6) % 7)); return e; }
  function refreshDate(anim) {
    var label;
    if (UI.mode === 'ring') {
      var a = weekStart(D), b = new Date(a); b.setDate(b.getDate() + 6);
      label = a.getFullYear() + '년 ' + (a.getMonth() + 1) + '월 ' + a.getDate() + '일 – ' + (a.getMonth() === b.getMonth() ? '' : (b.getMonth() + 1) + '월 ') + b.getDate() + '일';
    } else label = D.getFullYear() + '년 ' + (D.getMonth() + 1) + '월 ' + D.getDate() + '일 (' + DOW[D.getDay()] + ')';
    $('date').textContent = label; limitNav();
    $('pick').value = D.getFullYear() + '-' + pad2(D.getMonth() + 1) + '-' + pad2(D.getDate());
    var key = UI.mode === 'ring' ? Math.floor(dayNum(weekStart(D)) / 7) * 3 + 1 : dayNum(D);
    if (key !== UI.seed) { UI.seedPrev = UI.seed; UI.seed = key; if (anim) { P.seedMix.x = 0; P.seedMix.v = 0; P.seedMix.t = 1; } }
    dirty = true; sigR = '';
  }
  function stepDate(n) {
    if (typeof clearSel === 'function') clearSel(); var T = todayNoon(), nd = new Date(D); if (n > 0 && (UI.mode === 'ring' ? weekStart(D) >= weekStart(T) : D >= T)) return; nd.setDate(nd.getDate() + n * (UI.mode === 'ring' ? 7 : 1)); D = UI.mode === 'ring' ? (weekStart(nd) >= weekStart(T) ? T : nd) : (nd > T ? T : nd); refreshDate(true); }
  var dirty = true, sigR = '';
  $('prev').addEventListener('click', function () { stepDate(-1); });
  $('next').addEventListener('click', function () { stepDate(1); });
  $('pick').addEventListener('change', function () { var v = $('pick').value.split('-'); if (v.length === 3) { D = new Date(+v[0], +v[1] - 1, +v[2], 12); if (D > todayNoon()) D = todayNoon(); refreshDate(true); } });

  /* ---------- Controls ---------- */
  function fill(input) { input.style.setProperty('--pct', ((input.value - input.min) / (input.max - input.min) * 100) + '%'); }
  function slider(host, id, label, val, onChange, fmt, color, dot) {
    var d = document.createElement('div'); d.className = 'ctl'; if (color) d.style.setProperty('--c', color);
    d.innerHTML = '<div class="row"><label for="' + id + '">' + (dot ? '<i style="background:' + dot + '"></i>' : '') + label + '</label><output id="o' + id + '" for="' + id + '">' + val + '</output></div><input type="range" id="' + id + '" min="0" max="100" step="1" value="' + val + '">';
    $(host).appendChild(d);
    var inp = $(id), out = $('o' + id);
    function show() { out.textContent = fmt ? fmt(+inp.value) : inp.value; fill(inp); }
    inp.addEventListener('input', function () { onChange(+inp.value); show(); dirty = true; sigR = ''; });
    show();
  }
  var EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="rgba(32,36,62,.62)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  var EYEOFF = '<svg viewBox="0 0 24 24" fill="none" stroke="rgba(32,36,62,.62)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 4l16 16"/></svg>';
  VARS.forEach(function (v, k) {
    var b = document.createElement('button'); b.className = 'pill'; b.type = 'button'; b.setAttribute('aria-pressed', 'true');
    b.innerHTML = '<span class="dot" style="background:' + v.hex + '">' + EYE + '</span><span class="pt"><b>' + v.name + '</b><small>' + v.en + '</small></span>';
    b.addEventListener('click', function () { UI.on[k] = !UI.on[k]; b.classList.toggle('off', !UI.on[k]); b.setAttribute('aria-pressed', UI.on[k] ? 'true' : 'false'); b.firstChild.innerHTML = UI.on[k] ? EYE : EYEOFF; dirty = true; sigR = ''; });
    $('legend').appendChild(b); pills.push(b);
    slider('sl-lvl', 'v' + k, v.name, 75, function (x) { UI.lvl[k] = x; P.lvl[k].t = x / 60; }, null, v.hex === '#D2F05E' ? '#A5DA32' : v.hex, v.hex);
  });
  slider('sl-meta', 'merge', '병합 강도', UI.merge, function (x) { UI.merge = x; P.merge.t = mapMerge(x); });
  slider('sl-meta', 'soft', '가장자리 부드러움', UI.soft, function (x) { UI.soft = x; P.soft.t = x / 100; });
  slider('sl-meta', 'size', '블롭 크기', UI.size, function (x) { UI.size = x; P.size.t = mapSize(x); });
  slider('sl-meta', 'contrast', '크기 대비', UI.contrast, function (x) { UI.contrast = x; P.contrast.t = x / 100; });
  Array.prototype.forEach.call(document.querySelectorAll('[data-pattern]'), function (b, _, all) {
    b.addEventListener('click', function () {
      var p = PATTERNS[b.getAttribute('data-pattern')];
      P.shift.t = p.shift; P.spread.t = p.spread; P.gain.t = p.gain; P.base.t = p.base;
      Array.prototype.forEach.call(all, function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      dirty = true; sigR = '';
    });
  });
  function setFlow(v) { UI.flow = v; $('flowOn').setAttribute('aria-pressed', v ? 'true' : 'false'); $('flowOff').setAttribute('aria-pressed', v ? 'false' : 'true'); dirty = true; }
  $('flowOn').addEventListener('click', function () { setFlow(true); });
  $('flowOff').addEventListener('click', function () { setFlow(false); });
  $('shuffle').addEventListener('click', function () { UI.seedPrev = UI.seed; UI.seed += 1; P.seedMix.x = 0; P.seedMix.v = 0; P.seedMix.t = 1; dirty = true; sigR = ''; });
  $('gear').addEventListener('click', function () { openThemes(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { clearSel(); $('panel').hidden = true; $('gear').setAttribute('aria-expanded', 'false'); } });
  function setMode(m) {
    if (document.body.classList.contains('pulse')) { document.body.classList.remove('pulse'); pulseOn = false; clearInterval(pTick); cancelAnimationFrame(pRaf); }
    $('mPulse').setAttribute('aria-pressed', 'false');
    UI.mode = m; $('mLine').setAttribute('aria-pressed', m === 'line' ? 'true' : 'false'); $('mRing').setAttribute('aria-pressed', m === 'ring' ? 'true' : 'false');
    clearSel();
    $('panel').classList.toggle('ringfix', m === 'ring'); ZM.z = 1; ZM.ox = 0; ZM.oy = 0;
    $('legend').style.visibility = 'visible'; $('rail').style.visibility = m === 'line' ? 'visible' : 'hidden';
    refreshDate(false); dirty = true; if (typeof guideEnter === 'function') guideEnter(m);
  }
  /* ---------- Toast, Time Pulse placeholder, variable guide ---------- */
  var toastT = 0;
  function toast(msg) { var t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('show'); }, 2200); }
  var helpBtn = document.createElement('button'); helpBtn.className = 'help'; helpBtn.type = 'button'; helpBtn.id = 'help'; helpBtn.textContent = '?'; helpBtn.setAttribute('aria-label', '변수 설명 보기'); helpBtn.setAttribute('aria-haspopup', 'dialog');
  $('legend').appendChild(helpBtn);
  $('vmCards').innerHTML = VARS.map(function (v) {
    return '<article class="card"><b>' + v.name + '</b><small>' + v.en + '</small><div class="sphere" style="background:radial-gradient(46% 30% at 50% 15%,' + v.g[0] + ' 0%,' + v.g[0] + '99 40%,rgba(255,255,255,0) 100%),radial-gradient(75% 62% at 50% 38%,' + v.g[1] + ' 0%,' + v.g[1] + ' 45%,' + v.g[2] + 'AA 100%),linear-gradient(180deg,rgba(255,255,255,0) 55%,rgba(255,255,255,.55) 100%)"></div><p>' + v.desc + '</p></article>';
  }).join('');
  var vm = $('vmodal'), scrim = $('scrim'), lastFocus = null;
  var glyphImgs = null;
  function makeGlyphImgs() {
    if (glyphImgs) return glyphImgs; glyphImgs = [];
    try { VARS.forEach(function (v, k) { var c = document.createElement('canvas'); c.width = 360; c.height = 360; var r = PE.makeDropGL(c); if (!r) throw 0; r([{ k: k, x: 180, y: 180, r: 105, q: 0 }], 3.2, { rx: -0.1, ry: 0.25 }, null); glyphImgs.push(c.toDataURL('image/png')); }); } catch (_) { glyphImgs = []; }
    return glyphImgs;
  }
  function paintGuideSpheres() {
    var gi = theme === 'shape' ? makeGlyphImgs() : [];
    Array.prototype.forEach.call(document.querySelectorAll('#vmCards .sphere'), function (sp, k) {
      var on = !!gi[k]; sp.classList.toggle('gl', on); sp.innerHTML = on ? '<img alt="" src="' + gi[k] + '">' : '';
    });
  }
  function openGuide() { paintGuideSpheres(); lastFocus = document.activeElement; clearSel(); scrim.classList.add('show'); vm.classList.add('show'); vm.setAttribute('aria-hidden', 'false'); helpBtn.setAttribute('aria-expanded', 'true'); setTimeout(function () { $('vmClose').focus(); }, 30); }
  function closeGuide() { if (!vm.classList.contains('show')) return; scrim.classList.remove('show'); vm.classList.remove('show'); vm.setAttribute('aria-hidden', 'true'); helpBtn.setAttribute('aria-expanded', 'false'); if (lastFocus && lastFocus.focus) lastFocus.focus(); }
  helpBtn.addEventListener('click', openGuide); $('vmClose').addEventListener('click', closeGuide); scrim.addEventListener('click', closeGuide);
  document.addEventListener('keydown', function (e) {
    if (!vm.classList.contains('show')) return;
    if (e.key === 'Escape') { e.stopPropagation(); closeGuide(); }
    else if (e.key === 'Tab') { e.preventDefault(); $('vmClose').focus(); }
  }, true);
  window.__guide = function (o) { if (o) openGuide(); else closeGuide(); };
  $('mLine').addEventListener('click', function () { setMode('line'); });
  $('mRing').addEventListener('click', function () { setMode('ring'); });

  /* ---------- WebGL 2 ---------- */
  var cv = $('cv'), axisCv = $('axis'), actx = axisCv.getContext('2d');
  var VERT = '#version 300 es\nin vec2 aPos;\nvoid main() { gl_Position = vec4(aPos, 0.0, 1.0); }\n';
  var FRAG = [
    '#version 300 es', 'precision highp float;', 'precision highp int;', 'precision highp sampler2D;',
    'uniform sampler2D uB;', 'uniform sampler2D uL;', 'uniform vec2 uRes;', 'uniform float uDpr;', 'uniform float uCS;', 'uniform int uGX;', 'uniform int uGY;',
    'uniform float uK;', 'uniform float uAA;', 'uniform vec3 uLab[5];', 'uniform vec3 uGC[5];', 'uniform vec3 uGM[5];', 'uniform vec3 uGB[5];', 'uniform float uSoftG;',
    'const int MAXL = ' + MAXL + ';', 'out vec4 outColor;', 'const float EPS = 0.001;', 'const vec2 LIGHT = vec2(-0.5547, -0.8321);',
    'vec3 labToLinear(vec3 c) {',
    '  float l_ = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;', '  float m_ = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;', '  float s_ = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;',
    '  float l = l_ * l_ * l_; float m = m_ * m_ * m_; float s = s_ * s_ * s_;',
    '  return vec3(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s);',
    '}',
    'vec3 toSRGB(vec3 c) { c = clamp(c, 0.0, 1.0); vec3 lo = c * 12.92; vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055; return mix(hi, lo, step(c, vec3(0.0031308))); }',
    'void main() {',
    '  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr;',
    '  int cx = clamp(int(p.x / uCS), 0, uGX - 1);', '  int cy = clamp(int(p.y / uCS), 0, uGY - 1);', '  int cell = cy * uGX + cx;',
    '  float Wr = 1.0 - 1.0 / (uK * uK); Wr *= Wr;',
    '  float dimSum = 0.0;', '  float F = 0.0; vec2 G = vec2(0.0); vec3 labSum = vec3(0.0); float chromaSum = 0.0; float wSum = 0.0; float rSum = 0.0;',
    '  for (int l = 0; l < MAXL; l++) {',
    '    float fid = texelFetch(uL, ivec2(cell, l), 0).r;',
    '    if (fid < -0.5) break;',
    '    int id = int(fid + 0.5);',
    '    vec4 d = texelFetch(uB, ivec2(id, 0), 0);',
    '    float r = d.z; float dm = step(9.5, d.w); int k = int(d.w - 10.0 * dm + 0.5);',
    '    vec2 v = p - d.xy;',
    '    float d2 = dot(v, v) + EPS;',
    '    float Rc = r * uK;',
    '    float q = 1.0 - d2 / (Rc * Rc);',
    '    if (q <= 0.0) continue;',
    '    float f = (r * r / d2) * q * q / Wr;',
    '    F += f;',
    '    G -= ((r * r / Wr) * (2.0 * q * q / (d2 * d2) + 4.0 * q / (d2 * Rc * Rc))) * v;',
    '    float w = pow(f, 0.7);',
    '    vec2 u = v / r;',
    '    float yb = smoothstep(-0.1, 0.95, u.y);',
    '    vec3 g = mix(uGM[k], uGB[k], yb);',
    '    vec2 hq = (u - vec2(0.0, -0.5)) * vec2(0.78, 1.0);',
    '    float hs = 1.0 - smoothstep(0.0, 0.95, length(hq));',
    '    g = mix(g, uGC[k], hs * hs * (3.0 - 2.0 * hs));',
    '    labSum += w * g; chromaSum += w * length(g.yz); wSum += w; rSum += w * r; dimSum += w * dm;',
    '  }',
    '  if (wSum <= 0.0) { outColor = vec4(0.0); return; }',
    '  vec3 labOut = labSum / wSum;',
    '  float c0 = length(labOut.yz); float cT = chromaSum / wSum;',
    '  if (c0 > 0.0001) { labOut.yz *= mix(1.0, clamp(cT / c0, 1.0, 1.8), 0.7); }',
    '  vec3 rgb = toSRGB(labToLinear(labOut));',
    '  float Fs = max(F, 0.00000001); float h = inversesqrt(Fs);',
    '  float gh = 0.5 * length(G) / (Fs * sqrt(Fs));',
    '  float sdIn = (1.0 - h) / max(gh, 0.0001);',
    '  float sdOut = (F - 1.0) / max(length(G), 0.0001);',
    '  float sd = mix(sdOut, sdIn, step(1.0, F));',
    '  float aaE = max(uAA, uSoftG * rSum / wSum);',
    '  float a = smoothstep(-aaE, aaE, sd);',
    '  a = a * a * (3.0 - 2.0 * a);',
    '  a *= 1.0 - 0.72 * (dimSum / wSum);', '  outColor = vec4(rgb * a, a);',
    '}'
  ].join('\n');
  var gl = null, prog = null, loc = {}, texB, texL;
  var Tb = new Float32Array(NBMAX * 4), Tl = new Float32Array(GW * MAXL);
  var labBuf = new Float32Array(15), gcBuf = new Float32Array(15), gmBuf = new Float32Array(15), gbBuf = new Float32Array(15);
  VARS.forEach(function (v, q) { labBuf.set(hexToLab(v.hex), q * 3); gcBuf.set(hexToLab(v.g[0]), q * 3); gmBuf.set(hexToLab(v.g[1]), q * 3); gbBuf.set(hexToLab(v.g[2]), q * 3); });
  function compile(type, src) {
    var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); throw new Error('Shader compile failed'); }
    return s;
  }
  function mkTex(w, h, ifmt, fmt) {
    var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, gl.FLOAT, null);
    return t;
  }
  function initGL() {
    gl = cv.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) return false;
    try {
      prog = gl.createProgram();
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(prog)); return false; }
    } catch (e) { return false; }
    gl.useProgram(prog);
    var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var a = gl.getAttribLocation(prog, 'aPos'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    ['uB', 'uL', 'uRes', 'uDpr', 'uCS', 'uGX', 'uGY', 'uK', 'uAA', 'uLab', 'uGC', 'uGM', 'uGB', 'uSoftG'].forEach(function (n) { loc[n] = gl.getUniformLocation(prog, n); });
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.activeTexture(gl.TEXTURE0); texB = mkTex(NBMAX, 1, gl.RGBA32F, gl.RGBA);
    gl.activeTexture(gl.TEXTURE1); texL = mkTex(GW, MAXL, gl.R32F, gl.RED);
    gl.uniform1i(loc.uB, 0); gl.uniform1i(loc.uL, 1);
    gl.uniform3fv(loc.uLab, labBuf); gl.uniform3fv(loc.uGC, gcBuf); gl.uniform3fv(loc.uGM, gmBuf); gl.uniform3fv(loc.uGB, gbBuf);
    gl.clearColor(0, 0, 0, 0);
    return true;
  }
  var cw = 0, ch = 0, dpr = 1, orbs = [], cnt = null;
  function render(unitPx, mergeV, softV) {
    if (!gl || gl.isContextLost()) return;
    if (theme !== 'metaball') { gl.viewport(0, 0, cv.width, cv.height); gl.clear(gl.COLOR_BUFFER_BIT); return; }
    var K = Math.max(mergeV === undefined ? P.merge.x : mergeV, 1.6), cs = Math.max(24, Math.ceil(Math.sqrt(cw * ch / 1900))), GX = Math.ceil(cw / cs), GY = Math.ceil(ch / cs);
    if (!cnt || cnt.length < GX * GY) cnt = new Int32Array(GX * GY); else cnt.fill(0, 0, GX * GY);
    Tl.fill(-1);
    for (var i = 0; i < orbs.length; i++) {
      var o = orbs[i];
      Tb[i * 4] = o[0]; Tb[i * 4 + 1] = o[1]; Tb[i * 4 + 2] = o[2]; Tb[i * 4 + 3] = o[3] + (o[7] ? 10 : 0);
      var Rc = o[2] * K + 1;
      if (o[0] + Rc < 0 || o[0] - Rc > cw || o[1] + Rc < 0 || o[1] - Rc > ch) continue;
      var gx0 = clamp(Math.floor((o[0] - Rc) / cs), 0, GX - 1), gx1 = clamp(Math.floor((o[0] + Rc) / cs), 0, GX - 1);
      var gy0 = clamp(Math.floor((o[1] - Rc) / cs), 0, GY - 1), gy1 = clamp(Math.floor((o[1] + Rc) / cs), 0, GY - 1);
      for (var gy = gy0; gy <= gy1; gy++) for (var gx = gx0; gx <= gx1; gx++) {
        var cell = gy * GX + gx;
        if (cell < GW && cnt[cell] < MAXL) { Tl[cnt[cell] * GW + cell] = i; cnt[cell]++; }
      }
    }
    gl.viewport(0, 0, cv.width, cv.height); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texB); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NBMAX, 1, gl.RGBA, gl.FLOAT, Tb);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texL); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GW, MAXL, gl.RED, gl.FLOAT, Tl);
    gl.uniform2f(loc.uRes, cv.width, cv.height); gl.uniform1f(loc.uDpr, dpr);
    gl.uniform1f(loc.uCS, cs); gl.uniform1i(loc.uGX, GX); gl.uniform1i(loc.uGY, GY); gl.uniform1f(loc.uK, K);
    var soft = clamp(softV === undefined ? P.soft.x : softV, 0, 1);
    gl.uniform1f(loc.uSoftG, 0.9 * Math.pow(soft, 1.3));
    gl.uniform1f(loc.uAA, Math.max(0.8, unitPx * 0.28 * Math.pow(soft, 1.5)));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /* ---------- Model state ---------- */
  var data = new Float32Array(MAXC * 5 * 3);
  function fillS(S) {
    S.shift = P.shift.x; S.spread = P.spread.x; S.gain = P.gain.x; S.base = P.base.x;
    for (var k = 0; k < N; k++) S.lvl[k] = P.lvl[k].x * (UI.on[k] ? 1 : 0);
    S.size = P.size.x; S.contrast = clamp(P.contrast.x, 0, 1);
    S.seed = UI.seed; S.seedPrev = UI.seedPrev; S.seedMix = clamp(P.seedMix.x, 0, 1); S.nOff = (UI.seed % 211) * 2.93;
  }
  var HOURS = 4.2, T0 = (function () { var n = new Date(); return n.getHours() + n.getMinutes() / 60 - 4.2 * 0.62; })(), LL = { x0: 0, plotW: 1, u: 1, g: 1, yC: 0, axisTop: 0 };
  var S1 = { shift: 0, spread: 1, gain: 1, base: 0.06, lvl: [1, 1, 1, 1, 1], size: 1, dens: 111, drift: 0, t0: 0, scatter: 1, warp: 0, contrast: 0.7, seed: 0, seedPrev: 0, seedMix: 1, span: 24, ring: false, week: false, rows: 9, amp: 1, nOff: 0, pull: 0.004 };
  var UNIT = 10, DAYW = 18 * UNIT, WEEK = 7 * DAYW, LR = { x0: 0, plotW: WEEK, u: UNIT, g: 1, yC: 60, axisTop: 114 };
  var S2 = { shift: 0, spread: 1, gain: 1, base: 0.06, lvl: [1, 1, 1, 1, 1], size: 1, dens: 50, drift: 0, t0: 0, scatter: 1, warp: 0.6, contrast: 0.7, seed: 0, seedPrev: 0, seedMix: 1, span: 168, ring: true, week: true, nOff: 0 };
  var curR = null;
  /* Fixed values for Time Ring (demo prototype). Slider values use the same scale as the Lab. */
  var RF = { lvl: [66, 67, 82, 70, 76], shift: 0, spread: 1, gain: 0.42, base: 0.04, size: mapSize(100), contrast: 0.91, thick: 1.0, merge: mapMerge(10), soft: 0, dens: 12 * 7 + 1 };
  /* Fixed flow speed (hours per second on the line, radians per second on the ring), a notch slower than speed 0. */
  var FLOW_LINE = 0.02, FLOW_RING = 0.0105;


  /* ---------- Themes: Metaball (WebGL) / Shape / Flower (canvas 2D) ---------- */
  var theme = 'metaball';
  var TCOL = {
    shape: [
      { hex: '#D9F57A', g: ['#A5DA32', '#D9F57A', '#F8F53D'], sh: 0 },
      { hex: '#5FD6CF', g: ['#1FC8C9', '#5FD6CF', '#B2EBCB'], sh: 1 },
      { hex: '#B592FF', g: ['#9A7BFF', '#B592FF', '#F2B6FF'], sh: 2 },
      { hex: '#5FBDFF', g: ['#8F9CFF', '#5FBDFF', '#C4E3FF'], sh: 3 },
      { hex: '#F3A04B', g: ['#F4504F', '#F3A04B', '#FCC75E'], sh: 4 }
    ],
    flower: [
      { hex: '#E9F66F', g: ['#C7DC3A', '#E9F66F', '#F4FAB6'], fk: 'A' },
      { hex: '#8EE4E2', g: ['#5CCFCB', '#8EE4E2', '#C7F1F0'], fk: 'B' },
      { hex: '#D9B5FB', g: ['#BE92EE', '#D9B5FB', '#EBD9FC'], fk: 'D' },
      { hex: '#A9C9F5', g: ['#7FA9EC', '#A9C9F5', '#D2E2F9'], fk: 'E' },
      { hex: '#FEC6AC', g: ['#F79B76', '#FEC6AC', '#FEE0D2'], fk: 'C' }
    ]
  };
  function colorsOf(k) { return theme === 'metaball' ? VARS[k] : TCOL[theme][k]; }
  function applyThemeUI() {
    VARS.forEach(function (v, k) {
      var c = colorsOf(k);
      pills[k].firstChild.style.background = c.hex;
      var dotI = document.querySelector('#sl-lvl .ctl:nth-child(' + (k + 1) + ') label i');
      if (dotI) dotI.style.background = c.hex;
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-theme]'), function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-theme') === theme ? 'true' : 'false'); });
  }

  /* Default control values per theme (order: lime, teal, purple, blue, orange). */
  var PRESETS = {
    metaball: { lvl: [100, 100, 100, 100, 100], merge: 10, soft: 0, size: 86, contrast: 96, pattern: 'quiet' },
    shape:    { lvl: [60, 36, 42, 63, 72], size: 57, contrast: 100, pattern: 'weekday' },
    flower:   { lvl: [99, 100, 100, 100, 100], size: 76, contrast: 100, pattern: 'quiet' }
  };
  function setSlider(id, v) { var inp = $(id); if (!inp) return; inp.value = v; inp.dispatchEvent(new Event('input')); }
  function applyPreset(name, instant) {
    var p = PRESETS[name];
    p.lvl.forEach(function (v, k) { setSlider('v' + k, v); });
    setSlider('size', p.size); setSlider('contrast', p.contrast);
    if (p.merge !== undefined) { setSlider('merge', p.merge); setSlider('soft', p.soft); }
    var pb = document.querySelector('[data-pattern=' + p.pattern + ']'); if (pb) pb.click();
    if (instant) springs.forEach(function (q) { q.x = q.t; q.v = 0; });
  }

  function setTheme(t) {
    theme = t; applyPreset(t, false);
    applyThemeUI(); dirty = true; sigR = '';
  }
  Array.prototype.forEach.call(document.querySelectorAll('[data-theme]'), function (b) { b.addEventListener('click', function () { setTheme(b.getAttribute('data-theme')); }); });

  var BASES = {};
  function roundPoly(Pt, rad) {
    var out = [], n = Pt.length, i, t;
    for (i = 0; i < n; i++) {
      var p0 = Pt[(i + n - 1) % n], p1 = Pt[i], p2 = Pt[(i + 1) % n];
      var ax = p1[0] - p0[0], ay = p1[1] - p0[1], bx = p2[0] - p1[0], by = p2[1] - p1[1];
      var la = Math.sqrt(ax * ax + ay * ay), lb = Math.sqrt(bx * bx + by * by);
      var turn = Math.abs(Math.atan2((ax * by - ay * bx) / (la * lb), (ax * bx + ay * by) / (la * lb)));
      if (turn < 0.05) { out.push(p1); continue; }
      var c = Math.min(rad * Math.tan(turn / 2), la * 0.5, lb * 0.5);
      var s = [p1[0] - ax / la * c, p1[1] - ay / la * c], e = [p1[0] + bx / lb * c, p1[1] + by / lb * c];
      for (t = 0; t <= 6; t++) { var u = t / 6, w0 = (1 - u) * (1 - u), w1 = 2 * u * (1 - u), w2 = u * u; out.push([w0 * s[0] + w1 * p1[0] + w2 * e[0], w0 * s[1] + w1 * p1[1] + w2 * e[1]]); }
    }
    return out;
  }
  function baseShape(i) {
    if (BASES[i]) return BASES[i];
    var Pt = [], j, a;
    if (i === 0) Pt = roundPoly([[0, -1.1], [1.1, 0], [0, 1.1], [-1.1, 0]], 0.34);
    else if (i === 1) { for (j = 0; j < 96; j++) { a = j * Math.PI / 48; var rad = 0.82 + 0.18 * Math.cos(4 * a), b = a + Math.PI / 4; Pt.push([rad * Math.cos(b), rad * Math.sin(b)]); } }
    else if (i === 2) { var S0 = []; for (j = 0; j < 24; j++) { a = (-90 + j * 15) * Math.PI / 180; var q = j % 2 ? 0.8 : 1; S0.push([q * Math.cos(a), q * Math.sin(a)]); } Pt = roundPoly(S0, 0.05); }
    else if (i === 3) Pt = roundPoly([[-0.46, -1], [0.46, -1], [0.46, -0.46], [1, -0.46], [1, 0.46], [0.46, 0.46], [0.46, 1], [-0.46, 1], [-0.46, 0.46], [-1, 0.46], [-1, -0.46], [-0.46, -0.46]], 0.15);
    else { var H = []; for (j = 0; j < 6; j++) { a = (-90 + j * 60) * Math.PI / 180; H.push([Math.cos(a), Math.sin(a)]); } Pt = roundPoly(H, 0.16); }
    BASES[i] = Pt; return Pt;
  }
  function rgba(hex, a) { var n = parseInt(hex.slice(1), 16); return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; }
  function paintShape(pts, k) {
    var n = pts.length, minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, q;
    actx.beginPath();
    for (q = 0; q < n; q++) {
      var px = pts[q][0], py = pts[q][1];
      if (q) actx.lineTo(px, py); else actx.moveTo(px, py);
      if (px < minX) minX = px; if (px > maxX) maxX = px; if (py < minY) minY = py; if (py > maxY) maxY = py;
    }
    actx.closePath();
    var h = maxY - minY, w = maxX - minX, G = TCOL.shape[k].g;
    if (h < 3) { actx.fillStyle = G[1]; actx.fill(); return; }
    var cx = (minX + maxX) / 2, g1 = actx.createLinearGradient(cx, minY, cx, maxY);
    g1.addColorStop(0, G[1]); g1.addColorStop(1, G[2]); actx.fillStyle = g1; actx.fill();
    var hy = minY + 0.26 * h, hr = 0.3 * Math.max(w, h), g2 = actx.createRadialGradient(cx, hy, 0, cx, hy, hr);
    g2.addColorStop(0, rgba(G[0], 0.95)); g2.addColorStop(0.5, rgba(G[0], 0.38)); g2.addColorStop(1, rgba(G[0], 0));
    actx.fillStyle = g2; actx.fill();
  }
  var ocv = document.createElement('canvas'), octx = ocv.getContext('2d');
  function halo(its, unitPx) {
    if (!its.length) return;
    if (ocv.width !== axisCv.width || ocv.height !== axisCv.height) { ocv.width = axisCv.width; ocv.height = axisCv.height; }
    var paths = its.map(function (it) {
      var B = baseShape(TCOL.shape[it.k].sh), pp = new Path2D();
      for (var q = 0; q < B.length; q++) { var X = it.x + B[q][0] * it.r, Y = it.y + B[q][1] * it.r; if (q) pp.lineTo(X, Y); else pp.moveTo(X, Y); }
      pp.closePath(); return pp;
    });
    var bands = [[0.62 * unitPx, 0.05], [0.31 * unitPx, 0.07]];
    for (var bi = 0; bi < bands.length; bi++) {
      octx.setTransform(dpr, 0, 0, dpr, 0, 0); octx.clearRect(0, 0, cw, ch);
      octx.fillStyle = octx.strokeStyle = '#16161D'; octx.lineJoin = 'round'; octx.lineWidth = 2 * bands[bi][0];
      for (var pi = 0; pi < paths.length; pi++) { octx.stroke(paths[pi]); octx.fill(paths[pi]); }
      actx.save(); actx.setTransform(1, 0, 0, 1, 0, 0); actx.globalAlpha = bands[bi][1]; actx.drawImage(ocv, 0, 0); actx.restore();
    }
  }
  /* flower sprites, loaded the first time the theme is chosen */
  var FL = [], SP = [], flLoaded = 0, flStarted = false, NF = 0, FSTEM = 40, FBLOOM = 50, FFADE = 46;
  function bakeSprites() {
    if (flLoaded < N * NF) return;
    var frac = 0.08 + 0.92 * FSTEM / 100;
    for (var k = 0; k < N; k++) {
      SP[k] = [];
      for (var i = 0; i < NF; i++) {
        var m = FL[k][i].m, keep = Math.max(4, Math.round(m.hb + (m.h - m.hb) * frac));
        var c = document.createElement('canvas'); c.width = m.w; c.height = keep;
        var g = c.getContext('2d');
        g.drawImage(FL[k][i].img, 0, 0, m.w, keep, 0, 0, m.w, keep);
        var y0 = m.hb + 0.3 * (keep - m.hb);
        if (keep - y0 > 2) {
          var gr = g.createLinearGradient(0, y0, 0, keep);
          gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
          g.globalCompositeOperation = 'destination-in'; g.fillStyle = gr; g.fillRect(0, 0, m.w, keep);
        }
        SP[k][i] = { c: c, w: m.w, h: keep, cx: m.cx, cy: m.cy, hw: m.hw };
      }
    }
    dirty = true;
  }
  function loadFlowers() {
    if (flStarted || typeof FLOWERS === 'undefined') return;
    flStarted = true; NF = FLOWERS.data.A.length;
    for (var fk = 0; fk < N; fk++) {
      FL[fk] = [];
      for (var fi = 0; fi < NF; fi++) {
        var fim = new Image();
        fim.onload = function () { flLoaded++; if (flLoaded === N * NF) bakeSprites(); };
        fim.src = FLOWERS.data[TCOL.flower[fk].fk][fi];
        FL[fk][fi] = { img: fim, m: FLOWERS.man[TCOL.flower[fk].fk][fi] };
      }
    }
  }
  function stageOf(v) { var t = clamp((v / 100 - 0.03) / 0.9, 0, 1), g = Math.pow(2, (50 - FBLOOM) / 50 * 1.3); return (NF - 1) * Math.pow(t, g); }
  function opacityOf(v) { var t = clamp(v / 60, 0, 1), minOp = 1 - 0.95 * FFADE / 100; t = t * t * (3 - 2 * t); return minOp + (1 - minOp) * t; }
  function putSprite(s, x, y, wd, alpha) { var sc = wd / s.hw; actx.globalAlpha = alpha; actx.drawImage(s.c, x - s.cx * sc, y - s.cy * sc, s.w * sc, s.h * sc); }
  function drawFlower(it) {
    if (!SP[it.k]) return;
    var k = it.k, op = opacityOf(it.v) * (it.d ? 0.28 : 1), s = stageOf(it.v), i0 = Math.min(NF - 2, Math.floor(s)), f = s - i0;
    var a = SP[k][i0], b = SP[k][i0 + 1], hwI = a.hw + (b.hw - a.hw) * f;
    var wd = 2 * it.r * 1.1 * Math.sqrt(hwI / SP[k][NF - 1].hw);
    if (wd < 2.4) { actx.globalAlpha = op; actx.fillStyle = TCOL.flower[k].hex; actx.beginPath(); actx.arc(it.x, it.y, Math.max(0.8, wd / 2), 0, 6.2832); actx.fill(); actx.globalAlpha = 1; return; }
    if (f < 0.999) putSprite(a, it.x, it.y, wd, (1 - f) * op);
    if (f > 0.001) putSprite(b, it.x, it.y, wd, f * op);
    actx.globalAlpha = 1;
  }
  /* orbs are [x, y, r, k, depth, value]; the axis canvas is already cleared and scaled */
  var GLYPH_SQUASH = 0.58, dropGL = null, SH3VIEW = { rx: -0.1, ry: 0.25 }, DR = null, shFX = {}, lastParts3 = [], SH3T = 2.2, seenK = {}, seenOK = false, snapBusy = false, lastShDraw = 0;
  /* Glyph: tap a 3D shape on the timeline / ring and it squishes */
  function tryPoke(e) {
    if (theme !== 'shape' || !lastParts3.length || !window.EeroCard) return;
    var x = e.clientX * dpr, y = e.clientY * dpr, hit = null, best = 1e9;
    lastParts3.forEach(function (q) { var d = Math.hypot(x - q.x, y - q.y) / (q.r * DR[q.k]); if (d < 1.1 && d < best) { best = d; hit = q; } });
    if (!hit) return;
    shFX[hit.key] = { hit: window.EeroCard.dropLocalHit(hit, x, y, SH3T, SH3VIEW, null), hitT: 0, amp: 1, sq: 1, sqT: 0 }; dirty = true;
  }
  function stepFX(dt) {
    var any = false; for (var key in shFX) { var f = shFX[key]; f.hitT += dt; f.sqT += dt; if (f.sqT > 3) delete shFX[key]; else any = true; }
    return any;
  }
  function drawThemed(unitPx) {
    if (!DR && window.EeroCard) DR = [0, 1, 2, 3, 4].map(function (k) { return window.EeroCard.dropRadius(k) || 1; });
    var yK = UI.mode === 'line' ? GLYPH_SQUASH : 1;
    /* Timeline shapes: widen the size range - the biggest stay big, mid sizes shrink, small ones become specks */
    var RM = window.__RMAX || 0, SPREAD = (theme === 'shape' && UI.mode === 'line' && RM > 0);
    function spread(r, k, j) { if (!SPREAD) return r; var h = rnd(k * 131 + (j || 0) * 0.731, 7); var s = 0.2 + 1.3 * Math.pow(h, 1.7); if (h > 0.93) s *= 1.45; return Math.min(r * s, RM * 2.1); }
    var its = orbs.map(function (o) { return { x: o[0], y: yK === 1 ? o[1] : LL.yC + (o[1] - LL.yC) * yK, r: spread(o[2] * (yK === 1 ? 1 : 1.12), o[3], o[6]), k: o[3], v: o[5], j: o[6], d: o[7] }; });
    if (theme === 'flower') {
      actx.globalCompositeOperation = 'multiply';
      for (var m = 0; m < its.length; m++) drawFlower(its[m]);
      actx.globalCompositeOperation = 'source-over';
    } else {
      var dc = $('cvDrop'), PE3 = window.EeroCard;
      if (dropGL === null) dropGL = (PE3 && PE3.makeDropGL(dc)) || false;
      var parts3 = [];
      for (var m2 = 0; m2 < its.length; m2++) {
        var it = its[m2];
        if (dropGL && it.r >= 3.5) { var key3 = it.k * 100000 + (it.j || 0);
          parts3.push({ k: it.k, x: it.x * dpr, y: it.y * dpr, r: it.r * dpr / DR[it.k], q: 0, lod: it.r * dpr < 36 ? 1 : (it.r * dpr < 140 ? 2 : 0), fx: shFX[key3] || null, key: key3, ph: (key3 * 0.37) % 6.283, dim: it.d }); continue; }
        var B2 = baseShape(TCOL.shape[it.k].sh), pts = new Array(B2.length);
        for (var q = 0; q < B2.length; q++) pts[q] = [it.x + B2[q][0] * it.r, it.y + B2[q][1] * it.r];
        actx.globalAlpha = it.d ? 0.28 : 1; paintShape(pts, it.k); actx.globalAlpha = 1;
      }
      lastParts3 = parts3;
      SH3T = (reduced || snapBusy) ? 2.2 : (performance.now() / 1000) % 600;
      /* newly arriving shapes (time flows in from the right) wobble as they appear */
      if (UI.mode === 'line' && !snapBusy) {
        var curK = {}, fresh = [];
        parts3.forEach(function (q) { curK[q.key] = 1; if (!seenK[q.key]) fresh.push(q); });
        if (seenOK && fresh.length <= 6) fresh.forEach(function (q) {
          if (q.x / dpr > cw * 0.55 && q.r * DR[q.k] >= 4 * dpr) { var f0 = { hit: [(Math.random() - 0.5) * 0.9, 0.2 + Math.random() * 0.5, 0.5], hitT: 0, amp: 0.95, sq: 0.95, sqT: 0 }; shFX[q.key] = f0; q.fx = f0; }
        });
        seenK = curK; seenOK = true;
      } else { seenOK = false; seenK = {}; }
      if (dropGL) {
        var shc = $('cvSh'), sx = shc.getContext('2d'); shc.style.display = 'block'; sx.clearRect(0, 0, shc.width, shc.height);
        window.EeroCard.drawDropShadows(sx, parts3.filter(function (q) { return q.r * DR[q.k] >= 6 * dpr; }), SH3T, SH3VIEW, null);
        dc.style.display = 'block'; dropGL(parts3, SH3T, SH3VIEW, null);
      }
    }
    actx.globalAlpha = 1;
  }

  function drawLine() {
    var sS = Math.min(cw / 936, ch / 526), hourPx = cw / HOURS;
    LL.u = 11 * sS; LL.plotW = 24 * hourPx; LL.x0 = 0; LL.yC = ch * 0.452; LL.axisTop = ch;
    fillS(S1); S1.amp = 8 * LL.u; S1.t0 = T0 - 1.6;
    var EDGE = cw * 0.17;
    var b = MODEL.build(S1, LL, SHAPE0, data), off = b.xAt(T0);
    orbs.length = 0;
    for (var k = 0; k < N; k++) {
      if (!UI.on[k]) continue;
      for (var j = 0; j < b.nc; j++) {
        var idx = (k * MAXC + j) * 3, r = data[idx + 1];
        if (r < 0.3) continue;
        var x = b.px[k * MAXC + j] - off;
        if (x < -90 || x > cw + 90 || orbs.length >= NBMAX) continue;
        var eg = clamp(Math.min(x, cw - x) / EDGE, 0, 1);
        r *= eg * eg * (3 - 2 * eg);
        if (r < 0.3) continue;
        orbs.push([x, data[idx], r, k, 0, data[idx + 2], (b.s0 || 0) + j]);
      }
    }
    var ds = snapBusy ? snapDim : sel;
    if (ds && UI.mode === 'line') {
      var sx0 = b.xAt(Math.min(ds.a, ds.b)) - off, sx1 = b.xAt(Math.max(ds.a, ds.b)) - off;
      if (sx1 - sx0 > 4) for (var oi = 0; oi < orbs.length; oi++) { var oo = orbs[oi]; oo[7] = (oo[0] + oo[2] < sx0 || oo[0] - oo[2] > sx1) ? 1 : 0; }
    }
    render(LL.u);
    actx.setTransform(dpr, 0, 0, dpr, 0, 0); actx.clearRect(0, 0, cw, ch);
    if (theme !== 'metaball') drawThemed(LL.u * 0.4);
    actx.font = '400 ' + (8.7 * sS).toFixed(1) + 'px "articulat-cf","Asta Sans",system-ui,sans-serif'; actx.textAlign = 'center'; actx.textBaseline = 'middle'; actx.fillStyle = '#70757E';
    for (var h = snapBusy ? 1e9 : Math.ceil(T0 - 0.6); h <= T0 + HOURS + 0.6; h++) {
      var xx = b.xAt(h) - off, hh = ((h % 24) + 24) % 24;
      if (xx < 20 || xx > cw - 20) continue;
      actx.fillText(pad2(hh) + ':00', xx, ch * 0.74);
    }
    // scroll thumb
    updateSel(b, off);
    var w = HOURS / 24, f = (((T0 % 24) + 24) % 24) / 24;
    $('thumb').style.width = (w * 100) + '%'; $('thumb').style.left = (f * (1 - w) * 100) + '%';
  }

  var VIEW = { spin: -1.1, vel: 0, roll: -0.22 };
  /* 1 = this blob lies fully outside the dragged Time Ring span (gets dimmed) */
  var snapDim = null;
  function ringOut(th, dr) {
    if (!rsel) return 0;
    var q0 = Math.min(rsel.a, rsel.b), q1 = Math.max(rsel.a, rsel.b), sp = q1 - q0;
    if (sp < 0.02) return 0;
    var d = (((th - q0) % TAU) + TAU) % TAU;
    return (d <= sp + dr || d >= TAU - dr) ? 0 : 1;
  }
  var ZM = { z: 1, ox: 0, oy: 0 };  /* Time Ring zoom (pinch) */
  function drawRing() {
    var thick = RF.thick, R0 = WEEK / TAU, PERSP = 0.30 / R0, elev = clamp(P.tilt.x, 0.15, 1.4), sinE = Math.sin(elev), cosE = Math.cos(elev), sinR = Math.sin(VIEW.roll), cosR = Math.cos(VIEW.roll);
    var key = [P.seedMix.x, UI.seed, UI.seedPrev, UI.on.join()].join(',');
    if (key !== sigR || !curR) {
      sigR = key;
      S2.shift = RF.shift; S2.spread = RF.spread; S2.gain = RF.gain; S2.base = RF.base;
      for (var kk = 0; kk < N; kk++) S2.lvl[kk] = RF.lvl[kk] / 60 * (UI.on[kk] ? 1 : 0);
      S2.size = RF.size; S2.contrast = RF.contrast; S2.dens = RF.dens; S2.warp = 0.6;
      S2.seed = UI.seed; S2.seedPrev = UI.seedPrev; S2.seedMix = clamp(P.seedMix.x, 0, 1); S2.nOff = (UI.seed % 211) * 2.93;
      curR = MODEL.build(S2, LR, SHAPE0, data);
    }
    var b = curR, extent = R0 + 46 * thick + 24;
    var sc = Math.min(cw * 0.40 / (extent * 1.1), ch * 0.255 / (extent * sinE * 1.12 + 26)) * ZM.z, cx = cw / 2 + ZM.ox, cy = ch * 0.43 + ZM.oy;
    function proj(theta, rho) {
      var X = rho * Math.cos(theta), Z = rho * Math.sin(theta), sy = Z * sinE, dep = Z * cosE;
      var xr = X * cosR - sy * sinR, yr = X * sinR + sy * cosR, pf = 1 / (1 - dep * PERSP);
      return [cx + xr * pf * sc, cy + yr * pf * sc, pf, dep];
    }
    RING.proj = proj; RING.R0 = R0; RING.thick = thick;
    orbs.length = 0;
    for (var k = 0; k < N; k++) {
      if (!UI.on[k]) continue;
      for (var j = 0; j < b.nc; j++) {
        var ts = (b.s0 + j) * b.step;
        if (ts < -1e-6 || ts >= S2.span - 1e-6) continue;
        var idx = (k * MAXC + j) * 3, r = data[idx + 1];
        if (r < 0.4 || orbs.length >= NBMAX) continue;
        var p = proj(TAU * b.px[k * MAXC + j] / WEEK + VIEW.spin, R0 + (data[idx] - LR.yC) * thick);
        orbs.push([p[0], p[1], r * sc * p[2], k, p[3], data[idx + 2], (b.s0 || 0) + j, ringOut(TAU * b.px[k * MAXC + j] / WEEK, r / R0)]);
      }
    }
    /* tiny particles that sit inside / right next to a much bigger one are hidden behind it (no stray dots on the big shapes) */
    if (theme === 'metaball') {
      var keepO = [], nO = orbs.length, ia2, ib2;
      for (ia2 = 0; ia2 < nO; ia2++) {
        var oa2 = orbs[ia2], hid = false;
        for (ib2 = 0; ib2 < nO && !hid; ib2++) {
          var ob2 = orbs[ib2];
          if (ib2 === ia2 || ob2[2] < 2.6 * oa2[2]) continue;
          var ex2 = ob2[0] - oa2[0], ey2 = ob2[1] - oa2[1], rr2 = 1.7 * ob2[2];
          if (ex2 * ex2 + ey2 * ey2 < rr2 * rr2) hid = true;
        }
        if (!hid) keepO.push(oa2);
      }
      orbs.length = 0; for (ia2 = 0; ia2 < keepO.length; ia2++) orbs.push(keepO[ia2]);
    }
    render(UNIT * sc, RF.merge, RF.soft);
    actx.setTransform(dpr, 0, 0, dpr, 0, 0); actx.clearRect(0, 0, cw, ch);
    if (theme !== 'metaball') { orbs.sort(function (a, c2) { return a[4] - c2[4]; }); drawThemed(UNIT * sc); }
    var fs = 8.7 * Math.min(cw / 936, ch / 526);
    actx.font = '400 ' + fs.toFixed(1) + 'px "articulat-cf","Asta Sans",system-ui,sans-serif'; actx.textAlign = 'center'; actx.textBaseline = 'middle';
    var depthMax = R0 * cosE || 1, ws = weekStart(D);
    function dateOf(i) { var e = new Date(ws); e.setDate(e.getDate() + i); return e.getDate(); }
    for (var d = 0; d < 7; d++) {
      var t0 = TAU * d / 7 + VIEW.spin, a0 = proj(t0, R0 - 46 * thick - 8), a1 = proj(t0, R0 + 46 * thick + 8);
      actx.strokeStyle = 'rgba(60,70,90,0.13)'; actx.lineWidth = 1; actx.beginPath(); actx.moveTo(a0[0], a0[1]); actx.lineTo(a1[0], a1[1]); actx.stroke();
      var pl = proj(TAU * (d + 0.5) / 7 + VIEW.spin, R0 + 62 * thick + 12);
      actx.globalAlpha = clamp(0.45 + 0.55 * (pl[3] / depthMax * 0.5 + 0.5), 0.35, 1); actx.fillStyle = '#70757E'; actx.fillText(dateOf(d) + '일 ' + DAYS[d] + '요일', pl[0], pl[1]);
    }
    actx.globalAlpha = 0.9; actx.font = '500 ' + (fs * 1.5).toFixed(1) + 'px "articulat-cf","Asta Sans",system-ui,sans-serif'; actx.fillStyle = '#4A4E57';
    var front = ((Math.PI / 2 - VIEW.spin) / TAU % 1 + 1) % 1, di = Math.floor(front * 7) % 7, cc = proj(0, 0);
    actx.fillText(dateOf(di) + '일 ' + DAYS[di] + '요일', cc[0], cc[1]); actx.globalAlpha = 1;
    if (rsel) {
      var q0 = Math.min(rsel.a, rsel.b), q1 = Math.max(rsel.a, rsel.b), nn = Math.max(2, Math.ceil((q1 - q0) / 0.04)), inn = [], out = [], ii, ph;
      for (ii = 0; ii <= nn; ii++) { ph = q0 + (q1 - q0) * ii / nn + VIEW.spin; inn.push(proj(ph, R0 - 46 * thick - 8)); out.push(proj(ph, R0 + 46 * thick + 8)); }
      actx.beginPath(); actx.rect(0, 0, cw, ch); actx.moveTo(inn[0][0], inn[0][1]);
      for (ii = 1; ii <= nn; ii++) actx.lineTo(inn[ii][0], inn[ii][1]);
      for (ii = nn; ii >= 0; ii--) actx.lineTo(out[ii][0], out[ii][1]);
      actx.closePath(); 
      var mp = proj((q0 + q1) / 2 + VIEW.spin, R0); rsel.mx = mp[0]; rsel.my = mp[1];
      if (rsel.done) placeRingPop();
    }
  }
  function draw() { if (!cw) return; if (theme === 'metaball') { $('cvDrop').style.display = 'none'; $('cvSh').style.display = 'none'; } if (UI.mode === 'ring') drawRing(); else drawLine(); }


  /* ---------- Range selection (Time Line): drag over a span to get a summary popup ---------- */
  var sel = null, sdrag = null, selEl = $('sel'), popEl = $('pop');
  var RING = { proj: null, R0: 1, thick: 1 }, rsel = null, rhold = 0;
  var HINT_KEY = 'eeroRingHint';
  /* local ring angle (spin removed) closest to a screen point, measured on the ring's centre line */
  function ringAngleAt(x, y) {
    if (!RING.proj) return 0;
    var best = 0, bd = 1e18;
    for (var i = 0; i < 720; i++) { var th = TAU * i / 720, p = RING.proj(th + VIEW.spin, RING.R0), dx = p[0] - x, dy = p[1] - y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = th; } }
    return best;
  }
  function placeRingPop() {
    var pw = popEl.offsetWidth || 300, ph = popEl.offsetHeight || 260;
    var left = clamp(rsel.mx - pw / 2, 12, cw - pw - 12), top = (rsel.my > ch * 0.42 || rsel.my + 40 + ph > ch - 12) ? rsel.my - ph - 40 : rsel.my + 40;   // selecting low on the ring: open the popup above
    popEl.style.left = left + 'px'; popEl.style.top = clamp(top, 12, ch - ph - 12) + 'px'; popEl.classList.add('show');
  }
  function ringRange(q0, q1) { var h0 = (((q0 / TAU) % 1) + 1) % 1 * 168, h1 = h0 + (q1 - q0) / TAU * 168; return [h0 % 24, h0 % 24 + Math.min(h1 - h0, 24)]; }
  function beginRingSel(e) {
    drag = null; VIEW.vel = 0; rsel = { id: e.pointerId, a: ringAngleAt(e.clientX, e.clientY), b: 0, done: false, last: 0 };
    rsel.b = rsel.a; rsel.last = rsel.a; popEl.classList.remove('show'); cv.classList.add('drag'); dirty = true;
  }
  var LOGO = {"gm": "data:image/webp;base64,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", "cal": "data:image/webp;base64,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", "st": "data:image/webp;base64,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", "sl": "data:image/webp;base64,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", "ig": "data:image/webp;base64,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", "km": "data:image/webp;base64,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", "no": "data:image/webp;base64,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", "sh": "data:image/webp;base64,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", "kt": "data:image/webp;base64,UklGRrYRAABXRUJQVlA4TKkRAAAvX8AXEGpg2LZtGPH/s9stGfZAREyA3aqjofFTEZ0aujdHy7DUT639V5b64JcOGJ005Ol88witHsqIgoZ2c7di/59qW04zMzMzMzMzMzMzMzMzMzMzMzMzPebXzHjO2XvfezKAyHhmlplILOoS11wV1lkVlFnNfGx0VNuopyKjcAB7Es/3+gV1HG4VzjHN3ZMIarx2h9EyczKKJ4NnAO0iGd4AEhe1Q+6shmOCLjpjoBNOo3tTCQ5gB+yNzBywyfUInuoBVOgE5tETCG33VvseRsi1jroyUDoyCpthAGG8KrFNx2ccPYDnqlWWBEiSTNuybZvftm3btm3bxrNt27Zt2zrYnVEYSUobVjBgIjz2fwLo1P/nSHLEUk+ZpaG3fC5VrHe5vPdeM/2vajPn5aXz3T2zA+CXNLQlIAQVDKEznV6s1A0EWQyHYBnIINCzxeJSeXM2FBAvTSrLZjDIsLjIxbLhYhgEMv0E6AwAIVoCA6Zi8emoKBSUpqBcICYTB+9gnDcUREHZvtebNA+h8C5jE9m2E6E/lAQlDKIoEZErbFzWbRtJjhwe7/XvNvu1/ZBtazverNS2O7Jta2TbY9tu76Ar46YXYNu2bRuzFP+X95kABJ5qeFONuATgom9JiCdlTNpIJpis1fD9TAS2FHMJ4p46AKSRqPIehmcAcNuOUcOYIb5cMFkxSTFRMV5Rw4sTPcr4YDLJpdwTKwCmOlONGDDVSDia5jLNoQsUepQggjEYIarpTSoe1ecrOMxjwpaEQ40kEIXXM+gzYo6mu2xPUSQMENymWPTDWOUcaO2yxTQVGGsklGpKMNzHMX+uYoJCKQYRpyVIqUZRYcpSZ0gZyhgjjiaXZg8uUW3Rz9tKV/hj1AEjIRic6aHr6VjWUqIOqgczl/6yrwZMIIOzxMrl8jwF8R+Luhhf0/Lk6AwsYAIYnONp5/Gy2IITdTPVFblfiBFfESwsPJ4bFkzU0XzxupKHKSIfzR55azlcLV4r6mqubTkaZ6nIpgNpDGPyXEUqqk4/UMAKxCKIxSMmD9M0owx9OzXERLqRMSDNj+0ZlKX5QkVOQlQ1TCM2IAEiMSIsEOG3LH9EIOz28REnNkxDDRHC+P+NpBxmFgaOuniIbBhBysUF6KZ+ZMDyh80ziGnrY9xCGypK+3Z/Pdne7q3uI3q2vW8eOlrHK7JpG2KeIYT5Ld+RuqmHQOzAKvySWMMAkNGAJSuJEko/342D2GBx/L5Z22O4WG3v467pwCxxXstNmzIUqekIFIkZidbcdejXNR+aHXzaw8frbB3hs8L2N3WlxFpdZhZRDzDgZJ6rWCtC7pQD4xRZQsixsq3N17usFT1bxQr76QmV9IVL+iIlA5HCvDxdwQL72SlTOat6O+/2OHmWCNO6vctQSKiCJAEGUpZ95UguxkPtcIwTB1adotLbeLWLmt4AgDLO0xUqFBJpGs4ZBYBiZrZ23u6pazzCd2JDGQaboERyeLK/tJRDIEmKlQhTdwXDho3QqraPTCQqAMYpFKacAchMslazc4wQrb6AS1dCWIg00wgMRCDmJiuFocYkCAsMFaJlLusAvAIhLLwAyl3Vh4vU4MGaqoD6i2QMEf534RjUCuZyL4F//FyvZNMAKKcIhZRToMptY+JCP4K45BH0oM2f7WYCEFW/5US2uUH8UbRwb2coWiA4Qi0XuElrT3dCJsM0WSTPGEWAxZTeJEc1jhgvy4ue3gCOUM2BEub2iQt8MfyaLFUQg7A9dInvUYJkqHEo9uje8t4EjCKUU4bMpWuv9i88NoEqI/aAJa9nu6tZEjInFtL1eICF8Dd6ZQEcTsiBZu/sQFyKE0sTgkNk+Q8nyt+J41EsQLLGAxOMwikpR21HxbfPiaWphNs5TATJJl/q8QvQrGbXQCo4bSrUcGAG9lElbUqY8l9a7EuNzSNY48GJDEQLnDgVaj8uC+OPzcMjjdH/5e62H3MJzKZuL9wfTn1/tPpsL4lpSmk3GLPStMUw+3R7YHByhgH9dVFMTTE9MeCyWctXIZxN0BxUaJaWSATYTqm9FoIsb90Ah9N7UcX2sQh+QyEtok/3By9OAHIMFPgWwdQUUY+PM4r8jJkKO1S6PSopHcEijcoTtNCJnJBLj0cJ09+15QWHLYd0DoByUO6IgwpHgoLbo4xRO+Do1eX6o5RQE/FZ2CSmwg5oxuIlVUZixX6qLSgACgiA2otGugIFoA4ACrsCEjktbnZLSnI7BYzA0DEKAQAUTd5ekxX55BUudfIib/rOgkA2CrXz73eiohgt0SrfNkBtBBq6LJMW+tgpVuqiDmEjUOysNnqCnbvBiwIBcOSsSR18OK0+3lnKVlAbpMEoaerbS565OGbdpyWaAeAob81YEv/Bu0heCn+F6wYyEqvDxOiy+BNj+hbHX8XWAQ5wlL2iL4G5izVLe1yFUoDSe09dE8l2CS91UUN6QoUjD12astxfs9bgYcqEHYbGrklaU5bHHXsceRsQBACGRq+upTDnGI35WPzhDx0r8Pzzxh/+8Ie/PPkB0VVuH+F/0P+wwXgFlr5QSQMwNH1PFoOcj4GREFDEVIYABPLW56fEIUj+twYuCLZAHno0VUX45mURg4td8jZgCBuBgiw4Pg+PR46+wS8FBQBBU8zWFmuFh28yZ7vYfuQm4eHL4J+jHZ9B/75vEZpRKnElhSxxXgMHQ+O3xDJJfILCp7C9vPQ5xgi2Mq16zgjFyY/zmWbEWJl2ExptA7CJSuxgXY7p79b6wmsDirwNqZmbq7m7q/l7q+mb6+Br483Om5NX+3Ue96aX5WvMeNVPtlLdxLS6+H3gBUMTt8UySQIKRzFHsZVp7Ye8DHiqcvdpWuC4vPQJaWCXo3fXGxElK7zBCwJmBxS2g0doMAaL4JBRClu6TlrTHWMce6lHztQeWcpVUCU2+d++01WFT9N8x+WpzxCwz9D07RVuyjFWrWLHALcHwdiWbJg4DVwoMFyCsi0Z42KsHNsgBoeItt7s8Ys8LAYPfw37ZzRTwAi0+nSPkWmL4te0wOXy1CdwSDiRP0rO/ruUtKAhPeHiAIDA0LEauFBg2HiFQCRKmNsO1klikjmrU8ffT7J5mQgOHq4QCqj7xyVIgogFOHFw6orIU5/A4Zij3LV9A11GXABJSLPQCQ1CGS86/3Ws5IGRUw33C7g8ccfxGWQoVhQgRN8uCWDCPM9dh8EhUaCEOW2X/WUlIFmwOStEce0Z22LFb6Vt+IqIzKTqFLX+lj9YLT5auIkScQFEP3jsbMtUsnIqrdiZ7fn7e2Tsv35R05pCDNXvnX7TnTpXLQLaeb/T/uHgiUo9A+HClTixTrTX9O35wKRwlLq4H6wSaUT33Q5ckUgMFqoLQ/4hcKnTZKtUP1rG0p6YT9UVKGt5hwL7HxymEzPtFcAkVb59BA05plXL4QmmBEO+RvzTT6lbzd4b0zf6jM0xQ1NM1xiG2/T3aH8VMFbtxek2cXOFa+pFEzMocX5DesLFEUPdpyTclNfai63Mlmj+wVoC0yTql1Y8csUVCVG/NEcvclQjNHl32RQ1g9nKNF1Jr5R6q+5ve/UDbh/QT/2a6+BpquIcgkro8OuxZBnBQUIeIpUQGYjUCUs8KULf372V2+12f4kQzar3rKDp+8smTz3CLM+eeqtu9sW/2SnR1NVxsB6DwN+fzwN3IDBsrAYMOdutOENrZCFTQRVAmcu6TydbxWIx1xDmHsbcQ9hzzz3dxDjbyCmGl1gm2acry9PGm33AcsYnfesZV2QsVnPX5lhj2KqbvXI7SpjXEnN5UU+KtJ8Gt0ORjQI960hVDtF90ZRLGipGAxcK3BDoxvJappqQIDondcpFk9ZbL1dtWu/Cq5okCc0H139JloBvErKqlWWtqZ7ozfl9N/VW3Wzv4YjbM5aoaOjy2iSF56KJ2CxqeoOw8dKKNoygi8gyrU5/HHgljZCk85NMfsmRUhTsA4lIJr/kyCkK+0/3fetCi5Nf5c5R1+m5NP65xxFl/mfe8bjmNecZi5hMxOJQ2qI+dz8u+vP5KX69nTH06fasP8zLYHHIFh5tMBuO7qzvYpimvO1WnKEl9qbUEUdX/85aJ17rPEg1SYV/k6z1apqKUirEu6es8WTua1W3f+ZvzAvwGR7ht111rWGiNUuZOnWtJ7vtIg+sup2nEXeYvCxes8tryl3dwQFQepXZuuJIVR7Rjqj92ITXEaXn6Mf9zdYW/Xq+7JSIovw1Y8wkm67Je3a4mUtXSgFAoKL1Y6Icn7o2uvp7P4rSlvbuLU/3tte2O5vbk8Nt69XeF6Us6mOm2ZFH8Pjt/wICzx48UCfI8wYuCigAeLGfpREF9LAJip2JdASLA9t7w27G4hWS/wlQSKXAT7fPksIxFTeZosqTQOpKEGNx/HWcEHAJVEBQQFAI6kgAnCKSOaYQLwS3AyHA7XA0dEmO0Igi27105pbIVqEK4QigsEshNZpCPoXjaNgKsdkcXUgI2E4ZolnnAZPirAy9Ol+/RhQixqpvhNfZGH4VEUUUO3ECwLw9KMCMwZ2Lo9BJHGsA8SlU5YixwSRFnpVchXAmgeyVaeoqD3ORECDaqiPE2FMgnCcS9x410YIaCRFiHjFMhF4a3Fk4MpeuI8ZaSo2EEEmxxygJlr0qgTnH/fHGQfvCe6+SECNnD05TEWcBp6GPchQ/ux33BvoyEQqIFhZ7CHUeF8Ab2rxAfWcl3gg+XSRqgri2StmH08tZg0B5aOIUn+zX/e3hXiDCYLIaBlEN/6zNqOuEIBRzgfQEy84/i9BUosj9ixksBEK0Ff2jJtjpU9FQQRmA74+RYnscqRElNyWMPiatSThE1TZIWdL8jsgQozwSuGVlm8ewkRrYQFOJQpbwh7UKh6jxCGZuj6uAhgSlnFEAuWtTIxdl3CwLBmIBXERhlXA725bgOQSFFLUIZr/eD5GQKhjz8kghhIjkjHk5bL/asxyw4qasscAgytuIuHgzL23icw5BymhW3acnZVI4ZLPctKjCdaP1F/vA7Y6bWucq3l/0vFCeoKdInsdZKuAyqZUiHhKXRX4mDOFIUJS9snf561ym2j2zgg29pAWtiKmtYAv+f5FTW0kLW4UbR3V7ZsOXpLPfZyD/N0m5zzeMoKXf73QGRTXVuQpGPzCcEZwi+gZjZhulcMjA23xx/rsEpuUP7PKoeDwOf9QuASvcv+rBW7nMzqCocp59DpTV3IZxiKAwTKvtdxvMnhAodCKPnmThqmmaukoIIarLNM0oXSUhHz9o80uWAaYaMTCZ/EuFofueDm6HA41cXnGG4dOIXY/H4yGhV01RIoYQDcEm/lxFGOqKM7XH3qAAKEfeBjx4sC6O320Qp7wxIQnFWCMx1fDkyUba4mCC0qZgxqr9+jxEAuBA7Udk7i6saqrEKdVEJUs2h2QPBkyS47XBNOse0QyU4y/9uL7FML+kESdVuqxRMICcasQiizmtApF4bBZoxhAMqGHvnK05IjSVOKkqLBlDBAAG3NPeg91DkAw97AO35JE4a59OL+X6GnHW2IV5CL/HGCM+EwxK1GYWnAzTurwAajsis7fA7zoxcdo8K1MAg1lKIxnDrTTAb/vPR6C42W3IEN3jSI04b5qRdMKc0GGfEZMT/NRdOUlyX4NzjvmCIcP1+EUwDZU4b1o4su2i1Gw6wlQjhtPVzJP7xbkfQWBOkBjEifPFFe7OtAwQQarBGVh48qBTKWLQ8BAnTrXL3UKMwL9BSc08OdqYE+TDqeN8o8fm5RhBUIOTXTU9+jY+qOrB2gc3Otp+mijDIPgIYFP9i1bt/najKioImZQAEcKUEpaHkyfjxWKlYueJVXtx4jBc8rRHJBHyAMCJ82RZFw/mKu4PscrfLxZXZJlpFGAQfiTRczTKZcDhLyvmCLVpU7uGN23aJOacq8gchC49noT0ICNU1QBw1NymiBhh8vR+kiSLGzW7OEmSBz/m9JGdx92NABhUu2ciACU3dUcDOblM+bdyZojZx2r0fJ8x+pm0WJJl275nu6sBiEwPgQEA"};
  function lg(){ var s = '<span class="lg">', i; for (i = 0; i < arguments.length; i++) s += '<img src="' + LOGO[arguments[i]] + '" alt="" draggable="false">'; return s + '</span>'; }
  /* real service logos per card: calendar, Instagram + Gmail (messages / notifications), Slack + Gmail (work apps), SmartThings + Kakao Map (place) */
  var ICON = { cal: lg('cal'), work: lg('sl', 'gm'), note: lg('no'), mail: lg('gm'), sns: lg('ig'), talk: lg('kt'), home: lg('st'), map: lg('km'), health: lg('sh') };
  var ICON1 = { cal: lg('cal'), work: lg('sl'), note: lg('no'), mail: lg('gm'), sns: lg('ig'), talk: lg('kt'), home: lg('st'), map: lg('km'), health: lg('sh') };
  /* one message per variable that sits lowest in the chosen span: lime, teal, purple, blue, orange */
  /* one message per variable that sits lowest in the chosen span: lime, teal, purple, blue, orange. Each owns a pool of data rows (service logo + observation); three are drawn per time span. */
  var INSIGHTS = [
    { t: '내 시간이지만, 마음대로 쓰기 어려웠어요', d: '하고 싶은 일을 고르기보다 정해진 순서대로 움직인 시간이었어요. 일정 사이의 간격이 짧아 쉬어 갈 틈이 적었을 가능성이 있어요.',
      pool: [['cal', '캘린더에 일정이 {n}건 이어져 있었어요.', '빽빽한 일정'], ['work', '슬랙과 메일 알림에 {m}번 바로 응답했어요.', '즉시 응답'], ['note', '노션 문서를 {m}번 열어 확인했어요.', '끊임없는 확인'], ['talk', '카카오톡 메시지에 {m}번 답장했어요.', '밀린 답장'], ['home', '이동 없이 한 곳에서 머물렀어요.', '제자리 하루'], ['health', '걸음 수가 거의 늘지 않았어요.', '움직임 없음']] },
    { t: '고를 수 있는 선택지가 많지 않았어요', d: '시간은 비어 있었지만 지금 할 수 있는 일이 한정되어 있었어요. 선택의 폭이 좁아 하고 싶은 일로 이어지기 어려웠을 수 있어요.',
      pool: [['cal', '예정된 일정은 {n}건이었어요.', '비어 있는 일정'], ['sns', '인스타그램을 {m}번 열었다 닫았어요.', '끝없는 스크롤'], ['talk', '카카오톡 대화가 {n}건뿐이었어요.', '적은 대화'], ['map', '가볼 만한 곳을 지도에서 {m}번 찾아봤어요.', '갈 곳 고민'], ['home', '오늘 대부분 한 장소에서 보냈어요.', '좁은 활동 반경'], ['health', '활동량이 평소보다 적었어요.', '적은 활동량']] },
    { t: '일정은 비었지만, 편히 쉬지 못했어요', d: '예정된 일정 없이 원하는 활동을 선택할 수 있었지만, 업무 앱을 평소보다 자주 확인했어요. 답변을 기다리는 상황이 현재의 시간에 영향을 주었을 가능성이 있어요.',
      pool: [['cal', '구글 캘린더에 등록된 일정이 없었어요.', '일정 없음'], ['work', '업무 알림이 없는 동안에도 슬랙에 {m}회 접속했어요.', '반복 업무 확인'], ['note', '노션에서 업무 문서를 {m}번 열어봤어요.', '놓지 못한 업무'], ['mail', '새 메일이 없는데도 Gmail을 {m}번 확인했어요.', '답장 기다림'], ['sns', '쉬는 동안 인스타그램을 {m}번 열었어요.', '쉬는 중 스크롤'], ['home', '오늘 하루종일 거실에 머물렀어요.', '집에서 쉬는 중'], ['health', '심박이 평소보다 높게 유지됐어요.', '긴장된 몸']] },
    { t: '쉬는 중에도 일이 신경 쓰였어요', d: '해야 할 일을 미룰 수는 있었지만 결과에 대한 부담이 따라다녔어요. 쉬는 동안에도 진행 상황을 확인하느라 온전히 비우지 못했을 수 있어요.',
      pool: [['cal', '마감이 {n}건 남아 있었어요.', '남은 마감'], ['note', '노션 진행 상황을 {m}번 다시 확인했어요.', '반복된 점검'], ['work', '슬랙에서 결과 관련 메시지를 {m}번 확인했어요.', '반응 확인'], ['mail', '피드백 메일을 {m}번 다시 읽었어요.', '피드백 재확인'], ['home', '작업 공간 근처에서 머물렀어요.', '일 가까이 머묾'], ['health', '스트레스 지수가 높게 측정됐어요.', '높은 긴장도']] },
    { t: '중간중간 바깥의 연락이 끼어들었어요', d: '스스로 정한 흐름이 있었지만 외부 요청이 이어져 집중이 자주 끊겼어요. 응답해야 한다는 생각이 시간의 주도권을 흔들었을 수 있어요.',
      pool: [['cal', '예정에 없던 미팅이 {n}건 생겼어요.', '예정 밖 미팅'], ['talk', '카카오톡 알림을 {m}회 받았어요.', '확인 안 한 알림'], ['sns', '인스타그램 알림이 {m}번 왔어요.', '쌓인 알림'], ['work', '슬랙에서 멘션이 {n}번 있었어요.', '이어진 멘션'], ['mail', '새 메일 {m}통이 도착했어요.', '쌓인 새 메일'], ['home', '오늘 하루종일 집 밖으로 나가지 않았어요.', '외출 없음']] }
  ];
  /* paragraph per insight, one variant per lead data row, so the text follows the cards drawn for the span */
  var DS = [{"cal": "하고 싶은 일을 고르기보다 일정이 정한 순서대로 움직인 시간이었어요. 일정 사이의 간격이 짧아 쉬어 갈 틈이 적었을 가능성이 있어요.", "work": "메신저와 메일 알림에 바로바로 응답하느라 내 속도로 움직이기 어려웠어요. 흐름이 계속 끊겨 스스로 시간을 쓰는 느낌이 줄었을 수 있어요.", "note": "노션 문서를 열고 확인하는 일이 이어져, 정해진 순서를 따라가는 시간이었어요. 내가 고른 일보다 해야 할 일이 시간을 채웠을 가능성이 있어요.", "talk": "카카오톡 메시지에 답하는 일이 이어져 내 흐름대로 쓰기 어려운 시간이었어요. 답장하는 사이사이 하고 싶던 일로 넘어가기 어려웠을 수 있어요.", "home": "한 곳에 머무르며 정해진 순서대로 하루가 흘러갔어요. 환경이 바뀌지 않아 스스로 흐름을 바꿀 계기가 적었을 가능성이 있어요.", "health": "활동량이 적은 채로 시간이 이어졌어요. 몸을 움직여 흐름을 바꿀 틈이 적어 시간이 정해진 대로 흘렀을 수 있어요."}, {"cal": "시간은 비어 있었지만 지금 할 수 있는 일이 한정되어 있었어요. 선택의 폭이 좁아 하고 싶은 일로 이어지기 어려웠을 수 있어요.", "sns": "시간은 비어 있었지만 무엇을 할지 고르지 못해 SNS만 열었다 닫았어요. 선택지가 눈에 보이지 않아 하고 싶은 일로 이어지기 어려웠을 수 있어요.", "talk": "시간은 비어 있었지만 함께할 사람이나 대화가 많지 않았어요. 선택의 폭이 좁아 하고 싶은 일로 이어지기 어려웠을 수 있어요.", "map": "시간은 비어 있었고 갈 만한 곳을 찾아봤지만 마음에 닿는 선택지가 많지 않았어요. 고르기 어려운 상태가 하고 싶은 일로 이어지는 걸 막았을 수 있어요.", "home": "시간은 비어 있었지만 한 장소에서 할 수 있는 일이 한정되어 있었어요. 장소가 바뀌지 않아 선택의 폭이 좁았을 가능성이 있어요.", "health": "시간은 비어 있었지만 몸을 쓰는 활동이 적었어요. 움직일 만한 선택지가 떠오르지 않아 하고 싶은 일로 이어지기 어려웠을 수 있어요."}, {"cal": "예정된 일정 없이 원하는 활동을 선택할 수 있었지만, 업무 앱을 평소보다 자주 확인했어요. 답변을 기다리는 상황이 현재의 시간에 영향을 주었을 가능성이 있어요.", "work": "일정은 비었지만 알림이 없는 동안에도 슬랙을 반복해서 확인했어요. 답변을 기다리는 마음이 쉬는 시간에도 이어졌을 가능성이 있어요.", "note": "일정은 비었지만 노션의 업무 문서를 계속 열어봤어요. 일이 마음에서 떠나지 않아 온전히 쉬기 어려웠을 수 있어요.", "mail": "일정은 비었지만 새 메일이 없는데도 Gmail을 자주 확인했어요. 연락을 기다리는 마음이 쉬는 시간에도 이어졌을 가능성이 있어요.", "sns": "일정은 비었지만 쉬는 동안 SNS를 열었다 닫기를 반복했어요. 마음이 쉬지 못해 손이 자꾸 앱으로 향했을 가능성이 있어요.", "home": "일정은 비어 집에서 쉬었지만 마음은 편히 내려놓지 못했어요. 쉬는 장소에서도 일이 신경 쓰였을 가능성이 있어요.", "health": "일정은 비었지만 몸이 쉬는 상태로 돌아오지 못했어요. 마음속 긴장이 쉬는 시간에도 이어졌을 가능성이 있어요."}, {"cal": "해야 할 일을 미룰 수는 있었지만 결과에 대한 부담이 따라다녔어요. 쉬는 동안에도 진행 상황을 확인하느라 온전히 비우지 못했을 수 있어요.", "note": "노션으로 진행 상황을 다시 확인하느라 쉬는 시간에도 일이 머리에서 떠나지 않았어요. 결과에 대한 부담이 시간을 온전히 비우지 못하게 했을 수 있어요.", "work": "슬랙에서 결과와 관련된 이야기를 계속 확인했어요. 반응이 신경 쓰여 쉬는 동안에도 마음을 놓기 어려웠을 수 있어요.", "mail": "받은 피드백을 여러 번 다시 읽었어요. 결과에 대한 부담이 따라다녀 쉬는 시간에도 온전히 비우지 못했을 수 있어요.", "home": "일을 미룰 수는 있었지만 작업 공간 가까이에서 시간을 보냈어요. 일이 눈에 보이는 곳이라 마음을 완전히 내려놓기 어려웠을 수 있어요.", "health": "쉬는 동안에도 스트레스 수치가 높게 이어졌어요. 결과에 대한 부담이 몸의 긴장으로 남았을 가능성이 있어요."}, {"cal": "스스로 정한 흐름이 있었지만 예정에 없던 미팅이 생겨 집중이 자주 끊겼어요. 응답해야 한다는 생각이 시간의 주도권을 흔들었을 수 있어요.", "talk": "스스로 정한 흐름이 있었지만 카카오톡 알림이 이어져 집중이 자주 끊겼어요. 바로 답해야 한다는 생각이 시간의 주도권을 흔들었을 수 있어요.", "sns": "스스로 정한 흐름이 있었지만 인스타그램 알림이 끼어들어 집중이 자주 끊겼어요. 알림에 반응하는 사이 시간의 주도권이 흔들렸을 수 있어요.", "work": "스스로 정한 흐름이 있었지만 슬랙 멘션이 이어져 집중이 자주 끊겼어요. 응답해야 한다는 생각이 시간의 주도권을 흔들었을 수 있어요.", "mail": "스스로 정한 흐름이 있었지만 새 메일이 계속 도착해 집중이 자주 끊겼어요. 확인해야 한다는 생각이 시간의 주도권을 흔들었을 수 있어요.", "home": "스스로 정한 흐름이 있었지만 집 안에서도 바깥의 연락이 이어져 집중이 자주 끊겼어요. 응답해야 한다는 생각이 시간의 주도권을 흔들었을 수 있어요."}];
  function rnd(seed, n) { var x = Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); }
  var lastPop = null;
  function insightFor(a, b) {
    var low = 0, lowV = 1e9, k, i;
    for (k = 0; k < N; k++) {
      var sum = 0, cnt = 12;
      for (i = 0; i < cnt; i++) sum += MODEL.value(k, a + (b - a) * (i + 0.5) / cnt, S1);
      if (sum / cnt < lowV) { lowV = sum / cnt; low = k; }
    }
    var seed = Math.round(a * 60) + UI.seed, n = 1 + Math.floor(rnd(seed, 1) * 4), m = 3 + Math.floor(rnd(seed, 2) * 9);
    var base = INSIGHTS[low], idx = [], pool = base.pool, rows = [], j;
    for (j = 0; j < pool.length; j++) idx.push(j);
    for (j = idx.length - 1; j > 0; j--) { var q = Math.floor(rnd(seed, 20 + j) * (j + 1)), tmp = idx[j]; idx[j] = idx[q]; idx[q] = tmp; }
    var leadKey = pool[idx[0]][0];
    idx = idx.slice(0, 3).sort(function (x, y) { return x - y; });
    for (j = 0; j < idx.length; j++) rows.push(pool[idx[j]]);
    return { ins: { t: base.t, d: DS[low][leadKey] || base.d, r: rows }, f: function (t) { return t.replace(/\{n\}/g, n).replace(/\{m\}/g, m); } };
  }
  function buildPop(a, b) {
    var low = 0, lowV = 1e9, k, i;
    for (k = 0; k < N; k++) {
      var sum = 0, cnt = 12;
      for (i = 0; i < cnt; i++) sum += MODEL.value(k, a + (b - a) * (i + 0.5) / cnt, S1);
      if (sum / cnt < lowV) { lowV = sum / cnt; low = k; }
    }
    var P0 = insightFor(a, b), ins = P0.ins, f = P0.f; lastPop = { a: a, b: b, ins: ins, f: f };
    popEl.innerHTML = '<h2>' + ins.t + '</h2><div class="obs"><b>주요 관찰 데이터</b><div class="lines">' +
      ins.r.map(function (r) { return '<div>' + ICON1[r[0]] + '<span>' + f(r[1]) + '</span></div>'; }).join('') + '</div></div><button class="go" type="button">자세히 보기</button>';
    popEl.querySelector('.go').addEventListener('click', function () { if (lastPop) { var lp = lastPop; setTimeout(function () { clearSel(); openDetail({ a: lp.a, b: lp.b, ins: lp.ins, f: lp.f }); }, GL.delay * 1000); } });
  }
  function clearSel() { sel = null; sdrag = null; rsel = null; clearTimeout(rhold); selEl.hidden = true; popEl.classList.remove('show'); dirty = true; }
  function tAtX(x) { return T0 + x / (cw / HOURS); }
  function updateSel(b, off) {
    if (!sel || UI.mode !== 'line') { selEl.hidden = true; popEl.classList.remove('show'); return; }
    var a = Math.min(sel.a, sel.b), c = Math.max(sel.a, sel.b);
    var x0 = b.xAt(a) - off, x1 = b.xAt(c) - off, top = ch * 0.26, bot = ch * 0.64;
    selEl.hidden = false; 
    selEl.style.left = x0 + 'px'; selEl.style.top = top + 'px'; selEl.style.width = Math.max(2, x1 - x0) + 'px'; selEl.style.height = (bot - top) + 'px';
    if (sel.done) {
      var pw = popEl.offsetWidth || 300, left = clamp(x0 + cw * 0.038, 12, cw - pw - 12);
      popEl.style.left = left + 'px'; popEl.style.top = ch * 0.15 + 'px'; popEl.classList.add('show');
    } else popEl.classList.remove('show');
  }
  cv.addEventListener('wheel', function (e) {
    if (UI.mode !== 'line') return;
    e.preventDefault();
    T0 += (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / (cw / HOURS); dirty = true;
  }, { passive: false });

  /* ---------- Pointer ---------- */
  var drag = null, vT = 0;
  /* Time Ring: two-finger pinch zooms the graphic (also ctrl/trackpad pinch + wheel); double-tap resets */
  var ptrs = {}, pinch = null, lastTap = 0, tapS = null;
  function panClamp() {
    var lx = (ZM.z - 1) * cw * 0.6, ly = (ZM.z - 1) * ch * 0.55;
    ZM.ox = clamp(ZM.ox, -lx, lx); ZM.oy = clamp(ZM.oy, -ly, ly);
    if (ZM.z <= 1.001) { ZM.z = 1; ZM.ox = 0; ZM.oy = 0; }
  }
  function zoomAt(mx, my, z1) {
    z1 = clamp(z1, 1, 3.2); var z0 = ZM.z; if (z1 === z0) return;
    var c0x = cw / 2 + ZM.ox, c0y = ch * 0.43 + ZM.oy, k = z1 / z0;
    ZM.ox = mx - (mx - c0x) * k - cw / 2; ZM.oy = my - (my - c0y) * k - ch * 0.43; ZM.z = z1;
    panClamp(); dirty = true;
  }
  cv.addEventListener('pointerdown', function (e) {
    if (UI.mode !== 'ring' || e.pointerType === 'mouse') return;
    ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
    var ids = Object.keys(ptrs);
    if (ids.length === 1) tapS = { t: performance.now(), x: e.clientX, y: e.clientY };
    if (ids.length >= 2) {
      var a = ptrs[ids[0]], b = ptrs[ids[1]]; tapS = null;
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: ZM.z, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      clearTimeout(rhold); rsel = null; drag = null; popEl.classList.remove('show'); VIEW.vel = 0; cv.classList.remove('drag');
      try { cv.setPointerCapture(e.pointerId); } catch (_) {}
      e.stopImmediatePropagation();
    }
  });
  cv.addEventListener('pointermove', function (e) {
    var p = ptrs[e.pointerId]; if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    if (!pinch) return;
    var ids = Object.keys(ptrs); if (ids.length < 2) return;
    var a = ptrs[ids[0]], b = ptrs[ids[1]], d = Math.hypot(a.x - b.x, a.y - b.y) || 1, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    zoomAt(pinch.mx, pinch.my, pinch.z * d / pinch.d);
    ZM.ox += mx - pinch.mx; ZM.oy += my - pinch.my; panClamp();
    pinch.mx = mx; pinch.my = my; dirty = true;
    e.stopImmediatePropagation();
  });
  function pEnd(e) {
    if (!ptrs[e.pointerId]) return;
    var wasPinch = !!pinch; delete ptrs[e.pointerId];
    if (pinch && Object.keys(ptrs).length < 2) pinch = null;
    if (!wasPinch && tapS && UI.mode === 'ring' && Object.keys(ptrs).length === 0) {
      var now = performance.now();
      if (now - tapS.t < 260 && Math.hypot(e.clientX - tapS.x, e.clientY - tapS.y) < 9) {
        if (now - lastTap < 340 && ZM.z > 1) { ZM.z = 1; ZM.ox = 0; ZM.oy = 0; dirty = true; }
        lastTap = now;
      }
    }
    tapS = null;
  }
  cv.addEventListener('pointerup', pEnd); cv.addEventListener('pointercancel', pEnd);
  cv.addEventListener('wheel', function (e) {
    if (UI.mode !== 'ring') return;
    e.preventDefault();
    zoomAt(e.clientX, e.clientY, ZM.z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0016)));
  }, { passive: false });
  cv.addEventListener('pointerdown', function (e) {
    if (UI.mode === 'line') {
      var t = tAtX(e.clientX); sdrag = { id: e.pointerId, x: e.clientX }; sel = { a: t, b: t, done: false };
      popEl.classList.remove('show'); try { cv.setPointerCapture(e.pointerId); } catch (_) {} cv.classList.add('drag'); dirty = true; return;
    }
    if (UI.mode === 'ring') {
      popEl.classList.remove('show'); rsel = null; clearTimeout(rhold);
      try { cv.setPointerCapture(e.pointerId); } catch (_) {}
      if (e.shiftKey) { beginRingSel(e); return; }
      var ev0 = { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY };
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now(), v: 0 }; cv.classList.add('drag'); VIEW.vel = 0;
      rhold = setTimeout(function () { if (drag && drag.id === ev0.pointerId && Math.hypot(drag.x - drag.x0, drag.y - drag.y0) < 7) beginRingSel(ev0); }, 380);
      return;
    }
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), v: 0 }; try { cv.setPointerCapture(e.pointerId); } catch (_) {} cv.classList.add('drag'); vT = 0; VIEW.vel = 0; });
  cv.addEventListener('pointermove', function (e) {
    if (sdrag && e.pointerId === sdrag.id) { sel.b = tAtX(e.clientX); dirty = true; return; }
    if (rsel && e.pointerId === rsel.id && !rsel.done) {
      var an = ringAngleAt(e.clientX, e.clientY), dl = an - rsel.last; if (dl > Math.PI) dl -= TAU; if (dl < -Math.PI) dl += TAU;
      rsel.last = an; rsel.b = clamp(rsel.b + dl, rsel.a - TAU * 0.98, rsel.a + TAU * 0.98); dirty = true; return;
    }
    if (drag && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 7) clearTimeout(rhold);
    if (!drag || e.pointerId !== drag.id) return;
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y, now = performance.now(), dt = Math.max(1, now - drag.t) / 1000;
    if (UI.mode === 'ring') { VIEW.spin += dx * 0.008; drag.v = drag.v * 0.6 + (dx * 0.008 / dt) * 0.4; P.tilt.x = clamp(P.tilt.x - dy * 0.006, 0.2, 1.35); P.tilt.t = P.tilt.x; P.tilt.v = 0; }
    else { var hp = cw / HOURS; T0 -= dx / hp; drag.v = drag.v * 0.6 + (-dx / hp / dt) * 0.4; }
    drag.x = e.clientX; drag.y = e.clientY; drag.t = now; dirty = true;
  });
  function endDrag(e) {
    if (sdrag && e.pointerId === sdrag.id) {
      var moved = Math.abs(e.clientX - sdrag.x); sdrag = null; cv.classList.remove('drag'); try { cv.releasePointerCapture(e.pointerId); } catch (_) {}
      if (moved < 8) { tryPoke(e); clearSel(); return; }
      var lo = Math.min(sel.a, sel.b), hi = Math.max(sel.a, sel.b); sel.a = lo; sel.b = hi; sel.done = true; buildPop(lo, hi); dirty = true; return;
    }
    if (rsel && e.pointerId === rsel.id && !rsel.done) {
      cv.classList.remove('drag'); try { cv.releasePointerCapture(e.pointerId); } catch (_) {}
      var q0 = Math.min(rsel.a, rsel.b), q1 = Math.max(rsel.a, rsel.b);
      if (q1 - q0 < 0.06) { clearSel(); return; }
      rsel.a = q0; rsel.b = q1; rsel.done = true; var rr = ringRange(q0, q1); rsel.rng = rr; buildPop(rr[0], Math.max(rr[1], rr[0] + 0.5)); dirty = true; return;
    }
    clearTimeout(rhold);
    if (drag && e.pointerId === drag.id && UI.mode === 'ring' && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 7) tryPoke(e);
    if (!drag || e.pointerId !== drag.id) return;
    if (UI.mode === 'ring') VIEW.vel = clamp(drag.v, -6, 6) * 0.85; else vT = clamp(drag.v, -4, 4);
    drag = null; cv.classList.remove('drag'); try { cv.releasePointerCapture(e.pointerId); } catch (_) {}
  }
  cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag);
  var tdrag = null;
  $('thumb').addEventListener('pointerdown', function (e) { var r = $('rail').getBoundingClientRect(), t = $('thumb').getBoundingClientRect(); tdrag = { id: e.pointerId, off: e.clientX - t.left }; $('thumb').setPointerCapture(e.pointerId); vT = 0; e.preventDefault(); });
  $('thumb').addEventListener('pointermove', function (e) {
    if (!tdrag) return;
    var r = $('rail').getBoundingClientRect(), tw = $('thumb').getBoundingClientRect().width, f = clamp((e.clientX - tdrag.off - r.left) / Math.max(1, r.width - tw), 0, 1);
    T0 = Math.floor(T0 / 24) * 24 + f * 24; dirty = true;
  });
  $('thumb').addEventListener('pointerup', function () { tdrag = null; });
  $('thumb').addEventListener('pointercancel', function () { tdrag = null; });

  function resize(noDraw) {
    cw = window.innerWidth; ch = window.innerHeight;
    dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(4.2e6 / (cw * ch)))); dpr = Math.max(0.6, dpr * qScale);
    cv.width = axisCv.width = $('cvDrop').width = $('cvSh').width = Math.round(cw * dpr); cv.height = axisCv.height = $('cvDrop').height = $('cvSh').height = Math.round(ch * dpr);
    sigR = '';
    if (noDraw === true) return;
    draw(); dirty = false;
  }
  var last = performance.now();
  /* Adaptive resolution: only on machines that cannot hold ~35fps. Normal machines never leave qScale = 1. */
  var shInt = 33, qScale = 1, gAcc = 0, gN = 0, gPrev = 0, gHold = 0, gDrew = false, GOV = location.search.indexOf('nogov') < 0;
  function govern(now, drew) {
    if (!GOV) return;
    if (gDrew && drew) { var iv = now - gPrev; if (iv < 300) { gAcc += iv; gN++; } }
    gPrev = now; gDrew = drew;
    if (gN >= 40) {
      var avg = gAcc / gN, thr = (theme === 'shape' && !reduced) ? (shInt < 40 ? 33 : shInt < 55 ? 50 : 67) * 1.4 : 30; gAcc = 0; gN = 0;
      if (avg > thr && now > gHold) {
        if (qScale > 0.61) { qScale = Math.max(0.6, qScale * 0.85); gHold = now + 1500; resize(); }
        else if (theme === 'shape' && shInt < 60) { shInt = shInt < 40 ? 45 : 62; gHold = now + 1500; }
      }
    }
  }
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min((now - last) / 1000, 1 / 20); last = now;
    if (thHide || pulseOn || $('detail').classList.contains('show')) { gDrew = false; return; }
    var moving = dt > 0 ? simulate(dt) : false, anim = false;
    if (stepFX(dt)) anim = true;
    if (theme === 'shape' && !reduced && now - lastShDraw > shInt) { anim = true; lastShDraw = now; }
    if (UI.mode === 'line') {
      if (!drag && !tdrag && !sdrag) {
        if (Math.abs(vT) > 0.02) { T0 += vT * dt; vT *= Math.pow(0.05, dt); anim = true; }
        else if (UI.flow && !reduced && !sel) { T0 += FLOW_LINE * dt; anim = true; }
      }
    } else if (!drag && !rsel) {
      if (Math.abs(VIEW.vel) > 0.02) { VIEW.spin += VIEW.vel * dt; VIEW.vel *= Math.pow(0.04, dt); anim = true; }
      else if (UI.flow && !reduced) { VIEW.spin += FLOW_RING * dt; anim = true; }
    }
    if (moving || dirty || anim) { draw(); dirty = false; govern(now, true); } else govern(now, false);
  }
  window.addEventListener('resize', function () { resize($('detail').classList.contains('show')); });
  cv.addEventListener('webglcontextlost', function (e) { e.preventDefault(); });
  cv.addEventListener('webglcontextrestored', function () { if (initGL()) { dirty = true; } });
  /* ---------- Metaball blob renderer for the detail strip, layers and the Pulse graphic (CPU, small canvases) ---------- */
  function hx(h) { return [parseInt(h.substr(1, 2), 16), parseInt(h.substr(3, 2), 16), parseInt(h.substr(5, 2), 16)]; }
  var VRGB = VARS.map(function (v) { return { c: hx(v.hex), m: hx(v.g[1]), h: hx(v.g[2]) }; });
  /* blobs: [x, y, r, k] in canvas pixels. Sum of smooth kernels; colour is the kernel-weighted mix, lighter toward each core. */
  function mbPaint(cvs, blobs, thr) {
    var w = cvs.width, h = cvs.height, c2 = cvs.getContext('2d'), F = new Float32Array(w * h), Wt = new Float32Array(w * h), R = new Float32Array(w * h), G = new Float32Array(w * h), B = new Float32Array(w * h), i, x, y;
    thr = thr || 0.22;
    for (i = 0; i < blobs.length; i++) {
      var b = blobs[i], Rr = b[2] * 1.4, x0 = Math.max(0, Math.floor(b[0] - Rr)), x1 = Math.min(w - 1, Math.ceil(b[0] + Rr)), y0 = Math.max(0, Math.floor(b[1] - Rr)), y1 = Math.min(h - 1, Math.ceil(b[1] + Rr)), col = VRGB[b[3]];
      for (y = y0; y <= y1; y++) for (x = x0; x <= x1; x++) {
        var dx = x - b[0], dy = y - b[1], d2 = (dx * dx + dy * dy) / (Rr * Rr); if (d2 >= 1) continue;
        var q = 1 - d2, f = q * q, core = Math.pow(1 - Math.sqrt(d2), 2) * 0.9, hot = Math.max(0, 0.9 - Math.sqrt(d2) * 2.2), p = y * w + x;
        var cr = col.c[0] + (col.h[0] - col.c[0]) * core, cg = col.c[1] + (col.h[1] - col.c[1]) * core, cb = col.c[2] + (col.h[2] - col.c[2]) * core;
        cr += (255 - cr) * hot * 0.25; cg += (255 - cg) * hot * 0.25; cb += (255 - cb) * hot * 0.25;
        var wt = f * f; F[p] += f; R[p] += cr * wt; G[p] += cg * wt; B[p] += cb * wt; Wt[p] += wt;
      }
    }
    var img = c2.createImageData(w, h), W = Wt, o;
    for (i = 0; i < w * h; i++) {
      if (F[i] <= 0.0001) continue;
      var a = (F[i] - thr) / 0.09; a = a < 0 ? 0 : a > 1 ? 1 : a * a * (3 - 2 * a); if (a <= 0) continue;
      o = i * 4; var ww = W[i] || 1; img.data[o] = R[i] / ww; img.data[o + 1] = G[i] / ww; img.data[o + 2] = B[i] / ww; img.data[o + 3] = a * 235;
    }
    c2.clearRect(0, 0, w, h); c2.putImageData(img, 0, 0);
  }
  function hash2(a, b) { return rnd(a * 1.37 + 5.1, b * 3.91 + 2.3); }
  /* blobs for variable k over [tL,tR] hours, laid out in a w×h pixel box */
  function spanBlobs(k, tL, tR, w, h, sc, dens) {
    var out = [], step = 0.045, n = Math.round((tR - tL) / step), i;
    for (i = 0; i < n; i++) {
      var t = tL + i * step, v = MODEL.value(k, t, S1) / 100, key = Math.round(t * 1000) + k * 977 + UI.seed;
      if (hash2(key, 1) > (0.05 + v * 0.9) * dens) continue;
      var big = hash2(key, 4) < v * 0.55, r = (big ? (0.5 + v * 1.1) : (0.12 + 0.3 * hash2(key, 5))) * sc * (0.7 + 0.6 * hash2(key, 6));
      out.push([(t - tL) / (tR - tL) * w, (0.1 + 0.8 * hash2(key, 2)) * h, r, k]);
    }
    return out;
  }

  /* ---------- Detail view ---------- */
  var dSel = null, dHidden = [0, 0, 0, 0, 0], PLANE_ORDER = [4, 3, 0, 1, 2];
  function fmtT(t) { t = ((t % 24) + 24) % 24; var m = Math.round(t * 6) * 10, hh = Math.floor(m / 60) % 24; return pad2(hh) + ':' + pad2(m % 60); }
  var CARD_T = { cal: '캘린더', chat: '메시지·알림', slack: '업무 앱 확인', pin: '위치' };
  /* Re-run the real Timeline renderer off-screen: the strip (all variables) and one layer per variable come from the same drawing code, so they follow the chosen theme. */
  var snapHide = null;
  function snapMany(a, hrs, list, qs, band) {
    var sv = { T0: T0, HOURS: HOURS, on: UI.on.slice(), sel: sel }, dc = $('cvDrop'), shc = $('cvSh'), outs = [];
    snapBusy = true; seenOK = false; sel = null;
    cw = window.innerWidth; ch = Math.round(window.innerHeight * 0.45); dpr = Math.max(0.6, Math.max(1, Math.min(window.devicePixelRatio || 1, 2)) * (qs || 1));
    var SW = Math.round(cw * dpr), SH = Math.round(ch * dpr);
    if (cv.width !== SW || cv.height !== SH) { cv.width = axisCv.width = dc.width = shc.width = SW; cv.height = axisCv.height = dc.height = shc.height = SH; }
    HOURS = hrs; T0 = a; var savedMode = UI.mode; UI.mode = 'line';
    var y0 = band ? Math.round(SH * band[0]) : 0, hh = band ? Math.round(SH * band[1]) : SH;
    list.forEach(function (only) {
      UI.on = sv.on.map(function (v, k) { return only === null ? (v && !(snapHide && snapHide[k]) ? v : 0) : (k === only ? 1 : 0); });
      dc.style.display = 'none'; sigR = ''; drawLine();
      var o = document.createElement('canvas'); o.width = SW; o.height = hh; var c2 = o.getContext('2d');
      if (theme === 'metaball') c2.drawImage(cv, 0, y0, SW, hh, 0, 0, SW, hh); else if (dc.style.display !== 'none') { c2.drawImage(shc, 0, y0, SW, hh, 0, 0, SW, hh); c2.drawImage(dc, 0, y0, SW, hh, 0, 0, SW, hh); }
      c2.drawImage(axisCv, 0, y0, SW, hh, 0, 0, SW, hh); outs.push(o);
    });
    UI.on = sv.on; UI.mode = savedMode; T0 = sv.T0; HOURS = sv.HOURS; sel = sv.sel; snapBusy = false; seenOK = false;
    return outs;
  }
  var LV = { rx: 62, rz: -38 };
  function applyLV() { var st = $('dStack'); if (st) st.style.transform = 'rotateX(' + LV.rx + 'deg) rotateZ(' + LV.rz + 'deg)'; }
  var dView = { tL: 0, HR: 9.39, outs: [], prof: [], gen: 0, sz: '' }, dQ = 1, dPT = 0, dStripT = 0, PL_BAND = [0.18, 0.535];
  /* unfold: planes start stacked flat on top of each other, then tilt and spread into layers */
  var unfT = 0;
  function planeZ(idx, open) { return 'translateZ(calc(' + (open ? (2 - idx) * 14 : 0) + ' * var(--u)))'; }
  function unfold() {
    var lay = $('dLayers'), st = $('dStack'), pls = st.querySelectorAll('.pl'); clearTimeout(unfT);
    lay.classList.remove('unf'); st.style.transform = 'rotateX(0deg) rotateZ(0deg)';
    pls.forEach(function (p) { p.style.transform = planeZ(0, false); });
    void st.offsetWidth; lay.classList.add('unf');
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      applyLV(); pls.forEach(function (p, i) { p.style.transform = planeZ(i, true); });
    }); });
    unfT = setTimeout(function () { lay.classList.remove('unf'); }, 1100);
  }
  function paintDetail(fresh) {
    if (!dSel) return;
    var gen = ++dView.gen; clearTimeout(dPT); clearTimeout(dStripT);
    dView.tL = dSel.a - 0.4925 * dView.HR; dView.sz = innerWidth + 'x' + innerHeight;
    $('dDate').textContent = D.getFullYear() + '년 ' + (D.getMonth() + 1) + '월 ' + D.getDate() + '일 (' + DOW[D.getDay()] + ')';
    $('dPick').value = D.getFullYear() + '-' + pad2(D.getMonth() + 1) + '-' + pad2(D.getDate());
    var tdN = todayNoon(); $('dPick').max = tdN.getFullYear() + '-' + pad2(tdN.getMonth() + 1) + '-' + pad2(tdN.getDate()); $('dNext').classList.toggle('next-off', D >= tdN);
    var tL = dView.tL, HR = dView.HR, lab = ''; for (var hh = Math.ceil(tL); hh <= tL + HR; hh++) lab += '<span style="left:' + ((hh - tL) / HR * 100) + '%">' + pad2(((hh % 24) + 24) % 24) + ':00</span>';
    $('dLabels').innerHTML = lab;
    var stack = $('dStack');
    if (fresh || stack.children.length !== PLANE_ORDER.length) {
      stack.innerHTML = '';
      if (fresh) { var sc0 = $('dStrip'); sc0.getContext('2d').clearRect(0, 0, sc0.width, sc0.height); }
      PLANE_ORDER.forEach(function (kk, idx) {
        var pl = document.createElement('div'); pl.className = 'pl'; pl.dataset.k = kk;
        pl.style.cssText = 'background:linear-gradient(135deg,' + VARS[kk].g[1] + '22,' + VARS[kk].g[2] + '14);transform:' + planeZ(idx, true) + ';opacity:' + (dHidden[kk] ? 0 : 1);
        var c = document.createElement('canvas'); c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'; pl.appendChild(c); stack.appendChild(pl);
        var qa = Math.min(dSel.a, dSel.b), qb = Math.max(dSel.a, dSel.b); if (qb - qa < 0.25) qb = qa + 0.25;
        planeBox(pl, Math.max(16, (qb - qa) / HR * innerWidth) / (0.535 * 0.45 * innerHeight));
      });
    } else PLANE_ORDER.forEach(function (kk) { var pl = stack.querySelector('[data-k="' + kk + '"]'); if (pl) pl.style.opacity = dHidden[kk] ? 0 : 1; });
    applyLV();
    $('dLegend').querySelectorAll('.pill').forEach(function (p, kk) { p.classList.toggle('off', !!dHidden[kk]); p.firstChild.innerHTML = dHidden[kk] ? EYEOFF : EYE; });
    dView.outs = []; dView.prof = [];
    updateSelection(0);
    var step = 0;
    function next() {
      if (gen !== dView.gen) return;
      if (step === 0) paintStrip();
      else if (step <= PLANE_ORDER.length) { var i = step - 1; dView.outs[i] = snapMany(dView.tL, dView.HR, [PLANE_ORDER[i]], dQ, PL_BAND)[0]; dView.prof[i] = profileOf(dView.outs[i]); cropPlane(i); if (i === PLANE_ORDER.length - 1) updateSelection(0); }
      else return;
      step++; dPT = setTimeout(next, 16);
    }
    dPT = setTimeout(next, 50);
  }
  /* the strip (all variables, dimmed outside the chosen range). Its render time tells how fast this machine is: slow ones get smaller layer snapshots */
  function paintStrip() {
    if (!dSel) return;
    var a = Math.min(dSel.a, dSel.b), b = Math.max(dSel.a, dSel.b); if (b - a < 0.25) b = a + 0.25;
    var t0 = performance.now();
    snapDim = { a: a, b: b }; snapHide = dHidden; var so = snapMany(dView.tL, dView.HR, [null], 1)[0]; snapDim = null; snapHide = null;
    var scv = $('dStrip'), sx = scv.getContext('2d');
    if (scv.width !== so.width || scv.height !== so.height) { scv.width = so.width; scv.height = so.height; } else sx.clearRect(0, 0, scv.width, scv.height);
    sx.drawImage(so, 0, 0);
    var ms = performance.now() - t0; if (!dView.outs.length) dQ = Math.min(dQ, ms > 260 ? 0.62 : ms > 120 ? 0.8 : 1);
  }
  /* where the drawing actually sits, per column (tiny copy of the snapshot) so a layer's height can follow what is in the chosen range */
  var PW = 360, PH = 72;
  function profileOf(o) {
    var t = document.createElement('canvas'); t.width = PW; t.height = PH; var x = t.getContext('2d', { willReadFrequently: true });
    x.drawImage(o, 0, 0, o.width, o.height, 0, 0, PW, PH);
    var d = x.getImageData(0, 0, PW, PH).data, top = new Int16Array(PW).fill(-1), bot = new Int16Array(PW).fill(-1);
    for (var cI = 0; cI < PW; cI++) for (var r = 0; r < PH; r++) if (d[(r * PW + cI) * 4 + 3] > 26) { if (top[cI] < 0) top[cI] = r; bot[cI] = r; }
    return { top: top, bot: bot };
  }
  /* vertical extent (0..1 of the band) that holds the drawing of every layer inside [a,b], with some air around it */
  function extentFor(a, b) {
    var tL = dView.tL, HR = dView.HR, c0 = Math.max(0, Math.floor((a - tL) / HR * PW)), c1 = Math.min(PW - 1, Math.ceil((b - tL) / HR * PW)), lo = PH, hi = -1;
    dView.prof.forEach(function (p) { if (!p) return; for (var cI = c0; cI <= c1; cI++) if (p.top[cI] >= 0) { if (p.top[cI] < lo) lo = p.top[cI]; if (p.bot[cI] > hi) hi = p.bot[cI]; } });
    if (hi < 0) return [0, 1];
    var t = lo / PH, e = (hi + 1) / PH, h = Math.max(e - t, 0.14), cen = (t + e) / 2, pad = 0.1;
    h = Math.min(1, h + pad * 2); t = Math.max(0, Math.min(1 - h, cen - h / 2));
    return [t, t + h];
  }
  /* one layer = a crop of its cached snapshot (cheap, so it can follow the drag) */
  function cropPlane(idx, ext) {
    var o = dView.outs[idx]; if (!o || !dSel) return;
    var a = Math.min(dSel.a, dSel.b), b = Math.max(dSel.a, dSel.b); if (b - a < 0.25) b = a + 0.25;
    var pl = $('dStack').querySelector('[data-k="' + PLANE_ORDER[idx] + '"]'); if (!pl) return;
    ext = ext || extentFor(a, b);
    var tL = dView.tL, HR = dView.HR, sx = Math.max(0, Math.round((a - tL) / HR * o.width)), sw = Math.max(16, Math.round((b - a) / HR * o.width)), sy = Math.round(ext[0] * o.height), sh = Math.max(8, Math.round((ext[1] - ext[0]) * o.height));
    sw = Math.min(sw, o.width - sx); sh = Math.min(sh, o.height - sy); if (sw < 4) return;
    var c = pl.firstChild; c.width = sw; c.height = sh; var cx = c.getContext('2d'); cx.clearRect(0, 0, sw, sh); cx.drawImage(o, sx, sy, sw, sh, 0, 0, sw, sh); c.classList.add('rd');
    planeBox(pl, sw / sh);
  }
  function planeBox(pl, ar) {
    var wp = ar >= 1 ? 100 : 100 * ar, hp = ar >= 1 ? 100 / ar : 100;
    pl.style.width = wp + '%'; pl.style.height = hp + '%'; pl.style.left = ((100 - wp) / 2) + '%'; pl.style.top = ((100 - hp) / 2) + '%';
  }
  /* the part that changes when the selection changes: range label, window box, layers (cropped), insight. strip: 0 = leave it, 1 = redraw once dragging pauses, undefined = redraw now */
  function updateSelection(strip) {
    if (!dSel) return;
    var a = Math.min(dSel.a, dSel.b), b = Math.max(dSel.a, dSel.b); if (b - a < 0.25) b = a + 0.25;
    var tL = dView.tL, HR = dView.HR;
    $('dRange').textContent = fmtT(a) + '-' + fmtT(b);
    var win = $('dWin'); win.style.left = ((a - tL) / HR * 100) + '%'; win.style.width = Math.max(0.4, (b - a) / HR * 100) + '%';
    var ext = extentFor(a, b); for (var i = 0; i < PLANE_ORDER.length; i++) cropPlane(i, ext);
    var P1 = insightFor(a, b); dSel.ins = P1.ins; dSel.f = P1.f;
    $('dText').textContent = P1.ins.d;
    $('dCards').innerHTML = P1.ins.r.map(function (r) { return '<div class="dc">' + ICON[r[0]] + '<b>' + P1.f(r[2]) + '</b><small>' + P1.f(r[1]) + '</small></div>'; }).join('');
    if (strip === 0) return;
    clearTimeout(dStripT);
    if (strip === 1) dStripT = setTimeout(paintStrip, 150); else paintStrip();
  }
  /* drag on the strip to pick a new range */
  (function () {
    var hit = $('dHit'), dg = null, raf = 0;
    function tAt(e) { var r = $('dStrip').getBoundingClientRect(); return Math.max(dView.tL, Math.min(dView.tL + dView.HR, dView.tL + (e.clientX - r.left) / r.width * dView.HR)); }
    function sched() { if (!raf) raf = requestAnimationFrame(function () { raf = 0; updateSelection(1); }); }
    hit.addEventListener('pointerdown', function (e) { dg = { id: e.pointerId, x: e.clientX, prev: { a: dSel.a, b: dSel.b }, moved: false }; var t = tAt(e); dSel.a = t; dSel.b = t; try { hit.setPointerCapture(e.pointerId); } catch (_) {} });
    hit.addEventListener('pointermove', function (e) { if (!dg || e.pointerId !== dg.id) return; if (Math.abs(e.clientX - dg.x) > 4) dg.moved = true; dSel.b = tAt(e); if (dg.moved) sched(); });
    function up(e) { if (!dg || e.pointerId !== dg.id) return; if (!dg.moved) { dSel.a = dg.prev.a; dSel.b = dg.prev.b; } else { var lo = Math.min(dSel.a, dSel.b), hi = Math.max(dSel.a, dSel.b); dSel.a = lo; dSel.b = Math.max(hi, lo + 0.25); } var mv = dg.moved; dg = null; updateSelection(); if (mv) unfold(); }
    hit.addEventListener('pointerup', up); hit.addEventListener('pointercancel', up);
  })();
  /* drag the layers to change the viewing angle */
  (function () {
    var host = $('dLeft'), lay = $('dLayers'), dg = null;
    host.addEventListener('pointerdown', function (e) { if (e.target.closest('.pill')) return; dg = { id: e.pointerId, x: e.clientX, y: e.clientY }; lay.classList.add('grab'); try { host.setPointerCapture(e.pointerId); } catch (_) {} });
    host.addEventListener('pointermove', function (e) { if (!dg || e.pointerId !== dg.id) return; LV.rz += (e.clientX - dg.x) * 0.45; LV.rx = Math.max(8, Math.min(88, LV.rx - (e.clientY - dg.y) * 0.35)); dg.x = e.clientX; dg.y = e.clientY; applyLV(); });
    function up(e) { if (dg && e.pointerId === dg.id) { dg = null; lay.classList.remove('grab'); } }
    host.addEventListener('pointerup', up); host.addEventListener('pointercancel', up);
    host.addEventListener('dblclick', function () { LV.rx = 62; LV.rz = -38; applyLV(); });
  })();
  function openDetail(info) {
    dSel = info; var d = $('detail');
    if (!$('dLegend').firstChild) VARS.forEach(function (v, k) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'pill';
      b.innerHTML = '<span class="dot" style="background:' + v.hex + '">' + EYE + '</span><span class="pt"><b>' + v.name + '</b><small>' + v.en + '</small></span>';
      b.addEventListener('click', function () { dHidden[k] = dHidden[k] ? 0 : 1; var pl = $('dStack').querySelector('[data-k="' + k + '"]'); if (pl) pl.style.opacity = dHidden[k] ? 0 : 1; b.classList.toggle('off', !!dHidden[k]); b.firstChild.innerHTML = dHidden[k] ? EYEOFF : EYE; updateSelection(); });
      $('dLegend').appendChild(b);
    });
    d.classList.add('show'); void d.offsetWidth; d.classList.add('in'); paintDetail(true); unfold();
  }
  function closeDetail() { var d = $('detail'); dView.gen++; clearTimeout(dPT); clearTimeout(dStripT); d.classList.remove('in'); setTimeout(function () { d.classList.remove('show'); resize(true); dirty = true; }, 250); }
  function shiftDay(n) { var nd = new Date(D); nd.setDate(nd.getDate() + n); if (nd > todayNoon()) return; D = nd; refreshDate(false); dirty = true; if (dSel) paintDetail(); }
  $('dMain').addEventListener('click', closeDetail);
  $('dPrev').addEventListener('click', function () { shiftDay(-1); });
  $('dNext').addEventListener('click', function () { shiftDay(1); });
  $('dPick').addEventListener('change', function (e) { var p = e.target.value.split('-'); if (p.length === 3) { D = new Date(+p[0], +p[1] - 1, +p[2], 12); if (D > todayNoon()) D = todayNoon(); refreshDate(false); dirty = true; paintDetail(); } });
  /* ---------- Custom calendar ---------- */
  var calPop = document.createElement('div'); calPop.className = 'calpop'; document.body.appendChild(calPop);
  var calIn = null, calAnchor = null, calY = 0, calM = 0;
  var CHEV_L = '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6.4 1.8 3.2 5l3.2 3.2"/></svg>', CHEV_R = '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.6 1.8 6.8 5 3.6 8.2"/></svg>';
  function calKey(y, m, d) { return y + '-' + pad2(m + 1) + '-' + pad2(d); }
  function calRender() {
    var td = todayNoon(), tk = calKey(td.getFullYear(), td.getMonth(), td.getDate()), sv = calIn.value, first = new Date(calY, calM, 1).getDay(), len = new Date(calY, calM + 1, 0).getDate(), h = '', d;
    var atMax = calY > td.getFullYear() || (calY === td.getFullYear() && calM >= td.getMonth());
    h += '<div class="ch"><button type="button" data-a="prev" aria-label="이전 달">' + CHEV_L + '</button><b>' + calY + '년 ' + (calM + 1) + '월</b><button type="button" data-a="next" aria-label="다음 달"' + (atMax ? ' disabled' : '') + '>' + CHEV_R + '</button></div>';
    h += '<div class="wk"><span>일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span></div><div class="gd">';
    for (d = 0; d < first; d++) h += '<i></i>';
    for (d = 1; d <= len; d++) { var key = calKey(calY, calM, d), off = key > tk; h += '<button type="button" data-d="' + key + '" class="' + (key === sv ? 'on ' : '') + (key === tk ? 'today' : '') + '"' + (off ? ' disabled' : '') + '>' + d + '</button>'; }
    h += '</div><div class="ft"><button type="button" data-a="today"' + (sv === tk ? ' disabled' : '') + '>오늘</button></div>';
    calPop.innerHTML = h;
  }
  function calPlace() {
    var r = calAnchor.getBoundingClientRect(), w = calPop.offsetWidth, hgt = calPop.offsetHeight;
    var left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8)), top = r.bottom + 10; if (top + hgt > innerHeight - 8) top = Math.max(8, r.top - hgt - 10);
    calPop.style.left = left + 'px'; calPop.style.top = top + 'px';
  }
  function calOpen(inp, anchor) {
    calIn = inp; calAnchor = anchor; var v = inp.value.split('-'); calY = +v[0]; calM = +v[1] - 1; calRender(); calPlace(); void calPop.offsetWidth; calPop.classList.add('show');
  }
  function calClose() { calPop.classList.remove('show'); calIn = null; }
  function calSet(key) { var inp = calIn; calClose(); if (inp) { inp.value = key; inp.dispatchEvent(new Event('change', { bubbles: true })); } }
  calPop.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b || b.disabled) return;
    var a = b.getAttribute('data-a'), d = b.getAttribute('data-d');
    if (d) return calSet(d);
    if (a === 'prev') { calM--; if (calM < 0) { calM = 11; calY--; } calRender(); }
    else if (a === 'next') { calM++; if (calM > 11) { calM = 0; calY++; } calRender(); }
    else if (a === 'today') { var t = todayNoon(); calSet(calKey(t.getFullYear(), t.getMonth(), t.getDate())); }
  });
  Array.prototype.forEach.call(document.querySelectorAll('label.cal'), function (lb) {
    lb.addEventListener('click', function (e) { e.preventDefault(); var inp = lb.querySelector('input'); if (calIn === inp && calPop.classList.contains('show')) calClose(); else calOpen(inp, lb); });
  });
  document.addEventListener('pointerdown', function (e) { if (calIn && !calPop.contains(e.target) && !(e.target.closest && e.target.closest('label.cal'))) calClose(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && calIn) calClose(); });
  window.addEventListener('resize', function () { if (calIn) calPlace(); });
  var dRsT = 0;
  window.addEventListener('resize', function () { if (!$('detail').classList.contains('show')) return; clearTimeout(dRsT); dRsT = setTimeout(function () { if (dView.sz !== innerWidth + 'x' + innerHeight) paintDetail(); }, 220); });

  /* ---------- Record modal ---------- */
  function openRec() { $('scrim2').classList.add('show'); $('rec').classList.add('show'); try { $('recText').value = localStorage.getItem('eeroNote') || ''; } catch (_) {} setTimeout(function () { $('recText').focus(); }, 120); }
  function closeRec() { $('scrim2').classList.remove('show'); $('rec').classList.remove('show'); }
  $('dRec').addEventListener('click', function () { setTimeout(openRec, GL.delay * 1000); });
  $('scrim2').addEventListener('click', closeRec);
  $('recDone').addEventListener('click', function () {
    var v = $('recText').value.trim(); try { localStorage.setItem('eeroNote', v); } catch (_) {}
    setTimeout(function () {
    closeRec();
    if (!v) { toast('입력된 내용이 없어요'); return; }
    rcvShow('ok', '<h2>기록을 확인했어요.<br>해당 내용은 정성 데이터로 분류되어<br>다음 분석에 활용될 예정이에요!</h2>');
    rcvTimer = setTimeout(rcvClose, 2800);
    }, GL.delay * 1000);
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { if ($('rec').classList.contains('show')) closeRec(); else if ($('detail').classList.contains('show')) closeDetail(); } });

  /* ---------- Time Pulse: live clock + a Time Ownership graphic breathing with the values right now ---------- */
  var PSTATE = [
    ['지금은 내가 이끄는 시간', '하고 싶은 일을 내 순서대로 정할 수 있는 때예요. 지금 가장 먼저 하고 싶은 일은 무엇인가요?'],
    ['지금은 고를 수 있는 시간', '지금 할 수 있는 일이 여러 가지 열려 있어요. 어떤 시간을 보내고 싶나요?'],
    ['지금은 잠시 쉬는 시간', '오늘은 등록된 일정이 없는 쉬는 날이에요!<br>지금 어떻게 시간을 보낼지 고민되나요?'],
    ['지금은 부담 없는 시간', '이 시간을 꼭 생산적으로 보내지 않아도 괜찮아요. 편하게 흘려보내도 좋아요.'],
    ['지금은 방해받지 않는 시간', '외부 연락 걱정 없이 한 가지에 집중할 수 있는 시간이에요.']
  ];
  var pulseOn = false, pRaf = 0, pTick = 0, pCur = -1, pVals = [0, 0, 0, 0, 0];
  function nowH() { var n = new Date(); return n.getHours() + n.getMinutes() / 60 + n.getSeconds() / 3600; }
  function pulseText() {
    var n = new Date(); $('pClock').innerHTML = pad2(n.getHours()) + '<span class="col">:</span>' + pad2(n.getMinutes());
    $('pDate').textContent = n.getFullYear() + '. ' + pad2(n.getMonth() + 1) + '. ' + pad2(n.getDate()) + '. ' + ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'][n.getDay()];
    var t = nowH(), best = 0, k; for (k = 0; k < N; k++) { pVals[k] = MODEL.value(k, t, S1); if (pVals[k] > pVals[best]) best = k; }
    if (pCur !== 2) { pCur = 2; $('pTitle').textContent = PSTATE[2][0]; $('pDesc').innerHTML = PSTATE[2][1]; } /* copy is fixed to "잠시 쉬는 시간" */
  }
  var PE = window.EeroCard, pBase = PE.buildBase(4242), pSt = PE.newState(4242), pMetaR = null, pDropR = null, pSh = null, pView = { rx: -0.1, ry: 0.25 }, pPrev = 0;
  var pJIG = {}, pFX = [null, null, null, null, null], pParts = [], pScale = 1, pGeo = { ox: 0, oy: 0, Wc: 1 }, pdrag = null;
  PE.CARD.SOFT = 0;  /* edge softness 0 */
  pSt.q = [50, 50, 50, 50, 50];
  function pJig(k, now) { var j = pJIG[k]; if (!j) return 0; var tt = (now - j.t) / 1000; if (tt > 4) { delete pJIG[k]; return 0; } if (tt < 0) return 0; return j.a * 0.3 * PE.CARD.SQUISH * Math.exp(-tt * 3) * Math.sin(tt * 15); }
  function pPokeMeta(hit, now) { var reach = Math.max(hit.r * 5, 90 * pScale); pParts.forEach(function (o) { var d = Math.hypot(o.x - hit.x, o.y - hit.y); if (d > reach) return; pJIG[o.k] = { t: now + (o === hit ? 0 : d / pScale * 1.4), a: o === hit ? 1 : 0.55 * (1 - d / reach) }; }); }
  function pPokeDrop(k, local, str) { pFX[k] = { hit: local, hitT: 0, amp: str, sq: str, sqT: 0 }; }
  function pPokeAll() { for (var k = 0; k < N; k++) (function (kk) { setTimeout(function () { pPokeDrop(kk, [(Math.random() - 0.5) * 0.8, 0.3 + Math.random() * 0.4, 0.45], 0.8); }, kk * 110); })(k); }
  function pXY(e) { var r = $('pStage').getBoundingClientRect(); return [(e.clientX - r.left) * ($('pDrop').width / r.width), (e.clientY - r.top) * ($('pDrop').height / r.height)]; }
  function pHit(x, y) { var hit = null, best = 1e9, shape = theme === 'shape'; pParts.forEach(function (p) { var R = p.r * (shape ? PE.dropRadius(p.k) : 1), d = Math.hypot(x - p.x, y - p.y) / R; if (d < 1.05 && d < best) { best = d; hit = p; } }); return hit; }
  (function () {
    var st = $('pStage');
    st.addEventListener('pointerdown', function (e) { var xy = pXY(e), hit = pHit(xy[0], xy[1]); pdrag = { id: e.pointerId, lx: e.clientX, ly: e.clientY, hit: hit, moved: 0, grab: hit ? [xy[0] - hit.x, xy[1] - hit.y] : null, cx: xy[0], cy: xy[1] }; try { st.setPointerCapture(e.pointerId); } catch (_) {} });
    st.addEventListener('pointermove', function (e) {
      if (!pdrag || e.pointerId !== pdrag.id) return;
      var dx = e.clientX - pdrag.lx, dy = e.clientY - pdrag.ly; pdrag.moved += Math.abs(dx) + Math.abs(dy);
      if (pdrag.moved > 6) {
        st.classList.add('grabbing');
        if (!pdrag.hit && theme === 'shape') { pSt.yaw += dx * 0.01; pSt.pitch = clamp(pSt.pitch + dy * 0.01, -1.3, 1.3); }
        else if (pdrag.hit) { var xy = pXY(e), k = pdrag.hit.k, home = PE.homeOf(pSt, pBase[k], k, (performance.now() / 1000) % 600); pSt.off[k] = [clamp((xy[0] - pdrag.grab[0] - pGeo.ox) / pGeo.Wc - home[0], -0.6, 0.6), clamp((xy[1] - pdrag.grab[1] - pGeo.oy) / pGeo.Wc - home[1], -0.6, 0.6)]; }
      }
      pdrag.lx = e.clientX; pdrag.ly = e.clientY;
    });
    function end(e) {
      if (!pdrag || e.pointerId !== pdrag.id) return;
      if (pdrag.moved <= 6) {
        if (theme === 'shape') { if (pdrag.hit) pPokeDrop(pdrag.hit.k, PE.dropLocalHit(pdrag.hit, pdrag.cx, pdrag.cy, (performance.now() / 1000) % 600, pView, pFX[pdrag.hit.k]), 1.0); else pPokeAll(); }
        else if (pdrag.hit) pPokeMeta(pdrag.hit, performance.now());
      }
      pdrag = null; st.classList.remove('grabbing'); try { st.releasePointerCapture(e.pointerId); } catch (_) {}
    }
    st.addEventListener('pointerup', end); st.addEventListener('pointercancel', end);
  })();
  var pQ = 1, pAcc = 0, pN = 0, pLastTs = 0, pHold = 0;
  function pGov(ts) {
    if (location.search.indexOf('nogov') >= 0) return;
    var iv = ts - pLastTs; pLastTs = ts; if (iv > 0 && iv < 300) { pAcc += iv; pN++; }
    if (pN >= 40) { var avg = pAcc / pN; pAcc = 0; pN = 0; if (avg > 30 && pQ > 0.61 && ts > pHold) { pQ = Math.max(0.6, pQ * 0.85); pHold = ts + 1500; } }
  }
  function pulseGfx(ts) {
    if (!pulseOn) return; pRaf = requestAnimationFrame(pulseGfx); if (thHide || rcvEl.classList.contains('show')) return;
    var st = $('pStage'), cm = $('pMeta'), cd = $('pDrop'), csh = $('pShadow'), rr = st.getBoundingClientRect(); if (rr.width < 10) return;
    var shape = theme === 'shape', dt = Math.min(0.05, Math.max(0, (ts - pPrev) / 1000)); pPrev = ts;
    if (pSh === null) { pSh = csh.getContext('2d'); pMetaR = PE.makeMetaGL(cm) || false; pDropR = PE.makeDropGL(cd) || false; }
    pGov(ts); var dpr2 = Math.max(0.6, Math.min(window.devicePixelRatio || 1, 1.5) * pQ), Wp = Math.round(rr.width * dpr2), Hp = Math.round(rr.height * dpr2);
    if (cd.width !== Wp || cd.height !== Hp) { cd.width = cm.width = csh.width = Wp; cd.height = cm.height = csh.height = Hp; }
    cm.style.display = !shape && pMetaR ? 'block' : 'none'; cd.style.display = shape && pDropR ? 'block' : 'none';
    var t = (ts / 1000) % 600, k;
    for (k = 0; k < N; k++) pSt.q[k] += (pVals[k] - pSt.q[k]) * 0.04;
    var Wc = Math.min(Wp * 0.86, Hp * 1.38), ox = Math.min(Wp * 0.6, Wp - Wc * 0.56) - Wc * 0.5, oy = Hp * 0.5 - Wc * 0.79; pGeo.ox = ox; pGeo.oy = oy; pGeo.Wc = Wc; pScale = dpr2;
    var parts = PE.particles(pSt, pBase, t, Wc, function (kk) { return pJig(kk, ts); });
    parts.forEach(function (q) { q.x += ox; q.y += oy; }); pParts = parts;
    pSh.clearRect(0, 0, Wp, Hp);
    if (!shape) { if (pMetaR) pMetaR(parts); else PE.drawMetaFallback(pSh, parts); }
    else {
      pView.rx += (pSt.pitch - pView.rx) * 0.12; pView.ry += (pSt.yaw - pView.ry) * 0.12;
      pFX.forEach(function (f) { if (f) { f.hitT += dt; f.sqT += dt; } });
      PE.drawDropShadows(pSh, parts, t, pView, pFX);
      if (pDropR) pDropR(parts, t, pView, pFX); else PE.drawShapesFlat(pSh, parts);
    }
  }
  /* ---------- Theme picker (Fluid = metaball, Glyph = shape) ---------- */
  var thPending = 'metaball';
  var thHide = false, thHideT = 0;
  function paintThemes() {
    Array.prototype.forEach.call(document.querySelectorAll('.thcard'), function (b) {
      var id = b.getAttribute('data-th'), cur = id === theme, sel = id === thPending;
      b.classList.toggle('cur', cur); b.classList.toggle('chosen', sel);
      b.querySelector('.bd').innerHTML = sel ? '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 8.5 3.2 3.2L13 5"/></svg>선택 중' : (cur ? '현재 테마' : '');
    });
  }
  function openThemes() { clearSel(); thPending = null; paintThemes(); var d = $('themeScr'); d.classList.add('show'); void d.offsetWidth; d.classList.add('in'); clearTimeout(thHideT); thHideT = setTimeout(function () { thHide = true; }, 320); }
  function closeThemes() { var d = $('themeScr'); clearTimeout(thHideT); thHide = false; dirty = true; d.classList.remove('in'); setTimeout(function () { d.classList.remove('show'); }, 250); }
  Array.prototype.forEach.call(document.querySelectorAll('.thcard'), function (b) { b.addEventListener('click', function () { thPending = b.getAttribute('data-th'); paintThemes(); }); });
  $('thDone').addEventListener('click', function () { setTimeout(function () { if (thPending && thPending !== theme) { setTheme(thPending); toast((thPending === 'shape' ? 'Shape' : 'Fluid') + ' 테마를 적용했어요'); } closeThemes(); }, GL.delay * 1000); });
  $('thGear').addEventListener('click', closeThemes);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('themeScr').classList.contains('show')) closeThemes(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { dirty = true; sigR = ''; });

  /* ---------- Guides: appear once per view, vanish on the first touch ---------- */
  var HAND = '<path d="M20.8613 11.1466C21.2073 10.9518 21.5947 10.8338 22.0276 10.7903C23.5441 10.6349 24.6794 11.2605 25.4438 12.5429C27.3207 11.3827 29.7673 12.257 30.393 14.3659C30.4717 14.4219 31.1325 14.1194 31.3045 14.0759C32.8893 13.6761 34.3167 14.4902 35.077 15.7705C35.4789 16.45 35.6032 17.2434 35.6135 18.0327C35.6695 22.7126 35.8932 27.1977 34.2338 30.4854C33.6827 31.5751 32.7153 32.4307 32.1539 33.3982C31.6712 34.231 31.9716 35.1259 31.8887 36.0457C31.7644 37.4047 30.886 38.4613 29.5643 38.7969L17.8636 38.8383C16.7221 38.7389 15.5682 37.7673 15.3155 36.6424C15.1187 35.764 15.3507 34.8172 15.2016 33.9264C11.2074 30.8272 9.25178 26.1101 6.43848 22.0497C4.24254 18.5444 7.41216 14.0738 11.4374 15.6358C12.4421 16.0253 12.9808 16.7069 13.6768 17.4734C13.7514 17.5542 13.7514 17.6516 13.9109 17.6122C13.8943 16.4334 13.9316 15.2505 13.9151 14.0718C13.8757 11.391 13.6126 8.24006 13.8301 5.58835C14.1885 1.20888 20.1611 1.33939 20.6438 5.59663C20.7784 6.78369 20.7536 8.12404 20.8219 9.32974C20.8551 9.91602 20.8074 10.5085 20.8613 11.1445V11.1466ZM20.6334 16.5122C20.5195 16.7753 20.159 16.8996 19.7675 16.6447C19.3552 16.3754 19.3034 15.3251 19.2806 14.9046C19.1108 11.8654 19.3469 8.7414 19.1273 5.70229C19.0942 5.24031 18.9202 4.79283 18.6011 4.45723C17.5446 3.34475 15.5164 3.75079 15.3259 5.67121L15.2844 20.6927C15.0918 20.9227 14.8307 21.0283 14.5801 20.8129C12.9559 19.1991 11.3421 15.6068 8.52878 17.1834C7.97979 17.492 7.59446 17.9685 7.38316 18.5175C7.05583 19.369 7.19256 20.3364 7.69183 21.1009C9.89607 24.4776 11.7564 28.7266 14.6567 31.4695C15.1912 31.9749 16.4736 32.8057 16.6372 33.4852C16.8278 34.2807 16.6165 35.3289 16.7594 36.1928C16.8547 36.7708 17.5073 37.3447 18.1102 37.3405L29.3095 37.297C30.9502 36.7004 30.3308 34.8628 30.4717 33.5494C30.5566 32.7642 31.6505 31.7056 32.1207 31.0386C33.5957 28.9462 34.1074 27.2267 34.2214 24.6496C34.3084 22.694 34.3705 19.9055 34.2214 17.9851C34.1344 16.883 33.5667 15.6131 32.3382 15.4577C31.4557 15.3458 30.6561 15.9176 30.5318 16.8167C30.4655 17.2994 30.5939 18.4926 29.9952 18.6004C29.6741 18.6584 29.3654 18.4284 29.3178 18.1198C29.0961 16.682 29.641 14.7202 28.255 13.8004C27.2482 13.1312 25.8208 13.6906 25.6551 14.917C25.593 15.381 25.6447 16.102 25.5474 16.6406C25.4707 17.0674 24.8409 17.2455 24.4867 16.6945C24.2795 16.3734 24.3375 14.6829 24.2733 14.1608C23.9791 11.7163 21.0436 11.5837 20.8199 13.8273C20.7784 14.2499 20.795 16.133 20.6334 16.5122Z" fill="white"/>';
  function handSvg(cls) { return '<svg class="h ' + (cls || '') + '" viewBox="0 0 42 42" fill="none" xmlns="http://www.w3.org/2000/svg">' + HAND + '</svg>'; }
  var GICO = {
    tap: handSvg(), drag: handSvg(),
    rot: '<svg class="arc" viewBox="0 0 42 42" fill="none"><path d="M21 3.5a17.5 17.5 0 1 1-15.2 8.8" stroke="white" stroke-width="2" stroke-linecap="round"/><path d="M7.6 16.8L6.6 10.4L1.2 13.6" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' + handSvg(),
    zoom: handSvg('h1') + handSvg('h2')
  };
  /* [text, icon kind] — Ring: rotate, zoom, press-and-drag */
  var GUIDES = {
    pulse: [['그래픽을 끌어서 옮기거나<br>톡 눌러보세요', 'tap']],
    line: [['원하는 구간을 드래그하여<br>인사이트를 확인해보세요', 'drag']],
    ring: [['고리를 드래그하면<br>회전시킬 수 있어요', 'rot'], ['두 손가락으로<br>확대할 수 있어요', 'zoom'], ['꾹 누른채 구간을 드래그하여<br>인사이트를 확인해보세요', 'drag']]
  };
  var guideSeen = {}, guideT = 0, guideMode = null, guideIdx = 0, gEl = $('guide'), gIco = $('guideIco');
  function guideHide() { clearTimeout(guideT); gEl.classList.remove('show'); }
  /* Time Ring cycles its three tips on its own and a touch jumps to the next one; the other views show one tip until the first touch */
  function guideStep(mode, i) {
    if (guideMode !== mode || guideSeen[mode]) return;
    var g = GUIDES[mode][i]; guideIdx = i;
    $('guideTxt').innerHTML = g[0]; gIco.className = 'g-ico k-' + g[1]; gIco.innerHTML = GICO[g[1]];
    gEl.classList.toggle('gp', mode === 'pulse'); gEl.classList.add('show');
    if (GUIDES[mode].length > 1) guideT = setTimeout(guideNext, 3800);
  }
  function guideNext() {
    clearTimeout(guideT); gEl.classList.remove('show'); var mode = guideMode; if (!mode) return;
    if (guideIdx + 1 < GUIDES[mode].length) guideT = setTimeout(function () { guideStep(mode, guideIdx + 1); }, 420); else guideSeen[mode] = true;
  }
  function guideEnter(mode) {
    guideHide(); guideMode = mode; if (guideSeen[mode]) return;
    guideT = setTimeout(function () { if ($('themeScr').classList.contains('show') || $('detail').classList.contains('show')) return; guideStep(mode, 0); }, 900);
  }
  window.addEventListener('pointerdown', function (e) {
    if (!guideMode || !gEl.classList.contains('show')) return;
    if (e.target.closest && e.target.closest('.seg')) return;   // switching the view isn't a touch on the tip
    if (GUIDES[guideMode].length > 1) guideNext(); else { guideSeen[guideMode] = true; guideHide(); }
  }, true);
  setTimeout(function () { guideEnter(pulseOn ? 'pulse' : UI.mode); }, 1200);
  function setPulse(on) {
    pulseOn = on; document.body.classList.toggle('pulse', on);
    ['mPulse', 'mLine', 'mRing'].forEach(function (id) { $(id).setAttribute('aria-pressed', 'false'); });
    if (on) { clearSel(); $('mPulse').setAttribute('aria-pressed', 'true'); pCur = -1; pulseText(); clearInterval(pTick); pTick = setInterval(pulseText, 1000); cancelAnimationFrame(pRaf); pRaf = requestAnimationFrame(pulseGfx); }
    else { clearInterval(pTick); cancelAnimationFrame(pRaf); }
    if (on) guideEnter('pulse');
  }
  $('mPulse').addEventListener('click', function () { setPulse(true); });
  /* ---------- Recover popups: a question, then a result. Content follows the weakest variable right now ---------- */
  var NAVER = '<img alt="" decoding="async" src="data:image/webp;base64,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">';
  var KAKAO = '<img alt="" decoding="async" src="data:image/webp;base64,UklGRjgNAABXRUJQVlA4WAoAAAAQAAAAdwAAdwAAQUxQSCoDAAABoG3bkmHbmpFR17bNj7Bt27Zt27ZtfoGebNv2XRkR83gp4/G2GxETgAGLFgBlxQ2PvObR58bw2ecevvqodZcTAEUFIywKYNGdb3nlD471by/fuP1CAFRGRRSYc9fHfyfJcDMfSzMPkvzlse3nAFRGQoGFz/yUpJkHxzrcjOQnxy8C6PBKwTynfUOaBZsYZuTXJ86JUoakwO6fkdXZUK/kh9sDOhTFMk+SNdjYMPKhxdANTgq2+p4WbLAbv9wIKgMSwcmksdGVPA4iAymit9GDzfbgDSplAEWmf4A12PCovEtE+hLVB1nZ+B7vLip9iOJOVja/x+ugfXQ4lT22PyqPhk6TYlPWSIBRY23oNBRZ7Ad3pujx5QKlTE3xDI1JGu+FTkWxMyvTNG4FnYKUOb8Oz8Pjg5mLTFZwJo2JGo+HAihY/LeITDx+XEAE6HAGK1OtPBodRGb7NDwXj3dnEumwPY3JOjeCFjwZ6dS4H4qFf2dkE/x5fmAHGtN1bgrczJpPjcsx4+v0fIwv6XJ/MPIJ/rjYBgwmHLHSUfSMnPtcRcvIeP6jWd35LD2nh/7333/oPUzL6bZrsjrvKHpGwb02YKTkKy/zOyOf4HcLT/8qPR/j84IbWPOpcQmwDS0f58bAAr8ysgl+NycUj0fNpsad0A5b0bNxrg8Vmemj8Fw83pxBBB1OpeViPAIdIDL/D+GZeHw5hwgAxam0TIxHQgFAymyfhOfhfGOmIpNBsQ0tD+PGUExZ8Qgti8pboJhqKQt8FZ6D88N5i0wNivVZI4Owf1eCYloVR7NG+6LyAHSYdsV17LWvx/PQoU/Rcjd7rau8HSr9QKTcRYuWhfGWUgT9F9HrGN4uD54HEQxSBMcEa6sq68EogsGKYv3P6N4id76/BlQw8A6LPkhatMaNvGNedBimAlu+Q5q3xI18YxNAMdxSMOtRn5Bu0YaoTn58wEwogqErMPdx75F08xiv8Ook3zxoLkAxitIBM2/24E8kGW7j6h4k+c3dm8wIqGBERQHMu8llL/7Isf7m+Ys2mhOACkZYtADAEqvtc96dD43lbefsufIiAKAqGDBWUDgg6AkAANArAJ0BKngAeAA+KRKHQiGhC+VqLgwBQloAMuiOP7X2HGBeafiL+w3+G6MbWXtn+wX9+zHviT+j/jr/W///8ZP6N+MHyA8wD9Cf7B/Vf2s/ov//72PmA/oP9d/w/+h94T/QeqL0AP5Z/OPVd/yPsLegB/M/6z6sH+P/13+M+CD9jv+B/ivgJ/mH9Q/1P5ydwB6AHqP9bv6h26/4Lldj5uJMce4VfQDSQaAHh4/8nlZ+mP/P7hH8s/rv/L7HPoj/p6FA+XdmQXK7/P7ixR8RbDxc064I1fUZz9HuROPBiU+MQjkPM6fAmyAXIBQd7pDn2iMbtVNp0OjqswfMc+yhUUa1zkidlyszaJ6OyZmzlbviK/ObvjXt4J9ZxBchQDxsrfz51mN7wtoBQNgFy1qYmKxUXY/5lSK81Nw8KUOxDtm0OzulJRrNB7TgTHwRj/L86CVWJaV9DkHvqG/zSYkGS26WuXBn7jAAAP7/4Yrv/zxWy7AI///mJKt5E83N9zQmU8tBv+LLj0aEM2zKcuT/QLdXHjIERgWVr2KSAoBjOU1/3IuOaWxwt+Smrc7tIXr5UffSh6Ttu2q1PoxBDqoWiLzQ0yMU11EJcuTyz7O/fGz2DZSnNw3iU8TLEOHJGfwsIWkmq4C8JW65D/mmYRIsjJ4IKIQZW0fUlytCIvk/+xvaiyPy/nBA44g8NchJzLNWiR8MqTC1fMYHipieO0Db/t3TGkWZCxz5+/1jGzVcm4vCl5SJJCYY5G8+LWC80Pf2q9pN+0xh3Uat2bZrBvAdbdr/o9L5SR4lHsT49n+X8v/9ls0CaUgrT1Nkd5qO1i+cHfkAT6NmO37Z9iMSsK9kZSHMxCaw2y3pej3tPFNcHo9AgsBmHZSf/Br+pUtZz+N8gfkjhKkbufUV4zcOxXnNgcqc5i+QA1LTeRPJBZIf8K1tm8AowlfmAR/59Yo9TeTa4eyNM5nTE+EGwABW6SbX3Dnpbg0nckw/8zFAJnVtx8lnx2nBcOD8rbSdJqwUKzobspbG+3etmn7+J+Vqf0Y4LeoRg2/uWXA/zuTap5Se1VBWwZ0GalbGzVcWw/MfIs99AcXuFdkqGwOQOjWDmR+jBDGF9jvrxrqI3hPPU/u4ZUf9Vp019S6ACBFCS2dpJFvSIFswfUAG04Af7KGczsv0WaCv57GjG8rX/H7bebM7Uwj254L7ldPlg2WRN9dCwt66EeR0uL5IMJhztdcgCSbpl9qI8+irPWbSUpxAQrEwAingFmNOPMeZoLiQCp9L1CODIFGhhy3xROgVVN6aH/d+RuxADrxasVT5oQakC5LMGA5KwsQb41OZTN2RFyWE9wPfT9df/dqm51GjSm/rtxRFoPN7vFaRlqoHhIegkR8LaLbcIKdk2KDDJtnpazapIhc77tLJ0chC2zZeBZGJbKrcv8YuLiHsKSh0hKqeAgnMBPETiYA5K3BdZ+paKEIt6SUCrMaFijCldL70Im4MVcR4BwQjEN1v604udB6rfrBqTf1t8OU2zwCXO5MNZ0K8NHEj5X/i7B57dP1wW6xl2aZVelMNr9HlsM/FVbj6U89l1QfSuUN8Buz019St5Cp/mJnSDey+aq/CtIhugmSs+RJx3zw4aXYneT8s2nK7d+agpgHNNCs1JkxPTWSuFxdRzNxYug1tLDD56QRSB94y9L0BSuqD8S9QTagzQZqy2UOLZpadLdd38JRuS1n2OphIoizAh4ABSyIxYaDhOVmoM005q31257F3CbEXkyIyJ2wMXMn1N68PtAfiskLVtKg2KPd7N+Lznjpb5jdddHTCNRo4f9iPC1ePe/aGklQuhq3HR426ZbTAQybE5HGiObg+gjus9YJy2XO/5hyEl9rwjyuL+8Wq5UFhJCoiJu12cqJD8a8zYegT/Qfsq7vdvHuKIOUGsuZ80VMsqKB3HVHVhZoEJCgS7q2p38A57LnP02iBq8Uh1ECOBtqV8N8QhYbahsOEC1vQgsu2ifj2hDOSq/au9J9gqQ8FC5MrTo86tl8s+I4CEUz2xA/IT3GQtj7Iv0LV+mXITtk2uxhBiUb1jxUXT495m0iwkboq8Kki8VPrbxBz4gBWJaGwrSMBXEB1Ubgs1Z5tWORmY0e4bGJGC9UPDz25D/TfQ0y1G45ii8P3+VLEv+7ZnQcSBC6rlJhAM/2gwOK4Tlq/2w9NZUQebt+m/eb6UsAFFaYk7KFJY+aodHa6hK2xjvTq+6z/NaebHugzyzzPDhaIdW8A/qMonqBM9XW2N5N5bcnBDtVK48x9uuXVUntF8iCrh8g4137UwYWRB13As4r4knRTqchPbkRkKLpoEFlCHvnQnzr9R5CQUd/76UvApR0HDV1tj+HbvppKQGc59vr4+3QQ+6US/C4eLg4o10hcil05evJeORXHPIOZRF4lfLZouoB1jIuMWFrUwhVUXvYCkVmxOgeBvlx4woOtgY5lizzdkXZqChPlO932nWBCFOwf3gywvzTidtgaJWy90XG51UIQo5atzjWMnLU4RdnORlYHt5xz86Ubko2bLG77WWk4Zsl3+235zQ2qCaGpUXOw4D3VhwREH4/2HGvPIKSWngGemJRd1NMfGSM4otfsm3pCa6vF9e5KA3+wrWkICJDXAX9I2CHJpm9sclePdmhuH6CWJLAzw//974vW5JyZ3GEMw0a1KQ3Z9hhiCgAVvldOwPHGY8fhd6Gp9NPmiD/qOVdlKfgyc9RAXfTwZlmC/ACvs4O91bi+HXdfJyneZZO24SwBTJD0YOtzPmRp94AhoKTYMeUobn8uZuJUVlcyMLc9IBzpPpJisgjkUpVuTfvh5mwv+PS3BJ2SIcoEkCGjpkAPpwy4CB5MErpPvSqjgBImuSMkEqYyE8NNOue0ih5neqAMtdNaWrR1bH805/WmGJ/qEX7oP/hbRfWOFLr//5wqsI8qpjl/kPXdMer0GkALpcXNhv8EodqU/i+if9k+9AH8QPO5fkLfehKdBquMDClZ8+aV/01DqeyoKboyXFWgjzvRJD/lS3hyMeEyJPWg48LlcvHDTef2Ja8floPt1jndTrhaoH2q4Nd/38u8nSxJXlrdWt0LcPpJjBtPT+wfeTXYCMraxe//4KUruMGUEb+a4+0d/diKuX9YVOqhR+eQ4YHpTzV3dru/HW5uP0tUXpWfjvHYWERQAvtNL3EB8hH4EzKVLuwIWM4yPmrD8tjyb9TSn1Jb8+mfDirIFsq9Urp8ipJ1lMv70bJkQbhKWrSZGtmYkCHDM+1XZd5BlEEGw7xyTwvKrZWmn0S/53RvEizTYEsjfeA6/E+L+XR51LH5BAixHzFDA2ePZwRlRZa9Go95NNiUhp49kTSNh3GOnBbWBIogXRSq68RxT///fEjAAAA=">';
  function RM(a, b, c, d, q, x) { return { t: 'map', p: [[a, b], [c, d]], q: q, x: x }; }
  function RR(h, d, b, m) { return { t: 'rec', h: h, d: d, b: b, m: m }; }
  var RCV = [
    { q: '오늘 이 시간, 무엇부터 해보고 싶나요?', o: ['하고 싶었던 걸 해보고 싶어요', '천천히 정리하고 싶어요', '누군가와 함께 보내고 싶어요'], r: [
      RR('하고 싶은 일을 먼저 골라볌까요?', '작은 일 하나라도 내 순서로 정해보면 시간의 주도권이 돌아와요.', '지금 시작하기'),
      RR('천천히 정리하는 시간도 좋아요', '해야 할 일 말고, 눈에 띄는 것 하나만 정리해봐요.', '지금 시작하기'),
      RM('좋아요!', '함께하는 시간도 내가 고른 시간이에요.', '같이 가기 좋은 곳을', '가까운 곳에서 추천해줄게요.', '맛집')] },
    { q: '지금 할 수 있는 일이 어떻게 느께지나요?', o: ['선택지가 너무 적어요', '뭘 골라야 할지 막막해요', '하고 싶은 게 딱히 없어요'], r: [
      RM('그럴 땐 새로운 선택지가 필요해요.', '', '최근 본 콘텐츠를 바탕으로', '가볼 만한 곳을 추천해줄게요.', '가볼만한곳'),
      RR('작게 시작해도 괜찮아요', '10분짜리 일 하나만 골라보면 다음 선택이 쉽워져요.', '지금 고르기'),
      RM('하고 싶은 게 없을 땐,', '구경하는 것부터 시작해봐요.', '최근 본 콘텐츠를 바탕으로', '가볼 만한 곳을 추천해줄게요.', '전시')] },
    { q: '오늘 이 시간을 비워둔 이유는 무엇인가요?', o: ['일 없이 쉬고 싶었어요.', '누구의 방해도 없이 혼자 있고 싶었어요.', '일 외에 문화 생활을 즐겨보고 싶었어요.'], r: [
      RM('좋아요!', '쉬는 것도 오늘을 보내는 하나의 목적이에요.', '잠시 생각을 비울 수 있도록,', '최근 본 콘텐츠를 바탕으로 외부 활동을 추천해줄게요.', '산책로'),
      RR('방해금지 모드를 켜드릴게요', '다른 업무 알림이 이 시간을 차지하지 않도록,<br>알림을 잠시 꺼둘게요.', '방해금지 모드 켜기', null),
      RM('좋아요! 오늘은 휴일인만큼 새롭게 즐겨봐요.', '최근 본 콘텐츠를 바탕으로 가볼 만한 전시를 추천해줄게요.', '', '', '전시', { u: 'https://search.naver.com/search.naver?sm=tab_hty.top&where=nexearch&ssc=tab.nx.all&query=%EC%A0%84%EC%8B%9C%ED%9A%8C&oquery=%EC%B5%9C%EA%B7%BC+%EC%A0%84%EC%8B%9C&tqi=jxA1JsqV13bjOkMauwK-505969&ackey=3tnezwxd', l: '네이버에서 전시회 보기' })] },
    { q: '지금 일을 하지 않으면 어떤 느낌이 드나요?', o: ['시간을 낙비하는 것 같아요.', '다른 사람에 비해 뒤쳐지는 것 같아요.', '할 일을 잊은 것 같아 마음이 불편해요.'], r: [
      RR('쉬는 것도 하나의 할 일이에요', '아무것도 하지 않는 시간이 다음 시간을 채워줘요. 10분만 온전히 쉴어봐요.', '10분 쉼기'),
      RR('비교는 잠시 내려놓아도 괜찮아요', '지금 시간은 나의 속도로 보내는 시간이에요.', '지금 회복하기'),
      RR('할 일은 잠시 적어두고 와요', '머릿속 할 일을 한 줄로 적어두면 마음이 한결 가벼워져요.', '적어두고 쉼기')] },
    { q: '지금 가장 신경 쓰이는 건 무엇인가요?', o: ['확인하지 못한 메시지', '곧 있을 약속이나 일정', '그냥 마음이 어수선해요'], r: [
      RR('잠시 방해 금지를 켜볼까요?', '30분만 알림을 꺼두고, 돌아와서 한 번에 확인해봐요.', '방해 금지 켜기'),
      RR('일정은 이미 정리되어 있어요', '시간이 되면 알려줄게요. 그때까지는 이 시간에만 집중해봐요.', '지금 회복하기'),
      RM('어수선할 땐 몸을 먼저 움직여봐요.', '', '가까운 산책길을', '추천해줄게요.', '산책로')] }
  ];
  var rcvEl = $('rcv'), rcvScrim = $('scrim3'), rcvK = 0;
  var rcvTimer = 0;
  function rcvShow(cls, html) { clearTimeout(rcvTimer); rcvEl.className = 'rcv ' + cls; rcvEl.innerHTML = html; void rcvEl.offsetWidth; rcvEl.classList.add('show'); rcvScrim.classList.add('show'); }
  var GL = { hold: 1.1, delay: 0.4 };  /* CTA blue glow: how long it stays lit, and the pause before the button's action runs */
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('.pcta, .rcv .rcta, .pop .go, .dbar .rb, .rec .done, #thDone'); if (!b) return; b.classList.add('lit'); setTimeout(function () { b.classList.remove('lit'); }, GL.hold * 1000); }, true);
  function rcvClose() { rcvEl.classList.remove('show'); rcvScrim.classList.remove('show'); }
  function rcvResult(i) {
    var R = RCV[rcvK].r[i];
    if (R.t === 'map') {
      rcvShow('map', '<div class=\'msg\'>' + R.p.filter(function (l) { return l[0]; }).map(function (l) { return '<p>' + l[0] + (l[1] ? '<br>' + l[1] : '') + '</p>'; }).join('') + '</div><a class=\'rcta\' href=\'' + (R.x ? R.x.u : 'https://map.kakao.com/link/search/' + encodeURIComponent(R.q)) + '\' target=\'_blank\' rel=\'noopener\'>' + (R.x ? NAVER + R.x.l : KAKAO + '카카오맵으로 이동하기') + '</a>');
      rcvEl.querySelector('.rcta').addEventListener('click', function () { setTimeout(rcvClose, GL.delay * 1000 + 380); });
    } else {
      rcvShow('rec', '<div class=\'txt\'><h2>' + R.h + '</h2><p>' + R.d + '</p></div><button type=\'button\' class=\'rcta\'>' + R.b + '</button>');
      rcvEl.querySelector('.rcta').addEventListener('click', function () { setTimeout(function () { rcvClose(); if (R.m !== null) toast(R.m || '좋아요, 지금부터 천천히 회복해봐요'); }, GL.delay * 1000); });
    }
  }
  var GMAIL = '<img alt="" decoding="async" src="data:image/webp;base64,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">';
  var SLACK = '<img alt="" decoding="async" src="data:image/webp;base64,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">';
  var GCAL = '<img alt="" decoding="async" src="data:image/webp;base64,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">';
  /* first step: say which data the guess is based on */
  function rcvOpen() {
    rcvShow('q intro', '<h2 class=\'intro\'><span>오늘은 <span class=\'src\'>' + GCAL + '구글 캘린더</span>에<br>등록된 일정이 없는 쉬는 날이에요.</span><span>그런데 계속 <span class=\'src\'>' + GMAIL + '구글메일</span>과 <span class=\'src\'>' + SLACK + '슬랙</span>을 열어보고 있네요.<br>혹시 지금 해야만 하는 일이 있나요?</span></h2><div class=\'opts\'><button type=\'button\' class=\'opt\'>네, 새로운 업무가 생겼어요.</button><button type=\'button\' class=\'opt\'>아니요, 해야할 일은 없어요.</button></div>');
    Array.prototype.forEach.call(rcvEl.querySelectorAll('.opt'), function (b, i) { b.addEventListener('click', i === 0 ? rcvWork : rcvAsk); });
  }
  /* "새로운 업무가 생겼어요": no recovery questions, offer a focus mode instead */
  function rcvWork() {
    rcvShow('rec', '<div class=\'txt\'><h2>일에 집중할 수 있는 모드를 만들어줄게요</h2><p>알림은 잠시 줄이고,<br>지금 해야 할 일에만 몰입할 수 있도록 도와줄게요.</p></div><button type=\'button\' class=\'rcta\'>집중 모드 켜기</button>');
    rcvEl.querySelector('.rcta').addEventListener('click', function () { setTimeout(rcvClose, GL.delay * 1000); });
  }
  function rcvAsk() {
    var lo = 2; /* fixed to the "잠시 쉬는 시간" question set */
    rcvK = lo; var D = RCV[lo];
    rcvShow('q', '<h2>' + D.q + '</h2><div class=\'opts\'>' + D.o.map(function (t, i) { return '<button type=\'button\' class=\'opt\' data-i=\'' + i + '\'>' + t + '</button>'; }).join('') + '</div>');
    Array.prototype.forEach.call(rcvEl.querySelectorAll('.opt'), function (b) { b.addEventListener('click', function () { rcvResult(+b.getAttribute('data-i')); }); });
  }
  rcvScrim.addEventListener('click', rcvClose);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') rcvClose(); });
  $('pCta').addEventListener('click', function () { setTimeout(rcvOpen, GL.delay * 1000); });

  applyPreset('metaball', true);
  refreshDate(false); UI.seedPrev = UI.seed;
  if (!initGL()) { $('nogl').hidden = false; cv.style.display = 'none'; return; }
  resize();
  requestAnimationFrame(frame);
})();
