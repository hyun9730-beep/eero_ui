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
  const gl=canvas.getContext('webgl2',{antialias:false,alpha:true,premultipliedAlpha:true,preserveDrawingBuffer:true});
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
  DGEO=mk(256,60); DGEO.lo=mk(64,16);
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
  const gl=canvas.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:true,preserveDrawingBuffer:true});
  if(!gl) return null;
  let prog; try{ prog=compileProgram(gl,DROP_VS,DROP_FS); }catch(e){ console.error(e); return null; }
  gl.useProgram(prog);
  const geosAll=[buildDropGeos(),buildDropGeos().lo];
  const bufsAll=geosAll.map(geos=>geos.map(g=>{
    const mk=(data,target)=>{ const b=gl.createBuffer(); gl.bindBuffer(target,b); gl.bufferData(target,data,gl.STATIC_DRAW); return b; };
    return { pos:mk(g.pos,gl.ARRAY_BUFFER), nor:mk(g.nor,gl.ARRAY_BUFFER), col:mk(g.col,gl.ARRAY_BUFFER), idx:mk(g.idx,gl.ELEMENT_ARRAY_BUFFER), n:g.idx.length, mid:g.mid };
  }));
  const bufs=bufsAll[0], bufsLo=bufsAll[1];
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
      const b=(p.lod?bufsLo:bufs)[p.k], f=('fx' in p)?p.fx:(fx&&fx[p.k]), pose=dropPose(p,t,view,f);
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
function dropRadius(k){ return buildDropGeos()[k].maxR; }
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
          parts3.push({ k: it.k, x: it.x * dpr, y: it.y * dpr, r: it.r * dpr / DR[it.k], q: 0, lod: it.r * dpr < 36, fx: shFX[key3] || null, key: key3, ph: (key3 * 0.37) % 6.283, dim: it.d }); continue; }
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
  var LOGO = {"gm": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAYAAADimHc4AAATJElEQVR42u1dfZRdVXX/7fNx35sPMgn5IFQQQbQFioIB60fDEBJCYMAC9QWwq0JsRRFdItRWVrt8vHbhx6JWxSUiS0i1Fui8KB9CMhASMoSyLBIRW8HatAqCYGI+5+O9d885e/eP+97kzcybmTefyYS319rrvnvPvTPv7n32/u2zz9nnAQ1qUIMa1KAGNahBDWrQjBONdYNAaOgjBEhDdLVkBRoqGaIJyEog9Hg2ayQrqmZ7plNLplM3RJ4IXTqhpRM15SECXWaq7w8OEewj597QImu+ulDWfHXhvj//3HwAZtA/z2bV61b4WQx690wG0f4HWxfIE1goz2DB2rVIV7d31lASDRU+5VeHV294pOWIUk9Ge3cpFXvenpJwJMQTc8mVhF9WkXlak7rb3nXdpurnXlfC74Sm1QgA0Pfo3PdZEy5zBb8kZfhoioKGYXZGdnCb/nGctvlnXyzct2wZvAg0EcIwBUg2qyiX49InHlitffHzWpkTwB7wBcCXAHaAeAAMKAGCg0PoKiD+ZNu/5H7xeHvWLOvO+deT8OP1i89Uzn1FR+E9sAGAB4gBE4CIgZQALRqIDILWz7kmc33Twn2bq5VAAiFk8oryq0O49nufVyKfgSsCwXkQCBwI4gjswOKA4EXghHxMKrKKOd7D1n7Ifvuz90t7u0F3dzhcQVoEhNVQlEcodf7eVRG7b8CENLMPiBiIAkEzwQbAMmBFoLUorYE5WnPacNDquujovV+rKEENCP+adX+vlPoMij0ewTOIDEAaBAUQAUQKRERQCqRJKRXiQlDezdOlwn3x5X/zKeru9oDgcMQFyUIRQSiP4NYe84WoKGulIGkuSiAiTQRNgCICDXByrqGgUURQfQIb4db4t/OuIUIQgSYAKFy/4bx0qa8LhV4HghmEDeIT98MeEAepuKLyNeZYiJ2oyCiWcLu+90sfA5FIJqMpnw+Hk8t59TtHtSzoS33LpPjyUIwDpVlRKlC59wM2AIYxYAFGAKNBRgNWA1ozrBJOE3ybPSPVuvMnSrL/FZm+PbfAxwCJqmdscADCBaqsby4VvBL5qF/98Yf3r7lxIeXzQdqz5jDo+YZWI/R/84Q3LtzV9LgJuDz0BE+KNNE4ZJUgrkIAlIbWu90tIiBVeO2Fiw2pU+FKDNCEYnsCCEQmlPq9Zjm/Zf/u7v2XXXMSdee8tLeb2Sv8dkM5+Pjmt7432oUndcCZoZ89Ecwkhr4a+0VIcM7+V+a9W2n4KwAIJjJiG9IBiJQJruSV9yc1Fwtb3aVXXUDd3V4yGS0YZ285yGArmYymXLcv3XTyFdrTY9rh2FDkUC38SUQarCIoHfMVKrj+0xA8QaCmYlxIRCYEH3Rw843zDxYu/sBHKZ8PyGYpOwvA+QDY5kP86bd9NirK3VQM6RCEiUhPWQrIA4ZwpmmCOgbsAaI68kK1rsjwsTlBh8BMElQa9A130fvfSrnc9cmg7dAF56TX54NkM5Hbu/0OC39lKAVGCkQENaU5uFhgGCepJNycwnweVdwRKSGAXeyNyKfijvd9b3cm05aA86GHC5JtN5TPh97rlh4dXt3+mGW50vc5DyJFU+0+CQQGFNEcBXZ1Bz405hUaDs6ACXHJW+ZL23p6tuztWH4CdXcfUuAs7e2Gct2+dNW73pHeV9yqmZb6ovNEZGh6EngAGDu5CUp8Tzn4kQlkraVexRnvvFfMp7XG8qS7YOWyQ0EJgjLYdnf74pVL/9Q47tYuvNnHPlAdnoEmjpQQBPyCF0FJ/68BNZYCZGLyl0F5ceO9DzqEo5Vzj/R3LP/gwYyQKqN1yudDMfPev4qKbh05bnWBpxJsR1YeCZ4Nx0DJ/p8DoQhMBGNovP+UtBdmeG+bYv62W3XO5yifDwTITKYvErDN8U3ZLLlL2r+ZEtwSYs9BRBSRmmarAyFgF8/Bv7vjoVDaCd7/PGCaAQlT5eBGVBARKQbEOxeM4Ea3cvndcuGFzZTLsWQyekb8fT4fei45d9Hf/mjLBsN8tY+dBxGNe2Q7AQrQICri3+K343fcDAWdhvzuh5DiDkA3AcKTMIG6MYGISPs49kb4Co77N/f/ycpjpztCkvZ2Q93dfv+qVSc39YduK1jpnfMEMhOJdMY7EPOiYagP2/zxuL90Co5APxSgAPHgV34A8T2ATo9TCRP/hgQy3juvhP8o6vdb+89b/u5pAucDYHv+ygubfWmrDuEPfEiEPxNuz4uCUf14ISxGrncFjHgEFihAAGUBtw/8UiektKPsjrjOgdgoRkF1hcTGOx80++NSzJv7O865fCrBWbJZJdksUT4f4lUrrrHePaA5HOlDCDMhfAEQQDCqH0+543DD/g4UWUNJgJMK8ooAOgWEAvilPKTnvwHTUocl0BRFBKR9YIb36aZY7onPW/53lM8HNUlwrszyUS7H7rwVt1rm29h78iIzEulUEmyailgXn46/7u2AY4KGgxOARUB+2VIZLFAGuARasBRq/jsB3wtwDHAYPh8wMC/gIHJgzqBybXB75RmXKLx2bxGIiIki5RWtfe6Nez9yxh3b3ETSFxV/Lx0d84Iv3qVFLg4u9gLSVF5bA8O12TKQSvL7lCrn+lPlacaqz5QKyXmN+QC2Am0CYAlfkrNxrz8N86hQHoIl/16Gx57lS6oJsrMb/NqjANnyQI1rpg0nB0s109rkXewN85q3/7JtY+8l5x09XnCuCL9w0coT2fVv0cwXexd7TBBsxx/pKGgE9CKF6/z78F13GuaiF14AX+75QQQsNTOg5QSbaYXs/SnCKw9A2AMqgowXnCeW4KYEF5w34PZ0r3uidMG5p9ULzhXhu47zVtii26pY3ub9zIFtgIJBjBcxD2vk/ejm4zAPvSiJghcZxiP7V2HAtAKFV8Cv3A9xe0FDIySqIT6ZGohIIiTvNYcTjXNPuI5zLxkNnKvTCqWVK9YYF2/QISz23ocZFb4U8EM6Fh9U78d2mYs50o+iUE3hexlr+CshCUt9L/g36yGFl4dESNNrzQQyPoRAgY/QJff9eNXyT1WwoBqcJZtVhCSHH1at+GIk4a7gvPY8vWkFqToyCEb60WlPxdXRRegVjSYpoSAKQTACSx1Ta8IJDgiDd2wBzT0d1HoC4PvGxgCZoghJRFQIYpX6p3D+irfQ+o3Xgog7MxmdAUC5XPhtpr113n79LSVymXcugEjRNKcVKoCqIQCXcEv6Pbg99Q7M5SIUBKUK1NIoUfvgKKiOkJOLoNYTQXNOBrhYjpB8OQoaGgkd+FxPFDRGbxOCBG0jE0g29FPqyjldXTsBYPelFxzX1ldcp1jO8C5JI9f1OpOKggJCGrCmiEIkuGH+Uvwg/WYs4n4EEKQc6QxyEjVe24zb4FQa0vu/gO8FtZ1ajpDc4BeTGp8nv4ybADLexd4Ye36zirsLHR0X6hDmq77iOhX4jT74+oQ/FSNb0oh8Ab9OpfGxBWfj2WghFoY+lAaMTuryAmZCnk+lk9xReBpoOwVEEcYzsTNpXHAuGGNOEtfztABpTdTiQwgzJnwoRK4P21qOxIePXoqdugnzQj8KpKqsmwblP2trY8LLKzgJS30fsPvHwJzfB8wRQOibkXQyEWnvPRul5kME0w22gwJ0IkSuH+sWH4dPH/tOMIDWUEKBFEhGAkAZ8S+ayc0nGUAYsu9nQOubQNF8sO+XxANOrzkQkfKSdLeZAFshMLGQdiX60vEn4+Zj/hBzvIMFowiaEK5N0AUNVUJ5MV3vLyHpAkzTUQQfEESYADXN5T0zMpPGAjZEyhngmre8A/+6+HgscEUIgBIoyfgM4B1VuZ3BU4LlZEv5mydhhZmyKWayoks7qCj+5zp91JGWeFGIQyBgVlfSCIs3TdrAx79aferp1PWGNxy3qLdPHClKireGgq2MEJLL0KwXMDWLsSq9kYOKUiiUdv+wx7Sew8r8n46slqSoYJYuRxevm41hwnNopmU/OOLIFxdwjAIgHkk+J5RHtWHIKDdUMw++t7pdTfWaPk22bf73vvKzYrppaVBqq7YpIxAvs6vuS0QQTIs1jnCfWtzaTje++KsFzrUWyqNYX8VcvsZVXN3ukRxDjXY19V+eg2SzquXer/9G2xNWOK3+WUdpAxGWWVC4IQKGAKbJaNb05ejm5y+lj2zbJ1mofkKoTiOEGj0/EaxU3XPgONxCpgkkKZdjufpqi3zORfffs6ak6CZjrVIAiUzVfOd09HwJRkFRpMSBrtFf+On1nZmMFgFRDgyOwBKBxZaPtdiOcRx87/RFKXv2cGUJSPrBdblYqSvEmJJRWonIIbc2lFmC0VoHq3ZJZDqiW5+9XbLtJpPPM6kyZEo05TzdYaJUJlNSDz94b2ztiqDVS8aYQwqcRcTblNFs1PNem6X2th91JbUB3b46wS5iIRwNYtQ4xyjn1c+Ap1kBA4ooT6Y0P/TQk3GklgalnjHWGpGDq4QEbCWYlDVBUZeaw2el7/yPFyprRYeHpCmIpACJBpirPqPKvYx0Xv0MywwpYLASHntJL9Jne6XuManIiEg4GODMgJCImFSkmdRt+p6nLqCv/2hXZVKntsYsZIgfr3Uuo5xXPyMzqYABJWSzir67sc92bfqAV/RFE1lNiRuYMXBmETYAkTXKEV2v81uvBSgpzhhl8p8lgrAtC9UeYB7CYsvKOsAYcg/K98x4xQrlclzZ4sBu2PSZotYfgjHBKDUj4MwiwSqtxJgeZ80l0X3dX64siaQceHSsSIQ/4E4qPn6IiwEnvbu6XSQCUG7HDIHwqOCcy7G0t5umDY+tlVRqFWv9mtHTC84C8dZaHYz6H2/MWekHNt8vS5bYygLhsdMSEURSBwB1tAiHa3yuPpb5oNZsVXDBPtS1KSZeGhT91BhrBOynHGwh3hhrAtETu0zTWan1G38i7e2Gtm1z9c4GDghf7OwIQ+tWQiajmx7t3t4bNZ8diB4wNjVl4Fy12MuwUnfqN5244qj1618bFWxHJDu8l3ONcx6hXYafHxJVi5TPB8lm1dyHH95jHt18MSv9VRNZDREIwJMBWwWQsVaVQJ/Vj2z6S9xxRxIITKBQkCsuSEYX6gBjhPYqxRwyZaOUy3EWUJLNKt218Tqn5FplrRiiCYGziASrtRJrirGNLks/sukfDoBtjieWmrbDe7mMLeTRrOGQqtvNAYxcTiST0VHXltu4OXVR0HqP0Xpc4Jz4e6ODUr+KDZan1j/SWSnMmMxOLoJZloqYTPrimSVLrH2ga723+r2s1QsJOI+tBIF4YyMTiJ4u6dTS5vWPP1VZrjh5NLe1XdDhpIAKnbFtm5P2dpNe/9gLfW2pdgdsNDaqzC3IiGmFKDJOcLdOtSxr6ep6eWJgO5ILSg3LBU2WD+mtAyoR0px8186b33PWqljRN41NGQKEy1FSJcSkBGy1F3w+2rj5z+ihh/onCrYjfh+2UBJNKR/yO5kkERIUcjkh4KPxymXbjdG3aAAIZSzVxjAQB6M+bDds+o5ks8n9EwTbkYNQC7AGkkTGoLnf4St/hi+JG/6EYFbsbFVJEUgmo6NHH//HktLLnKIuB7wWE15xRN8vavXHZsOm71RKUKdj2zTDBlYsjJgqtjBioctsBnise8rXgVmzw6wgnw/lapktALY8v3z5/JL34fRNm/fOxEYgWjQUW8ggC5ikUjHLiMpKwMknC+VyuyqCL59PazLPsAFVspsYui+GDKsPG96JZFA7zUYFVJSAqoXfM7X9jWELxeb1bQGj1ONMOykx0GwhYsrldaMvvB15mTgdHgqYaTJsodkkEyoNC5h5smKgxYLFYNim8g0FTD9pMdBsQA0MOFguSEOzATcUcJAsgJOBFYvGVC0qbChgPMISA8MWgS2mqiakoQDUX59o2MCIBokBNSxghn9pRyoWAIBNwwIOjgWosgIaLuigWACYQAKQEMbaXk7qKNqVhgLGZwGMAxUuNEWbxTQUML7qmQGessgqiOyzitpY6rKa0X9fJekldNgrYPIbkQhpkHB4WXmlniNSwiLS6ONjK4DlwLEWj9Y20M5g0gCUe1KR1bdDKVIkLNO+UeXsJi7v3iMysOB0GHO1mxrShqRdBBBmgWqR21RT1+P3log6dZQ2JBLLoNUG9TMBAQClteoBAOzYcdi4omyWFQAoZfYIgYVVYIbISCwJc/U5Q5gRhOHtETDQcutTVzdvNbgpSzvanr9q8b7d1qZSlyAEgHn8+yErFQEEEv42AGDRosPGGp4/JcE1PYfuBGMlNFRdK1aru6ACyEIrDc2B1x77cXX9sU+IpuQHLxLXUVh1zl+Q56uUD6dQUklQVyxLBIEyr4bI3JTa8Njdlf06DzMAIBDJu74Wf8KXcAM7Ox9Sf8Ah4os6zT9Wxt/x9Cdb1lUmFGjQ3GpZES8vP3P+G0qp+od6TYE2/HLnvgu2by9VK/QwhGECSJZc/Uyze8uSVhXX/55B7fP/eePcPYlPE4Uccc1t3SezXfBM7H5+sCnTKRN/x6yooc/TiD9MPAsmyQ+qJcgEf7WhQQ1qUIMa1KAGNahBDTr49P9wYLInKJSO8AAAAABJRU5ErkJggg==", "cal": "data:image/png;base64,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", "st": "data:image/png;base64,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", "sl": "data:image/png;base64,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", "ig": "data:image/png;base64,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", "km": "data:image/png;base64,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", "no": "data:image/png;base64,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", "sh": "data:image/png;base64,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", "kt": "data:image/png;base64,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"};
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
    { t: '쉬는 중에도 성과가 신경 쓰였어요', d: '해야 할 일을 미룰 수는 있었지만 결과에 대한 부담이 따라다녔어요. 쉬는 동안에도 진행 상황을 확인하느라 온전히 비우지 못했을 수 있어요.',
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
    popEl.querySelector('.go').addEventListener('click', function () { if (lastPop) { var lp = lastPop; clearSel(); openDetail({ a: lp.a, b: lp.b, ins: lp.ins, f: lp.f }); } });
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

  function resize() {
    cw = window.innerWidth; ch = window.innerHeight;
    dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(4.2e6 / (cw * ch))));
    cv.width = axisCv.width = $('cvDrop').width = $('cvSh').width = Math.round(cw * dpr); cv.height = axisCv.height = $('cvDrop').height = $('cvSh').height = Math.round(ch * dpr);
    sigR = ''; draw(); dirty = false;
  }
  var last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min((now - last) / 1000, 1 / 20); last = now;
    if (pulseOn || $('detail').classList.contains('show')) return;
    var moving = dt > 0 ? simulate(dt) : false, anim = false;
    if (stepFX(dt)) anim = true;
    if (theme === 'shape' && !reduced && now - lastShDraw > 33) { anim = true; lastShDraw = now; }
    if (UI.mode === 'line') {
      if (!drag && !tdrag && !sdrag) {
        if (Math.abs(vT) > 0.02) { T0 += vT * dt; vT *= Math.pow(0.05, dt); anim = true; }
        else if (UI.flow && !reduced && !sel) { T0 += FLOW_LINE * dt; anim = true; }
      }
    } else if (!drag && !rsel) {
      if (Math.abs(VIEW.vel) > 0.02) { VIEW.spin += VIEW.vel * dt; VIEW.vel *= Math.pow(0.04, dt); anim = true; }
      else if (UI.flow && !reduced) { VIEW.spin += FLOW_RING * dt; anim = true; }
    }
    if (moving || dirty || anim) { draw(); dirty = false; }
  }
  window.addEventListener('resize', resize);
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
  function snapMany(a, hrs, list) {
    var sv = { T0: T0, HOURS: HOURS, on: UI.on.slice(), sel: sel }, dc = $('cvDrop'), outs = [];
    snapBusy = true; seenOK = false; sel = null;
    cw = window.innerWidth; ch = Math.round(window.innerHeight * 0.45); dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
    cv.width = axisCv.width = dc.width = $('cvSh').width = Math.round(cw * dpr); cv.height = axisCv.height = dc.height = $('cvSh').height = Math.round(ch * dpr);
    HOURS = hrs; T0 = a; var savedMode = UI.mode; UI.mode = 'line';
    list.forEach(function (only) {
      UI.on = sv.on.map(function (v, k) { return only === null ? (v && !(snapHide && snapHide[k]) ? v : 0) : (k === only ? 1 : 0); });
      dc.style.display = 'none'; sigR = ''; drawLine();
      var o = document.createElement('canvas'); o.width = cv.width; o.height = cv.height; var c2 = o.getContext('2d');
      if (theme === 'metaball') c2.drawImage(cv, 0, 0); else if (dc.style.display !== 'none') { c2.drawImage($('cvSh'), 0, 0); c2.drawImage(dc, 0, 0); }
      c2.drawImage(axisCv, 0, 0); outs.push(o);
    });
    UI.on = sv.on; UI.mode = savedMode; T0 = sv.T0; HOURS = sv.HOURS; sel = sv.sel; snapBusy = false; seenOK = false;
    resize();
    return outs;
  }
  var LV = { rx: 62, rz: -38 };
  function applyLV() { var st = $('dStack'); if (st) st.style.transform = 'rotateX(' + LV.rx + 'deg) rotateZ(' + LV.rz + 'deg)'; }
  var dView = { tL: 0, HR: 9.39, outs: null };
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
  function paintDetail() {
    if (!dSel) return;
    dView.tL = dSel.a - 0.4925 * dView.HR;
    $('dDate').textContent = D.getFullYear() + '년 ' + (D.getMonth() + 1) + '월 ' + D.getDate() + '일 (' + DOW[D.getDay()] + ')';
    $('dPick').value = D.getFullYear() + '-' + pad2(D.getMonth() + 1) + '-' + pad2(D.getDate());
    var tdN = todayNoon(); $('dPick').max = tdN.getFullYear() + '-' + pad2(tdN.getMonth() + 1) + '-' + pad2(tdN.getDate()); $('dNext').classList.toggle('next-off', D >= tdN);
    snapHide = dHidden; dView.outs = snapMany(dView.tL, dView.HR, [null].concat(PLANE_ORDER)); snapHide = null;
    var sc = $('dStrip'), o0 = dView.outs[0]; sc.width = o0.width; sc.height = o0.height; sc.getContext('2d').drawImage(o0, 0, 0);
    var tL = dView.tL, HR = dView.HR, lab = ''; for (var hh = Math.ceil(tL); hh <= tL + HR; hh++) lab += '<span style="left:' + ((hh - tL) / HR * 100) + '%">' + pad2(((hh % 24) + 24) % 24) + ':00</span>';
    $('dLabels').innerHTML = lab;
    var stack = $('dStack'); stack.innerHTML = '';
    PLANE_ORDER.forEach(function (kk, idx) {
      var pl = document.createElement('div'); pl.className = 'pl'; pl.dataset.k = kk;
      pl.style.cssText = 'background:linear-gradient(135deg,' + VARS[kk].g[1] + '22,' + VARS[kk].g[2] + '14);transform:' + planeZ(idx, true) + ';opacity:' + (dHidden[kk] ? 0 : 1);
      var c = document.createElement('canvas'); c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'; pl.appendChild(c); stack.appendChild(pl);
    });
    applyLV();
    $('dLegend').querySelectorAll('.pill').forEach(function (p, kk) { p.classList.toggle('off', !!dHidden[kk]); p.firstChild.innerHTML = dHidden[kk] ? EYEOFF : EYE; });
    updateSelection();
  }
  /* the part that changes when the selection changes: range label, window box, layers (cropped), insight */
  function updateSelection() {
    if (!dSel || !dView.outs) return;
    var a = Math.min(dSel.a, dSel.b), b = Math.max(dSel.a, dSel.b); if (b - a < 0.25) b = a + 0.25;
    var tL = dView.tL, HR = dView.HR;
    $('dRange').textContent = fmtT(a) + '-' + fmtT(b);
    snapDim = { a: a, b: b }; snapHide = dHidden; var so = snapMany(dView.tL, dView.HR, [null])[0]; snapDim = null; snapHide = null;
    var scv = $('dStrip'); scv.width = so.width; scv.height = so.height; scv.getContext('2d').drawImage(so, 0, 0);
    var win = $('dWin'); win.style.left = ((a - tL) / HR * 100) + '%'; win.style.width = Math.max(0.4, (b - a) / HR * 100) + '%';
    PLANE_ORDER.forEach(function (kk, idx) {
      var o = dView.outs[idx + 1], pl = $('dStack').querySelector('[data-k="' + kk + '"]'); if (!pl) return;
      var sx = Math.max(0, Math.round((a - tL) / HR * o.width)), sw = Math.max(16, Math.round((b - a) / HR * o.width)), sy = Math.round(o.height * 0.18), sh = Math.round(o.height * 0.535);
      sw = Math.min(sw, o.width - sx); if (sw < 4) return;
      var c = pl.firstChild; c.width = sw; c.height = sh; var cx = c.getContext('2d'); cx.clearRect(0, 0, sw, sh); cx.drawImage(o, sx, sy, sw, sh, 0, 0, sw, sh);
      var ar = sw / sh, wp = ar >= 1 ? 100 : 100 * ar, hp = ar >= 1 ? 100 / ar : 100;
      pl.style.width = wp + '%'; pl.style.height = hp + '%'; pl.style.left = ((100 - wp) / 2) + '%'; pl.style.top = ((100 - hp) / 2) + '%';
    });
    var P1 = insightFor(a, b); dSel.ins = P1.ins; dSel.f = P1.f;
    $('dText').textContent = P1.ins.d;
    $('dCards').innerHTML = P1.ins.r.map(function (r) { return '<div class="dc">' + ICON[r[0]] + '<b>' + P1.f(r[2]) + '</b><small>' + P1.f(r[1]) + '</small></div>'; }).join('');
  }
  /* drag on the strip to pick a new range */
  (function () {
    var hit = $('dHit'), dg = null, raf = 0;
    function tAt(e) { var r = $('dStrip').getBoundingClientRect(); return Math.max(dView.tL, Math.min(dView.tL + dView.HR, dView.tL + (e.clientX - r.left) / r.width * dView.HR)); }
    function sched() { if (!raf) raf = requestAnimationFrame(function () { raf = 0; updateSelection(); }); }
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
    d.classList.add('show'); void d.offsetWidth; d.classList.add('in'); paintDetail(); unfold();
  }
  function closeDetail() { var d = $('detail'); d.classList.remove('in'); setTimeout(function () { d.classList.remove('show'); dirty = true; }, 250); }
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
  window.addEventListener('resize', function () { if ($('detail').classList.contains('show')) paintDetail(); });

  /* ---------- Record modal ---------- */
  function openRec() { $('scrim2').classList.add('show'); $('rec').classList.add('show'); try { $('recText').value = localStorage.getItem('eeroNote') || ''; } catch (_) {} setTimeout(function () { $('recText').focus(); }, 120); }
  function closeRec() { $('scrim2').classList.remove('show'); $('rec').classList.remove('show'); }
  $('dRec').addEventListener('click', openRec);
  $('scrim2').addEventListener('click', closeRec);
  $('recDone').addEventListener('click', function () {
    var v = $('recText').value.trim(); try { localStorage.setItem('eeroNote', v); } catch (_) {}
    closeRec();
    if (!v) { toast('입력된 내용이 없어요'); return; }
    rcvShow('ok', '<h2>기록을 확인했어요.<br>해당 내용은 정성 데이터로 분류되어<br>다음 분석에 활용될 예정이에요!</h2>');
    rcvTimer = setTimeout(rcvClose, 2800);
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { if ($('rec').classList.contains('show')) closeRec(); else if ($('detail').classList.contains('show')) closeDetail(); } });

  /* ---------- Time Pulse: live clock + a Time Ownership graphic breathing with the values right now ---------- */
  var PSTATE = [
    ['지금은 내가 이끄는 시간', '하고 싶은 일을 내 순서대로 정할 수 있는 때예요. 지금 가장 먼저 하고 싶은 일은 무엇인가요?'],
    ['지금은 고를 수 있는 시간', '지금 할 수 있는 일이 여러 가지 열려 있어요. 어떤 시간을 보내고 싶나요?'],
    ['지금은 잠시 쉬는 시간', '업무가 끝나고 저녁 약속까지 잠시 시간이 비어있어요! 지금 어떻게 시간을 보낼지 고민되나요?'],
    ['지금은 부담 없는 시간', '이 시간을 꼭 생산적으로 보내지 않아도 괜찮아요. 편하게 흘려보내도 좋아요.'],
    ['지금은 방해받지 않는 시간', '외부 연락 걱정 없이 한 가지에 집중할 수 있는 시간이에요.']
  ];
  var pulseOn = false, pRaf = 0, pTick = 0, pCur = -1, pVals = [0, 0, 0, 0, 0];
  function nowH() { var n = new Date(); return n.getHours() + n.getMinutes() / 60 + n.getSeconds() / 3600; }
  function pulseText() {
    var n = new Date(); $('pClock').innerHTML = pad2(n.getHours()) + '<span class="col">:</span>' + pad2(n.getMinutes());
    $('pDate').textContent = n.getFullYear() + '. ' + pad2(n.getMonth() + 1) + '. ' + pad2(n.getDate()) + '. ' + ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'][n.getDay()];
    var t = nowH(), best = 0, k; for (k = 0; k < N; k++) { pVals[k] = MODEL.value(k, t, S1); if (pVals[k] > pVals[best]) best = k; }
    if (best !== pCur) { pCur = best; $('pTitle').textContent = PSTATE[best][0]; $('pDesc').textContent = PSTATE[best][1]; }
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
  function pulseGfx(ts) {
    if (!pulseOn) return; pRaf = requestAnimationFrame(pulseGfx);
    var st = $('pStage'), cm = $('pMeta'), cd = $('pDrop'), csh = $('pShadow'), rr = st.getBoundingClientRect(); if (rr.width < 10) return;
    var shape = theme === 'shape', dt = Math.min(0.05, Math.max(0, (ts - pPrev) / 1000)); pPrev = ts;
    if (pSh === null) { pSh = csh.getContext('2d'); pMetaR = PE.makeMetaGL(cm) || false; pDropR = PE.makeDropGL(cd) || false; }
    var dpr2 = Math.min(window.devicePixelRatio || 1, 2), Wp = Math.round(rr.width * dpr2), Hp = Math.round(rr.height * dpr2);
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
  var thPending = 'metaball', glyphMade = false;
  function makeGlyphPreview() {
    if (glyphMade) return; glyphMade = true;
    try {
      var c = document.createElement('canvas'); c.width = 840; c.height = 290; var r = PE.makeDropGL(c); if (!r) return;
      var sc = 128, dy = [10, -12, 8, -9, 12], parts = [0, 1, 2, 3, 4].map(function (k) { return { k: k, x: 420 + (k - 2) * 146, y: 145 + dy[k], r: sc, q: 0 }; });
      r(parts, 3.2, { rx: -0.1, ry: 0.25 }, null);
      $('glyphPv').src = c.toDataURL('image/png');
    } catch (_) {}
  }
  function paintThemes() {
    Array.prototype.forEach.call(document.querySelectorAll('.thcard'), function (b) {
      var id = b.getAttribute('data-th'), cur = id === theme, sel = id === thPending;
      b.classList.toggle('cur', cur); b.classList.toggle('chosen', sel);
      b.querySelector('.bd').innerHTML = sel ? '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 8.5 3.2 3.2L13 5"/></svg>선택 중' : (cur ? '현재 테마' : '');
    });
  }
  function openThemes() { clearSel(); thPending = null; makeGlyphPreview(); paintThemes(); var d = $('themeScr'); d.classList.add('show'); void d.offsetWidth; d.classList.add('in'); }
  function closeThemes() { var d = $('themeScr'); d.classList.remove('in'); setTimeout(function () { d.classList.remove('show'); }, 250); }
  Array.prototype.forEach.call(document.querySelectorAll('.thcard'), function (b) { b.addEventListener('click', function () { thPending = b.getAttribute('data-th'); paintThemes(); }); });
  $('thDone').addEventListener('click', function () { if (thPending && thPending !== theme) { setTheme(thPending); toast((thPending === 'shape' ? 'Shape' : 'Fluid') + ' 테마를 적용했어요'); } closeThemes(); });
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
  var KAKAO = '<svg viewBox=\'0 0 24 24\'><rect width=\'24\' height=\'24\' rx=\'6\' fill=\'#FFE100\'/><path d=\'M12 4.8c-2.5 0-4.3 1.8-4.3 4.2 0 3 4.3 7.2 4.3 7.2s4.3-4.2 4.3-7.2c0-2.4-1.8-4.2-4.3-4.2z\' fill=\'#0A8CFF\'/><circle cx=\'12\' cy=\'9\' r=\'1.7\' fill=\'#FFE100\'/></svg>';
  function RM(a, b, c, d, q) { return { t: 'map', p: [[a, b], [c, d]], q: q }; }
  function RR(h, d, b) { return { t: 'rec', h: h, d: d, b: b }; }
  var RCV = [
    { q: '오늘 이 시간, 무엇부터 해보고 싶나요?', o: ['하고 싶었던 걸 해보고 싶어요', '천천히 정리하고 싶어요', '누군가와 함께 보내고 싶어요'], r: [
      RR('하고 싶은 일을 먼저 골라볌까요?', '작은 일 하나라도 내 순서로 정해보면 시간의 주도권이 돌아와요.', '지금 시작하기'),
      RR('천천히 정리하는 시간도 좋아요', '해야 할 일 말고, 눈에 띄는 것 하나만 정리해봐요.', '지금 시작하기'),
      RM('좋아요!', '함께하는 시간도 내가 고른 시간이에요.', '같이 가기 좋은 곳을', '가까운 곳에서 추천해줄게요.', '맛집')] },
    { q: '지금 할 수 있는 일이 어떻게 느께지나요?', o: ['선택지가 너무 적어요', '뭘 골라야 할지 막막해요', '하고 싶은 게 딱히 없어요'], r: [
      RM('그럴 땐 새로운 선택지가 필요해요.', '', '최근 본 콘텐츠를 바탕으로', '가볼 만한 곳을 추천해줄게요.', '가볼만한곳'),
      RR('작게 시작해도 괜찮아요', '10분짜리 일 하나만 골라보면 다음 선택이 쉽워져요.', '지금 고르기'),
      RM('하고 싶은 게 없을 땐,', '구경하는 것부터 시작해봐요.', '최근 본 콘텐츠를 바탕으로', '가볼 만한 곳을 추천해줄게요.', '전시')] },
    { q: '오늘 이 시간을 비워둔 이유는 무엇인가요?', o: ['일 없이 쉴고 싶었어요.', '누구의 방해도 없이 혼자 있고 싶었어요.', '일 외에 문화 생활을 즐겨보고 싶었어요.'], r: [
      RM('좋아요!', '쉴는 것도 오늘을 보내는 하나의 목적이에요.', '잠시 생각을 비울 수 있도록,', '최근 본 콘텐츠를 바탕으로 외부 활동을 추천해줄게요.', '산책로'),
      RR('혼자만의 시간을 지켜볼게요', '알림을 잠시 꺼두고 20분만 나만의 시간을 가져봐요.', '알림 끄고 시작하기'),
      RM('좋아요!', '일 외의 시간도 오늘을 보내는 하나의 목적이에요.', '잠시 생각을 비울 수 있도록,', '최근 본 콘텐츠를 바탕으로 가볼 만한 전시를 추천해줄게요.', '전시')] },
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
  function rcvClose() { rcvEl.classList.remove('show'); rcvScrim.classList.remove('show'); }
  function rcvResult(i) {
    var R = RCV[rcvK].r[i];
    if (R.t === 'map') {
      rcvShow('map', '<div class=\'msg\'>' + R.p.map(function (l) { return '<p>' + l[0] + (l[1] ? '<br>' + l[1] : '') + '</p>'; }).join('') + '</div><a class=\'rcta\' href=\'https://map.kakao.com/link/search/' + encodeURIComponent(R.q) + '\' target=\'_blank\' rel=\'noopener\'>' + KAKAO + '카카오맵으로 이동하기</a>');
      rcvEl.querySelector('.rcta').addEventListener('click', function () { setTimeout(rcvClose, 200); });
    } else {
      rcvShow('rec', '<h2>' + R.h + '</h2><p>' + R.d + '</p><button type=\'button\' class=\'rcta\'>' + R.b + '</button>');
      rcvEl.querySelector('.rcta').addEventListener('click', function () { rcvClose(); toast('좋아요, 지금부터 천천히 회복해봐요'); });
    }
  }
  function rcvOpen() {
    var lo = 0, k; for (k = 1; k < N; k++) if (pVals[k] < pVals[lo]) lo = k;
    rcvK = lo; var D = RCV[lo];
    rcvShow('q', '<h2>' + D.q + '</h2><div class=\'opts\'>' + D.o.map(function (t, i) { return '<button type=\'button\' class=\'opt\' data-i=\'' + i + '\'>' + t + '</button>'; }).join('') + '</div>');
    Array.prototype.forEach.call(rcvEl.querySelectorAll('.opt'), function (b) { b.addEventListener('click', function () { rcvResult(+b.getAttribute('data-i')); }); });
  }
  rcvScrim.addEventListener('click', rcvClose);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') rcvClose(); });
  $('pCta').addEventListener('click', rcvOpen);

  applyPreset('metaball', true);
  refreshDate(false); UI.seedPrev = UI.seed;
  if (!initGL()) { $('nogl').hidden = false; cv.style.display = 'none'; return; }
  resize();
  requestAnimationFrame(frame);
})();
