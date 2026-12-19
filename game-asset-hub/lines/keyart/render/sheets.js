/* ------------------------------------------------------------------
   宣传图 / PV 线 · 分镜表、关键帧图集、海报与可下载成片包
------------------------------------------------------------------ */
import { fmtTime } from '../data/plan.js';
import { renderFilmFrame } from './film.js';

const INK = '#221b13';
const INK2 = 'rgba(34,27,19,0.62)';
const LINE = 'rgba(34,27,19,0.14)';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/* ------------------------------ 分镜表 ------------------------------ */
export function renderStoryboardSheet(plan) {
  const W = 980;
  const pad = 26;
  const rowH = 104;
  const headerH = 116;
  const footerH = plan.missing.length ? 26 + plan.missing.length * 18 : 22;
  const H = headerH + plan.shots.length * rowH + footerH + pad;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f4eee2';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = INK;
  ctx.font = '600 22px "Songti SC","Noto Serif SC",Georgia,serif';
  ctx.fillText('PV 分镜脚本', pad, 42);
  ctx.font = '400 12px "PingFang SC","Noto Sans SC",system-ui,sans-serif';
  ctx.fillStyle = INK2;
  const meta = [
    `模板 ${plan.template.no} · ${plan.template.label}`,
    `时长 ${plan.duration.toFixed(1)}s`,
    `画幅 ${plan.aspect.label}`,
    `节奏 ${plan.pacing.label}`,
    `调色 ${plan.grade.label}`,
    `${plan.shots.length} 镜 · ${plan.segments.length} 段`
  ].join('   ·   ');
  ctx.fillText(meta, pad, 66);
  ctx.fillText(`片名 ${plan.title}`, pad, 88);

  ctx.strokeStyle = LINE;
  ctx.beginPath();
  ctx.moveTo(pad, headerH - 14);
  ctx.lineTo(W - pad, headerH - 14);
  ctx.stroke();

  plan.shots.forEach((shot, i) => {
    const y = headerH + i * rowH;
    if (i % 2 === 1) {
      ctx.fillStyle = 'rgba(34,27,19,0.03)';
      ctx.fillRect(0, y, W, rowH);
    }
    ctx.fillStyle = INK;
    ctx.font = '600 13px "PingFang SC","Noto Sans SC",system-ui,sans-serif';
    ctx.fillText(shot.id, pad, y + 26);
    ctx.font = '400 11px ui-monospace,"SF Mono",monospace';
    ctx.fillStyle = INK2;
    ctx.fillText(`${shot.start.toFixed(1)}–${shot.end.toFixed(1)}s`, pad, y + 44);
    ctx.fillText(`${shot.duration.toFixed(1)}s`, pad, y + 60);

    ctx.fillStyle = INK;
    ctx.font = '600 13px "PingFang SC","Noto Sans SC",system-ui,sans-serif';
    ctx.fillText(shot.label, pad + 88, y + 26);
    ctx.font = '400 11px "PingFang SC","Noto Sans SC",system-ui,sans-serif';
    ctx.fillStyle = INK2;
    const cam = shot.role === 'body' ? `机位 ${shot.from} → ${shot.to}` : '固定';
    ctx.fillText(`${cam} · ${shot.clip}`, pad + 88, y + 46);
    const src = shot.sources.map((s) => ({ character: '角色', animation: '动作', equipment: '装备', fx: '特效', scene: '场景', item: '道具' }[s] || s)).join(' / ');
    ctx.fillText(`素材 ${src || '—'}${shot.missing?.length ? ` · 缺 ${shot.missing.map((m) => ({ character: '角色', animation: '动作', equipment: '装备', fx: '特效', scene: '场景' }[m] || m)).join('/')}` : ''}`, pad + 88, y + 65);
    ctx.fillText(`转场 ${shot.transition}${shot.cross ? ` ${shot.cross}s` : ''} · 段落 ${shot.chapter}`, pad + 88, y + 84);

    ctx.fillStyle = INK;
    ctx.font = '400 11.5px "PingFang SC","Noto Sans SC",system-ui,sans-serif';
    const sub = shot.subtitle || '—';
    ctx.fillText(`字幕 ${sub}`, pad + 470, y + 40);
    ctx.fillStyle = INK2;
    ctx.fillText(`内容 ${shot.role === 'body' ? '正片镜头' : shot.role === 'intro' ? '片头标题卡' : '片尾卡'}`, pad + 470, y + 62);

    ctx.strokeStyle = LINE;
    ctx.beginPath();
    ctx.moveTo(pad, y + rowH - 1);
    ctx.lineTo(W - pad, y + rowH - 1);
    ctx.stroke();
  });

  const fy = headerH + plan.shots.length * rowH + 8;
  ctx.font = '400 11px "PingFang SC","Noto Sans SC",system-ui,sans-serif';
  if (plan.missing.length) {
    ctx.fillStyle = '#a8482a';
    ctx.fillText('缺少素材而跳过的镜头', pad, fy + 12);
    ctx.fillStyle = INK2;
    plan.missing.forEach((m, i) => {
      ctx.fillText(`· ${m.message}`, pad + 8, fy + 30 + i * 18);
    });
  } else {
    ctx.fillStyle = INK2;
    ctx.fillText('分镜完整：所有模板镜头都有对应素材。', pad, fy + 12);
  }
  return canvas;
}

/* ------------------------------ 关键帧图集 ------------------------------ */
export function renderKeyframeSheet(plan, frames) {
  const cols = 4;
  const cellW = 300;
  const cellH = 169;
  const gap = 14;
  const pad = 24;
  const headH = 64;
  const rows = Math.ceil(frames.length / cols);
  const W = pad * 2 + cols * cellW + (cols - 1) * gap;
  const H = headH + rows * (cellH + 34) + pad;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#15110d';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#f2ead9';
  ctx.font = '600 18px "Songti SC","Noto Serif SC",Georgia,serif';
  ctx.fillText('关键帧图集', pad, 32);
  ctx.font = '400 11px "PingFang SC","Noto Sans SC",system-ui,sans-serif';
  ctx.fillStyle = 'rgba(242,234,217,0.62)';
  ctx.fillText(`${plan.template.label} · ${plan.aspect.label} · ${frames.length} 帧 · ${plan.duration.toFixed(1)}s`, pad, 50);

  frames.forEach((f, i) => {
    const cx = pad + (i % cols) * (cellW + gap);
    const cy = headH + Math.floor(i / cols) * (cellH + 34);
    ctx.drawImage(f.canvas, cx, cy, cellW, cellH);
    ctx.strokeStyle = 'rgba(242,234,217,0.16)';
    ctx.strokeRect(cx + 0.5, cy + 0.5, cellW - 1, cellH - 1);
    ctx.fillStyle = 'rgba(242,234,217,0.82)';
    ctx.font = '400 10.5px ui-monospace,"SF Mono",monospace';
    ctx.fillText(`${f.shotId} · ${fmtTime(f.t)}`, cx, cy + cellH + 15);
    ctx.fillStyle = 'rgba(242,234,217,0.44)';
    ctx.fillText(f.label || '', cx, cy + cellH + 28);
  });
  return canvas;
}

/* ------------------------------ 海报 ------------------------------ */
export function renderPoster(plan, scene, { width = 1280, height = 720 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const body = plan.shots.filter((s) => s.role === 'body');
  const hero = body[body.length - 1] || plan.shots[0];
  const t = hero.start + hero.duration * 0.62;
  renderFilmFrame(ctx, {
    plan, env: scene.env, spec: scene.spec, light: scene.light, character: scene.character,
    t, width, height, buffers: new Map()
  });
  ctx.save();
  ctx.fillStyle = 'rgba(12,10,8,0.55)';
  roundRect(ctx, width - 176, height - 40, 156, 22, 3);
  ctx.fill();
  ctx.fillStyle = 'rgba(242,234,217,0.82)';
  ctx.font = '500 11px ui-monospace,"SF Mono",monospace';
  ctx.fillText('PV STILL · DEMO', width - 164, height - 25);
  ctx.restore();
  return canvas;
}

/* ------------------------------ 可下载成片包 ------------------------------ */
function shotCards(plan, frames) {
  return plan.shots.map((shot) => {
    const kfs = frames.filter((f) => f.shotId === shot.id);
    return {
      id: shot.id,
      role: shot.role,
      label: shot.label,
      chapter: shot.chapter,
      start: shot.start,
      end: shot.end,
      duration: shot.duration,
      subtitle: shot.subtitle,
      mode: shot.mode,
      frames: kfs.map((f) => ({ t: Number((f.t - shot.start).toFixed(2)), src: f.data }))
    };
  });
}

export function buildFilmHtml(plan, frames) {
  const cards = shotCards(plan, frames);
  const data = {
    title: plan.title,
    template: `${plan.template.no} · ${plan.template.label}`,
    duration: plan.duration,
    aspect: plan.aspect.label,
    ratio: plan.aspect.ratio,
    grade: plan.grade.label,
    cards
  };
  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(plan.title)} · PV 预览</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; background:#0d0b09; color:#f2ead9; font-family:"PingFang SC","Noto Sans SC",system-ui,sans-serif; display:flex; min-height:100vh; align-items:center; justify-content:center; }
  .wrap { width:min(96vw,1080px); }
  .screen { position:relative; background:#000; border-radius:10px; overflow:hidden; box-shadow:0 20px 60px rgba(0,0,0,.55); aspect-ratio:var(--ratio); }
  .screen img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; opacity:0; transition:opacity .22s linear; }
  .screen img.on { opacity:1; }
  .card { position:absolute; inset:0; display:none; flex-direction:column; align-items:center; justify-content:center; background:rgba(10,8,6,.62); text-align:center; padding:6%; }
  .card.on { display:flex; }
  .card h1 { font-family:"Songti SC","Noto Serif SC",Georgia,serif; font-size:clamp(20px,4.4vw,44px); margin:0 0 10px; letter-spacing:.02em; }
  .card p { margin:0; color:rgba(230,214,188,.78); font-size:clamp(11px,1.5vw,15px); }
  .sub { position:absolute; left:50%; bottom:9%; transform:translateX(-50%); max-width:82%; padding:7px 14px; background:rgba(12,10,8,.56); border-left:2px solid #e0b070; font-size:clamp(11px,1.5vw,15px); line-height:1.5; opacity:0; transition:opacity .2s; }
  .sub.on { opacity:1; }
  .bar { display:flex; align-items:center; gap:12px; margin-top:12px; font-size:12px; color:rgba(242,234,217,.66); }
  .track { position:relative; flex:1; height:5px; background:rgba(242,234,217,.16); border-radius:3px; cursor:pointer; }
  .fill { position:absolute; inset:0 auto 0 0; width:0; background:#e0b070; border-radius:3px; }
  .marks i { position:absolute; top:-3px; width:1px; height:11px; background:rgba(242,234,217,.42); }
  button { background:rgba(242,234,217,.1); color:#f2ead9; border:1px solid rgba(242,234,217,.24); border-radius:6px; padding:5px 12px; font-size:12px; cursor:pointer; }
  .meta { margin-top:8px; font-size:11px; color:rgba(242,234,217,.42); letter-spacing:.04em; }
</style></head>
<body><div class="wrap">
  <div class="screen" id="screen" style="--ratio:${data.ratio}">
    <div class="card" id="card"><h1 id="cardTitle"></h1><p id="cardSub"></p></div>
    <div class="sub" id="sub"></div>
  </div>
  <div class="bar">
    <button id="play">播放</button>
    <span id="tc">00:00.0</span>
    <div class="track" id="track"><div class="fill" id="fill"></div><div class="marks" id="marks"></div></div>
    <span id="total">${data.duration.toFixed(1)}s</span>
  </div>
  <div class="meta">${escapeHtml(data.template)} · ${escapeHtml(data.aspect)} · ${escapeHtml(data.grade)} · 本地演示代理（关键帧回放）</div>
</div>
<script>
const DATA = ${JSON.stringify(data)};
const screen = document.getElementById('screen');
const sub = document.getElementById('sub');
const card = document.getElementById('card');
const fill = document.getElementById('fill');
const tc = document.getElementById('tc');
const playBtn = document.getElementById('play');
let t = 0, playing = false, raf = 0, last = 0;
const imgs = [];
DATA.cards.forEach((c) => c.frames.forEach((f) => {
  const img = document.createElement('img');
  img.src = f.src;
  screen.insertBefore(img, card);
  imgs.push({ shot: c.id, t: f.t, img });
}));
DATA.cards.forEach((c) => {
  if (!c.frames.length) return;
  const m = document.createElement('i');
  m.style.left = (c.start / DATA.duration * 100) + '%';
  document.getElementById('marks').appendChild(m);
});
function shotAt(time) { return DATA.cards.find((c) => time >= c.start && time < c.end) || DATA.cards[DATA.cards.length - 1]; }
function paint() {
  const shot = shotAt(t);
  const local = Math.max(0, t - shot.start);
  const list = imgs.filter((x) => x.shot === shot.id);
  let pick = list[0] || null;
  for (const f of list) if (local >= f.t - 0.001) pick = f;
  imgs.forEach((f) => f.img.classList.toggle('on', pick && f === pick));
  const isCard = shot.role !== 'body';
  card.classList.toggle('on', isCard);
  if (isCard) {
    document.getElementById('cardTitle').textContent = shot.role === 'intro' ? DATA.title : (shot.subtitle || '—');
    document.getElementById('cardSub').textContent = shot.role === 'intro' ? DATA.template : '本地演示代理';
  }
  const showSub = !isCard && shot.subtitle && (shot.mode === 'lower' || shot.mode === 'title');
  sub.textContent = shot.subtitle || '';
  sub.classList.toggle('on', !!showSub);
  fill.style.width = (t / DATA.duration * 100) + '%';
  tc.textContent = fmt(t);
}
function fmt(v) { const m = Math.floor(v / 60); return String(m).padStart(2,'0') + ':' + (v - m * 60).toFixed(1).padStart(4,'0'); }
function tick(ts) {
  if (!playing) return;
  if (!last) last = ts;
  t += Math.min(0.25, (ts - last) / 1000);
  last = ts;
  if (t >= DATA.duration) { t = 0; }
  paint();
  raf = requestAnimationFrame(tick);
}
playBtn.addEventListener('click', () => {
  playing = !playing;
  playBtn.textContent = playing ? '暂停' : '播放';
  last = 0;
  cancelAnimationFrame(raf);
  if (playing) raf = requestAnimationFrame(tick);
});
document.getElementById('track').addEventListener('click', (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  t = Math.max(0, Math.min(DATA.duration - 0.01, (e.clientX - r.left) / r.width * DATA.duration));
  paint();
});
paint();
</script>
</body></html>`;
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
