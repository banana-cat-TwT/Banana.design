/* ------------------------------------------------------------------
   Canvas2D 绘制：概念候选、四视图、贴图集、UV 布局、角色卡
------------------------------------------------------------------ */
import { ATLAS } from './humanoid.js';
import { deriveMaterials, mix, shade, withAlpha, hexToRgb } from '../data/colors.js';
import { makeCanvas, renderStill } from './soft.js';

const SANS = '"Inter","PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif';
const SERIF = '"Iowan Old Style","Songti SC","Noto Serif CJK SC",Georgia,serif';
const MONO = '"SFMono-Regular",Consolas,"Liberation Mono",monospace';

function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function spacedText(ctx, text, x, y, spacing = 1) {
  let cx = x;
  for (const ch of String(text)) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + spacing;
  }
}

function paper(ctx, w, h, tone = '#f3ead8') {
  ctx.fillStyle = tone;
  ctx.fillRect(0, 0, w, h);
  const g = ctx.createRadialGradient(w * 0.3, 0, 10, w * 0.3, 0, w);
  g.addColorStop(0, 'rgba(255,252,244,.75)');
  g.addColorStop(1, 'rgba(255,252,244,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function grain(ctx, w, h, rng, count = 900, alpha = 0.05) {
  ctx.save();
  for (let i = 0; i < count; i++) {
    const x = rng.next() * w;
    const y = rng.next() * h;
    const s = rng.next() * 1.7 + 0.3;
    ctx.fillStyle = `rgba(58,46,28,${alpha * (0.4 + rng.next())})`;
    ctx.fillRect(x, y, s, s);
  }
  ctx.restore();
}

/* ------------------------------ 概念角色 ------------------------------ */
function variantSpec(variant) {
  if (variant === 'B') return { shoulder: 1.16, hip: 1.08, waist: 1.06, cape: 1.35, trim: 1.4, leg: 0.98 };
  if (variant === 'C') return { shoulder: 0.9, hip: 0.94, waist: 0.9, cape: 0.7, trim: 0.8, leg: 1.03 };
  return { shoulder: 1, hip: 1, waist: 1, cape: 1, trim: 1, leg: 1 };
}

function drawFigure(ctx, opts) {
  const { w, h, spec, mats, variant = 'A', view = 'front', detail = true } = opts;
  const vs = variantSpec(variant);
  const r = spec.headRatio;
  const figH = h * 0.78;
  const feetY = h * 0.9;
  const cx = w / 2;
  const topY = feetY - figH;
  const headH = figH / r;
  const headR = headH * 0.43;
  const headCy = topY + headH * 0.46;
  const shoulderY = feetY - figH * 0.785;
  const waistY = feetY - figH * 0.595;
  const hipY = feetY - figH * 0.515;
  const kneeY = feetY - figH * 0.27;
  const ankleY = feetY - figH * 0.035;
  const side = view === 'side';
  const back = view === 'back';
  const three = view === 'three';
  const squeeze = side ? 0.58 : three ? 0.88 : 1;
  const shoulderW = figH * 0.135 * vs.shoulder * squeeze;
  const hipW = figH * 0.083 * vs.hip * squeeze;
  const waistW = figH * 0.06 * vs.waist * squeeze;
  const armW = figH * 0.052;
  const complex = spec.costume.complexity === 'complex';
  const medium = spec.costume.complexity === 'medium';
  const hasCape = spec.accessories.includes('披风') || complex || spec.archetype === 'knight' || spec.archetype === 'mage';
  const skin = mats.skin;
  const hair = mats.hair;
  const cloth = mats.primary;
  const trim = mats.secondary;
  const leather = mats.leather;
  const metal = mats.metal;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 地面投影
  ctx.save();
  ctx.translate(cx, feetY + figH * 0.012);
  ctx.scale(1, 0.16);
  const sg = ctx.createRadialGradient(0, 0, 2, 0, 0, figH * 0.17);
  sg.addColorStop(0, 'rgba(58,46,28,.22)');
  sg.addColorStop(1, 'rgba(58,46,28,0)');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.arc(0, 0, figH * 0.17, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 披风
  if (hasCape && !side) {
    const hemY = hipY + figH * 0.16 * vs.cape;
    const spread = (shoulderW * 1.06) * vs.cape;
    ctx.beginPath();
    ctx.moveTo(cx - spread, shoulderY + figH * 0.01);
    ctx.bezierCurveTo(cx - spread * 1.18, hipY, cx - spread * 1.3, hemY - figH * 0.05, cx - spread * 0.98, hemY);
    ctx.quadraticCurveTo(cx, hemY + figH * 0.035, cx + spread * 0.98, hemY);
    ctx.bezierCurveTo(cx + spread * 1.3, hemY - figH * 0.05, cx + spread * 1.18, hipY, cx + spread, shoulderY + figH * 0.01);
    ctx.closePath();
    const cg = ctx.createLinearGradient(0, shoulderY, 0, hemY);
    cg.addColorStop(0, shade(trim, -0.12));
    cg.addColorStop(0.6, trim);
    cg.addColorStop(1, shade(trim, -0.24));
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.strokeStyle = withAlpha(shade(trim, -0.35), 0.55);
    ctx.lineWidth = Math.max(1, figH * 0.0025);
    ctx.stroke();
    // 褶皱
    ctx.strokeStyle = withAlpha(shade(trim, -0.4), 0.3);
    ctx.lineWidth = Math.max(1, figH * 0.002);
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + i * spread * 0.3, shoulderY + figH * 0.03);
      ctx.quadraticCurveTo(cx + i * spread * 0.42, hipY, cx + i * spread * 0.36, hemY - figH * 0.01);
      ctx.stroke();
    }
  }

  // 腿
  const legX = hipW * 0.5;
  [-1, 1].forEach((s) => {
    const hx = cx + s * legX;
    ctx.beginPath();
    ctx.strokeStyle = spec.costume.complexity === 'simple' ? shade(cloth, -0.12) : shade(mats.secondaryDark, -0.1);
    ctx.lineWidth = figH * 0.074;
    ctx.moveTo(hx, hipY);
    ctx.lineTo(hx + s * figH * 0.006, kneeY);
    ctx.stroke();
    ctx.strokeStyle = shade(mats.secondaryDark, -0.18);
    ctx.lineWidth = figH * 0.056;
    ctx.beginPath();
    ctx.moveTo(hx + s * figH * 0.006, kneeY - figH * 0.01);
    ctx.lineTo(hx + s * figH * 0.004, ankleY);
    ctx.stroke();
    // 靴子
    ctx.fillStyle = leather;
    rr(ctx, hx - figH * 0.038, ankleY - figH * 0.085, figH * 0.076, figH * 0.1, figH * 0.014);
    ctx.fill();
    ctx.fillStyle = shade(leather, 0.1);
    if (side) {
      rr(ctx, hx - figH * 0.024, feetY - figH * 0.045, figH * 0.09, figH * 0.042, figH * 0.012);
    } else {
      rr(ctx, hx - figH * 0.04, feetY - figH * 0.045, figH * 0.082, figH * 0.042, figH * 0.012);
    }
    ctx.fill();
  });

  // 躯干
  ctx.beginPath();
  ctx.moveTo(cx - shoulderW, shoulderY);
  ctx.bezierCurveTo(cx - shoulderW * 1.02, shoulderY + figH * 0.05, cx - waistW * 1.18, waistY - figH * 0.05, cx - waistW, waistY);
  ctx.bezierCurveTo(cx - waistW * 1.02, waistY + figH * 0.035, cx - hipW, hipY - figH * 0.04, cx - hipW, hipY);
  ctx.lineTo(cx + hipW, hipY);
  ctx.bezierCurveTo(cx + hipW, hipY - figH * 0.04, cx + waistW * 1.02, waistY + figH * 0.035, cx + waistW, waistY);
  ctx.bezierCurveTo(cx + waistW * 1.18, waistY - figH * 0.05, cx + shoulderW * 1.02, shoulderY + figH * 0.05, cx + shoulderW, shoulderY);
  ctx.quadraticCurveTo(cx, shoulderY - figH * 0.022, cx - shoulderW, shoulderY);
  ctx.closePath();
  const tg = ctx.createLinearGradient(cx - shoulderW, 0, cx + shoulderW, 0);
  tg.addColorStop(0, shade(cloth, -0.16));
  tg.addColorStop(0.42, shade(cloth, 0.05));
  tg.addColorStop(1, shade(cloth, -0.22));
  ctx.fillStyle = tg;
  ctx.fill();
  ctx.strokeStyle = withAlpha(shade(cloth, -0.42), 0.5);
  ctx.lineWidth = Math.max(1, figH * 0.0022);
  ctx.stroke();

  // 领口
  ctx.beginPath();
  ctx.arc(cx, shoulderY + figH * 0.006, shoulderW * 0.28, 0.12 * Math.PI, 0.88 * Math.PI);
  ctx.strokeStyle = trim;
  ctx.lineWidth = figH * 0.012;
  ctx.stroke();

  // 胸甲 / 皮甲细节
  if (complex || medium) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - shoulderW * 0.82, shoulderY + figH * 0.035);
    ctx.quadraticCurveTo(cx, shoulderY + figH * 0.075, cx + shoulderW * 0.82, shoulderY + figH * 0.035);
    ctx.lineTo(cx + hipW * 0.72, hipY - figH * 0.02);
    ctx.quadraticCurveTo(cx, hipY + figH * 0.006, cx - hipW * 0.72, hipY - figH * 0.02);
    ctx.closePath();
    ctx.fillStyle = complex ? withAlpha(mats.metal, 0.32) : withAlpha(leather, 0.4);
    ctx.fill();
    ctx.strokeStyle = withAlpha(mats.metal, 0.55);
    ctx.lineWidth = Math.max(1, figH * 0.0024);
    ctx.stroke();
    // 中缝
    ctx.beginPath();
    ctx.moveTo(cx, shoulderY + figH * 0.05);
    ctx.lineTo(cx, hipY - figH * 0.01);
    ctx.strokeStyle = withAlpha(shade(cloth, -0.45), 0.55);
    ctx.lineWidth = Math.max(1, figH * 0.002);
    ctx.stroke();
    ctx.restore();
  }

  // 腰带
  ctx.fillStyle = leather;
  rr(ctx, cx - hipW * 1.02, waistY + figH * 0.004, hipW * 2.04, figH * 0.03, figH * 0.008);
  ctx.fill();
  ctx.fillStyle = mats.accent;
  rr(ctx, cx - figH * 0.014, waistY + figH * 0.008, figH * 0.028, figH * 0.022, 2);
  ctx.fill();

  // 手臂
  const armAngle = spec.pose === 't' ? 0.9 : spec.pose === 'natural' ? 0.12 : 0.42;
  [-1, 1].forEach((s) => {
    const ax = cx + s * shoulderW * 0.96;
    const elbow = [ax + s * Math.sin(armAngle) * figH * 0.16, shoulderY + figH * 0.03 + Math.cos(armAngle) * figH * 0.16];
    const wrist = [elbow[0] + s * Math.sin(armAngle + 0.08) * figH * 0.14, elbow[1] + Math.cos(armAngle + 0.08) * figH * 0.14];
    const sleeve = !(spec.costume.complexity === 'simple') && !side;
    ctx.strokeStyle = sleeve ? shade(cloth, -0.08) : skin;
    ctx.lineWidth = armW;
    ctx.beginPath();
    ctx.moveTo(ax, shoulderY + figH * 0.02);
    ctx.lineTo(elbow[0], elbow[1]);
    ctx.stroke();
    ctx.strokeStyle = skin;
    ctx.lineWidth = armW * 0.78;
    ctx.beginPath();
    ctx.moveTo(elbow[0], elbow[1]);
    ctx.lineTo(wrist[0], wrist[1]);
    ctx.stroke();
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.arc(wrist[0], wrist[1] + figH * 0.008, armW * 0.5, 0, Math.PI * 2);
    ctx.fill();
    if (complex) {
      ctx.fillStyle = mats.metal;
      ctx.beginPath();
      ctx.arc(ax + s * figH * 0.008, shoulderY + figH * 0.012, figH * 0.032, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // 颈
  ctx.fillStyle = shade(skin, -0.08);
  rr(ctx, cx - headR * 0.28, headCy + headR * 0.5, headR * 0.56, shoulderY - headCy - headR * 0.35, 4);
  ctx.fill();

  // 长发/束发的后层发片，先于头部绘制，避免遮住脸
  const hairStyle = spec.hair.style;
  if (hairStyle === 'long' || hairStyle === 'tied') {
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.moveTo(cx - headR * 0.86, headCy - headR * 0.2);
    ctx.quadraticCurveTo(cx - headR * 1.08, headCy + headR * 1.1, cx - headR * 0.56, headCy + headR * 1.9);
    ctx.quadraticCurveTo(cx, headCy + headR * 1.55, cx + headR * 0.56, headCy + headR * 1.9);
    ctx.quadraticCurveTo(cx + headR * 1.08, headCy + headR * 1.1, cx + headR * 0.86, headCy - headR * 0.2);
    ctx.closePath();
    ctx.fill();
  }

  // 头
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, headCy, headR * 0.82, headR, 0, 0, Math.PI * 2);
  const hg = ctx.createRadialGradient(cx - headR * 0.25, headCy - headR * 0.3, headR * 0.1, cx, headCy, headR * 1.3);
  hg.addColorStop(0, shade(skin, 0.12));
  hg.addColorStop(1, shade(skin, -0.12));
  ctx.fillStyle = hg;
  ctx.fill();
  ctx.strokeStyle = withAlpha(shade(skin, -0.38), 0.35);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  if (detail && !back) {
    // 五官
    const eyeY = headCy - headR * 0.02;
    const eyes = side ? [-1] : [-1, 1];
    ctx.strokeStyle = withAlpha(mats.eye, 0.9);
    ctx.fillStyle = withAlpha(mats.eye, 0.9);
    ctx.lineWidth = Math.max(1, headR * 0.04);
    eyes.forEach((s) => {
      const ex = cx + s * headR * (side ? 0.34 : 0.3);
      ctx.beginPath();
      ctx.moveTo(ex - headR * 0.1, eyeY);
      ctx.quadraticCurveTo(ex, eyeY + headR * 0.05, ex + headR * 0.1, eyeY);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ex, eyeY - headR * 0.01, headR * 0.024, 0, Math.PI * 2);
      ctx.fill();
      // 眉
      ctx.strokeStyle = withAlpha(hair, 0.8);
      ctx.beginPath();
      ctx.moveTo(ex - headR * 0.1, eyeY - headR * 0.11);
      ctx.quadraticCurveTo(ex, eyeY - headR * 0.15, ex + headR * 0.1, eyeY - headR * 0.1);
      ctx.stroke();
      ctx.strokeStyle = withAlpha(mats.eye, 0.9);
    });
    // 鼻与嘴
    ctx.strokeStyle = withAlpha(shade(skin, -0.4), 0.5);
    ctx.lineWidth = Math.max(1, headR * 0.03);
    ctx.beginPath();
    ctx.moveTo(cx + (side ? headR * 0.12 : 0), eyeY + headR * 0.1);
    ctx.lineTo(cx + (side ? headR * 0.05 : 0), eyeY + headR * 0.2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - headR * 0.1, eyeY + headR * 0.34);
    ctx.quadraticCurveTo(cx, eyeY + headR * 0.38, cx + headR * 0.1, eyeY + headR * 0.33);
    ctx.stroke();
    // 腮红
    const blush = ctx.createRadialGradient(cx - headR * 0.42, eyeY + headR * 0.24, 1, cx - headR * 0.42, eyeY + headR * 0.24, headR * 0.24);
    blush.addColorStop(0, 'rgba(196,96,66,.18)');
    blush.addColorStop(1, 'rgba(196,96,66,0)');
    ctx.fillStyle = blush;
    ctx.fillRect(cx - headR * 0.7, eyeY, headR * 0.6, headR * 0.5);
  }

  // 头发
  const style = spec.hair.style;
  ctx.fillStyle = hair;
  if (style === 'helmet') {
    ctx.beginPath();
    ctx.ellipse(cx, headCy - headR * 0.1, headR * 0.94, headR * 0.98, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = shade(mats.metal, -0.15);
    ctx.beginPath();
    ctx.ellipse(cx, headCy - headR * 0.24, headR * 0.96, headR * 0.8, 0, Math.PI * 1.04, Math.PI * 1.96);
    ctx.fill();
    ctx.strokeStyle = withAlpha(shade(mats.metal, -0.4), 0.55);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - headR * 0.05, headCy - headR * 1.05);
    ctx.lineTo(cx - headR * 0.05, headCy + headR * 0.2);
    ctx.stroke();
  } else if (style !== 'bald') {
    if (back) {
      ctx.beginPath();
      ctx.moveTo(cx - headR * 0.86, headCy - headR * 0.2);
      ctx.quadraticCurveTo(cx - headR * 1.08, headCy + headR * 1.1, cx - headR * 0.56, headCy + headR * 1.9);
      ctx.quadraticCurveTo(cx, headCy + headR * 1.55, cx + headR * 0.56, headCy + headR * 1.9);
      ctx.quadraticCurveTo(cx + headR * 1.08, headCy + headR * 1.1, cx + headR * 0.86, headCy - headR * 0.2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.beginPath();
    ctx.ellipse(cx, headCy - headR * 0.24, headR * 0.9, headR * 0.82, 0, Math.PI * 0.98, Math.PI * 2.02);
    ctx.quadraticCurveTo(cx + headR * 0.92, headCy - headR * 0.5, cx + headR * 0.72, headCy - headR * 0.3);
    ctx.quadraticCurveTo(cx, headCy - headR * 0.62, cx - headR * 0.72, headCy - headR * 0.3);
    ctx.quadraticCurveTo(cx - headR * 0.92, headCy - headR * 0.5, cx - headR * 0.9, headCy - headR * 0.24);
    ctx.closePath();
    ctx.fill();
    if (style === 'tied') {
      ctx.beginPath();
      ctx.ellipse(cx - headR * 0.1, headCy + headR * 0.42, headR * 0.16, headR * 0.5, -0.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // 发丝高光
    ctx.strokeStyle = withAlpha(shade(hair, 0.32), 0.5);
    ctx.lineWidth = Math.max(1, headR * 0.03);
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + i * headR * 0.3, headCy - headR * 0.85);
      ctx.quadraticCurveTo(cx + i * headR * 0.42, headCy - headR * 0.4, cx + i * headR * 0.34, headCy - headR * 0.05);
      ctx.stroke();
    }
  }

  // 肩甲
  if (spec.accessoryLevel === 'medium' || spec.accessoryLevel === 'heavy' || complex) {
    [-1, 1].forEach((s) => {
      ctx.fillStyle = mats.metal;
      ctx.beginPath();
      ctx.ellipse(cx + s * shoulderW * 0.92, shoulderY + figH * 0.012, figH * 0.042, figH * 0.03, s * 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = withAlpha(shade(mats.metal, -0.45), 0.5);
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });
  }

  ctx.restore();
}

function annotations(ctx, w, h, spec, mats, variant, label) {
  ctx.save();
  ctx.fillStyle = 'rgba(58,46,28,.62)';
  ctx.font = `600 10px ${MONO}`;
  spacedText(ctx, label || `CANDIDATE ${variant}`, 22, 30, 1.6);

  ctx.font = `9px ${MONO}`;
  ctx.fillStyle = 'rgba(58,46,28,.45)';
  spacedText(ctx, 'PROXY · 代理图', w - 118, 30, 1.2);

  // 左侧刻度
  const figH = h * 0.78;
  const topY = h * 0.9 - figH;
  ctx.strokeStyle = 'rgba(58,46,28,.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(24, topY);
  ctx.lineTo(24, h * 0.9);
  ctx.stroke();
  for (let i = 0; i <= Number(spec.headRatio); i++) {
    const y = topY + (figH / spec.headRatio) * i;
    ctx.beginPath();
    ctx.moveTo(20, y);
    ctx.lineTo(28, y);
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(16, topY + figH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = 'rgba(58,46,28,.5)';
  ctx.font = `9px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.fillText(`${spec.heightCm} CM · ${spec.headRatio} HEADS`, 0, 0);
  ctx.restore();

  // 底部信息
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(58,46,28,.62)';
  ctx.font = `9px ${MONO}`;
  spacedText(ctx, `${spec.bodyType.toUpperCase()} · ${spec.costume.complexity.toUpperCase()} · ${spec.style.toUpperCase()}`, 22, h - 22, 1);
  const sw = 12;
  [mats.primary, mats.secondary, mats.accent, mats.skin, mats.hair].forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.fillRect(w - 22 - (5 - i) * (sw + 5), h - 32, sw, sw);
    ctx.strokeStyle = 'rgba(58,46,28,.18)';
    ctx.strokeRect(w - 22 - (5 - i) * (sw + 5), h - 32, sw, sw);
  });
  ctx.restore();
}

function frameLine(ctx, w, h) {
  ctx.strokeStyle = 'rgba(58,46,28,.16)';
  ctx.lineWidth = 1;
  ctx.strokeRect(14.5, 14.5, w - 29, h - 29);
}

export function drawCandidates(spec, rng) {
  const mats = deriveMaterials(spec);
  const out = [];
  ['A', 'B', 'C'].forEach((variant) => {
    const c = makeCanvas(512, 768);
    const ctx = c.getContext('2d');
    paper(ctx, 512, 768);
    // 蓝图纸格
    ctx.strokeStyle = 'rgba(71,104,123,.08)';
    ctx.lineWidth = 1;
    for (let x = 0; x < 512; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 768); ctx.stroke(); }
    for (let y = 0; y < 768; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke(); }
    drawFigure(ctx, { w: 512, h: 768, spec, mats, variant });
    annotations(ctx, 512, 768, spec, mats, variant, `CANDIDATE ${variant} · ${variant === 'A' ? '标准' : variant === 'B' ? '重装' : '修长'}`);
    frameLine(ctx, 512, 768);
    grain(ctx, 512, 768, rng, 700, 0.05);
    out.push(c);
  });
  return { canvases: out, mats };
}

export function drawConceptSheet(spec, variant, rng) {
  const w = 1024, h = 512;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  paper(ctx, w, h, '#f1e7d4');
  const mats = deriveMaterials(spec);
  const views = ['front', 'side', 'back', 'three'];
  const labels = ['正面 FRONT', '侧面 SIDE', '背面 BACK', '三分之四 3/4'];
  views.forEach((view, i) => {
    const cw = w / 4;
    ctx.save();
    ctx.beginPath();
    ctx.rect(i * cw, 0, cw, h);
    ctx.clip();
    ctx.translate(i * cw, 0);
    drawFigure(ctx, { w: cw, h, spec, mats, variant, view });
    ctx.restore();
    if (i > 0) {
      ctx.strokeStyle = 'rgba(58,46,28,.14)';
      ctx.beginPath();
      ctx.moveTo(i * cw, 26);
      ctx.lineTo(i * cw, h - 26);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(58,46,28,.5)';
    ctx.font = `9px ${MONO}`;
    spacedText(ctx, labels[i], i * cw + 18, h - 20, 0.8);
  });
  ctx.fillStyle = 'rgba(58,46,28,.62)';
  ctx.font = `600 10px ${MONO}`;
  spacedText(ctx, `CONCEPT SHEET · ${spec.archetype.toUpperCase()} / ${spec.bodyType.toUpperCase()}`, 20, 24, 1.4);
  ctx.fillStyle = 'rgba(58,46,28,.45)';
  ctx.font = `9px ${MONO}`;
  spacedText(ctx, 'PROXY · 演示代理 · 非 AI 生成', w - 236, 24, 1.1);
  frameLine(ctx, w, h);
  grain(ctx, w, h, rng, 900, 0.04);
  return c;
}

/* ------------------------------ 贴图 ------------------------------ */
function atlasRect(key, size) {
  const a = ATLAS[key];
  return { x: a.x * size, y: a.y * size, w: a.w * size, h: a.h * size };
}

function noiseDots(ctx, x, y, w, h, rng, count, alpha = 0.06) {
  for (let i = 0; i < count; i++) {
    const px = x + rng.next() * w;
    const py = y + rng.next() * h;
    ctx.fillStyle = rng.next() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    ctx.fillRect(px, py, 1 + rng.next() * 1.6, 1 + rng.next() * 1.6);
  }
}

export function drawTextures(spec, rng, size = 512) {
  const mats = deriveMaterials(spec);
  const albedo = makeCanvas(size, size);
  const ctx = albedo.getContext('2d');
  ctx.fillStyle = '#3a3128';
  ctx.fillRect(0, 0, size, size);

  const fillIsland = (key, color) => {
    const r = atlasRect(key, size);
    ctx.fillStyle = color;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    return r;
  };

  // 头部
  let r = fillIsland('head', mats.skin);
  let g = ctx.createRadialGradient(r.x + r.w * 0.5, r.y + r.h * 0.42, 4, r.x + r.w * 0.5, r.y + r.h * 0.5, r.w * 0.62);
  g.addColorStop(0, withAlpha(shade(mats.skin, 0.14), 0.85));
  g.addColorStop(1, withAlpha(shade(mats.skin, -0.16), 0.4));
  ctx.fillStyle = g;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  // 眼睛
  [-1, 1].forEach((s) => {
    ctx.fillStyle = withAlpha(mats.eye, 0.92);
    ctx.beginPath();
    ctx.ellipse(r.x + r.w * (0.5 + s * 0.075), r.y + r.h * 0.56, r.w * 0.028, r.h * 0.014, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = withAlpha(mats.eye, 0.75);
    ctx.lineWidth = Math.max(1, size * 0.004);
    ctx.beginPath();
    ctx.moveTo(r.x + r.w * (0.5 + s * 0.115), r.y + r.h * 0.605);
    ctx.quadraticCurveTo(r.x + r.w * (0.5 + s * 0.075), r.y + r.h * 0.585, r.x + r.w * (0.5 + s * 0.035), r.y + r.h * 0.605);
    ctx.stroke();
  });
  // 嘴
  ctx.strokeStyle = withAlpha(shade(mats.skin, -0.45), 0.5);
  ctx.lineWidth = Math.max(1, size * 0.0035);
  ctx.beginPath();
  ctx.moveTo(r.x + r.w * 0.46, r.y + r.h * 0.46);
  ctx.quadraticCurveTo(r.x + r.w * 0.5, r.y + r.h * 0.445, r.x + r.w * 0.54, r.y + r.h * 0.46);
  ctx.stroke();
  // 腮红
  g = ctx.createRadialGradient(r.x + r.w * 0.36, r.y + r.h * 0.51, 1, r.x + r.w * 0.36, r.y + r.h * 0.51, r.w * 0.14);
  g.addColorStop(0, 'rgba(178,82,48,.16)');
  g.addColorStop(1, 'rgba(178,82,48,0)');
  ctx.fillStyle = g;
  ctx.fillRect(r.x + r.w * 0.2, r.y + r.h * 0.38, r.w * 0.4, r.h * 0.3);
  noiseDots(ctx, r.x, r.y, r.w, r.h, rng, 240, 0.045);

  // 头发
  r = fillIsland('hair', mats.hair);
  for (let i = 0; i < 90; i++) {
    const x = r.x + rng.next() * r.w;
    ctx.strokeStyle = rng.chance(0.5) ? withAlpha(shade(mats.hair, 0.26), 0.35) : withAlpha(shade(mats.hair, -0.3), 0.3);
    ctx.lineWidth = 1 + rng.next() * 2;
    ctx.beginPath();
    ctx.moveTo(x, r.y);
    ctx.quadraticCurveTo(x + (rng.next() - 0.5) * r.w * 0.16, r.y + r.h * 0.5, x + (rng.next() - 0.5) * r.w * 0.1, r.y + r.h);
    ctx.stroke();
  }

  // 躯干
  r = fillIsland('torso', mats.primary);
  g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  g.addColorStop(0, withAlpha(shade(mats.primary, 0.08), 0.5));
  g.addColorStop(1, withAlpha(shade(mats.primary, -0.24), 0.55));
  ctx.fillStyle = g;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  // 领口
  ctx.fillStyle = mats.accent;
  ctx.fillRect(r.x, r.y + r.h * 0.86, r.w, r.h * 0.055);
  // 腰带
  ctx.fillStyle = mats.leather;
  ctx.fillRect(r.x, r.y + r.h * 0.02, r.w, r.h * 0.1);
  ctx.fillStyle = mats.metal;
  ctx.fillRect(r.x + r.w * 0.42, r.y + r.h * 0.045, r.w * 0.16, r.h * 0.05);
  // 中缝
  ctx.strokeStyle = withAlpha(shade(mats.primary, -0.4), 0.35);
  ctx.lineWidth = Math.max(1, size * 0.004);
  ctx.beginPath();
  ctx.moveTo(r.x + r.w * 0.5, r.y + r.h * 0.14);
  ctx.lineTo(r.x + r.w * 0.5, r.y + r.h * 0.84);
  ctx.stroke();
  // 褶皱
  for (let i = 0; i < 7; i++) {
    const x = r.x + r.w * (0.16 + i * 0.11);
    ctx.strokeStyle = withAlpha(shade(mats.primary, i % 2 ? -0.3 : 0.3), 0.18);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, r.y + r.h * 0.2);
    ctx.quadraticCurveTo(x + 8, r.y + r.h * 0.5, x - 4, r.y + r.h * 0.8);
    ctx.stroke();
  }
  noiseDots(ctx, r.x, r.y, r.w, r.h, rng, 420, 0.05);

  // 手臂
  r = fillIsland('arms', mats.skin);
  g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  g.addColorStop(0, withAlpha(shade(mats.primary, -0.1), 0.35));
  g.addColorStop(0.28, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.fillStyle = mats.accent;
  ctx.fillRect(r.x, r.y + r.h * 0.88, r.w, r.h * 0.05);
  noiseDots(ctx, r.x, r.y, r.w, r.h, rng, 200, 0.04);

  // 腿
  r = fillIsland('legs', mats.secondaryDark);
  g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  g.addColorStop(0, withAlpha(shade(mats.secondaryDark, 0.12), 0.4));
  g.addColorStop(1, withAlpha(shade(mats.secondaryDark, -0.3), 0.5));
  ctx.fillStyle = g;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.fillStyle = mats.boot;
  ctx.fillRect(r.x, r.y, r.w, r.h * 0.16);
  ctx.strokeStyle = withAlpha(mats.accent, 0.5);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(r.x, r.y + r.h * 0.16);
  ctx.lineTo(r.x + r.w, r.y + r.h * 0.16);
  ctx.stroke();
  noiseDots(ctx, r.x, r.y, r.w, r.h, rng, 260, 0.05);

  // 布料
  r = fillIsland('cloth', mats.secondary);
  g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  g.addColorStop(0, withAlpha(shade(mats.secondary, 0.1), 0.5));
  g.addColorStop(1, withAlpha(shade(mats.secondary, -0.28), 0.55));
  ctx.fillStyle = g;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  for (let i = 0; i < 9; i++) {
    ctx.strokeStyle = withAlpha(shade(mats.secondary, i % 2 ? 0.3 : -0.35), 0.22);
    ctx.lineWidth = 2;
    ctx.beginPath();
    const x = r.x + (i / 8) * r.w;
    ctx.moveTo(x, r.y);
    ctx.quadraticCurveTo(x + 14, r.y + r.h * 0.5, x - 8, r.y + r.h);
    ctx.stroke();
  }
  ctx.fillStyle = withAlpha(mats.accent, 0.8);
  ctx.fillRect(r.x, r.y + r.h * 0.94, r.w, r.h * 0.04);
  noiseDots(ctx, r.x, r.y, r.w, r.h, rng, 300, 0.05);

  // 皮革
  r = fillIsland('leather', mats.leather);
  noiseDots(ctx, r.x, r.y, r.w, r.h, rng, 520, 0.09);
  ctx.strokeStyle = withAlpha(mats.accent, 0.4);
  ctx.setLineDash([5, 5]);
  ctx.strokeRect(r.x + 6, r.y + 6, r.w - 12, r.h - 12);
  ctx.setLineDash([]);

  // 金属
  r = fillIsland('metal', mats.metal);
  g = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
  g.addColorStop(0, shade(mats.metal, 0.28));
  g.addColorStop(0.45, mats.metal);
  g.addColorStop(1, shade(mats.metal, -0.3));
  ctx.fillStyle = g;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = withAlpha('#ffffff', 0.24);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(r.x + r.w * 0.1, r.y + r.h * 0.8);
  ctx.lineTo(r.x + r.w * 0.9, r.y + r.h * 0.2);
  ctx.stroke();
  noiseDots(ctx, r.x, r.y, r.w, r.h, rng, 120, 0.04);

  // 图集分隔线
  ctx.strokeStyle = 'rgba(20,16,10,.55)';
  ctx.lineWidth = 2;
  Object.values(ATLAS).forEach((a) => {
    ctx.strokeRect(a.x * size, a.y * size, a.w * size, a.h * size);
  });

  /* 法线贴图 */
  const hgt = makeCanvas(256, 256);
  const hctx = hgt.getContext('2d');
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 260; i++) {
    const x = rng.next() * 256;
    const y = rng.next() * 256;
    const rad = 6 + rng.next() * 22;
    const grd = hctx.createRadialGradient(x, y, 0, x, y, rad);
    const v = Math.round(80 + rng.next() * 96);
    grd.addColorStop(0, `rgba(${v},${v},${v},.5)`);
    grd.addColorStop(1, 'rgba(128,128,128,0)');
    hctx.fillStyle = grd;
    hctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  const hd = hctx.getImageData(0, 0, 256, 256).data;
  const normal = makeCanvas(256, 256);
  const nctx = normal.getContext('2d');
  const nd = nctx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4;
      const hl = hd[(y * 256 + ((x + 255) % 256)) * 4];
      const hr = hd[(y * 256 + ((x + 1) % 256)) * 4];
      const hu = hd[(((y + 255) % 256) * 256 + x) * 4];
      const hdn = hd[(((y + 1) % 256) * 256 + x) * 4];
      const nx = (hl - hr) / 255 * 2.2;
      const ny = (hu - hdn) / 255 * 2.2;
      const nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nd.data[i] = Math.round((nx / l * 0.5 + 0.5) * 255);
      nd.data[i + 1] = Math.round((ny / l * 0.5 + 0.5) * 255);
      nd.data[i + 2] = Math.round((nz / l * 0.5 + 0.5) * 255);
      nd.data[i + 3] = 255;
    }
  }
  nctx.putImageData(nd, 0, 0);

  /* 粗糙度 */
  const rough = makeCanvas(size, size);
  const rctx = rough.getContext('2d');
  rctx.fillStyle = '#000';
  rctx.fillRect(0, 0, size, size);
  const roug = { head: 0.55, hair: 0.66, torso: 0.78, arms: 0.55, legs: 0.7, cloth: 0.82, leather: 0.45, metal: 0.25 };
  Object.entries(roug).forEach(([key, v]) => {
    const rr2 = atlasRect(key, size);
    rctx.fillStyle = `rgb(${Math.round(v * 255)},${Math.round(v * 255)},${Math.round(v * 255)})`;
    rctx.fillRect(rr2.x, rr2.y, rr2.w, rr2.h);
  });
  for (let i = 0; i < 600; i++) {
    const x = rng.next() * size, y = rng.next() * size;
    rctx.fillStyle = `rgba(255,255,255,${rng.next() * 0.06})`;
    rctx.fillRect(x, y, 2, 2);
  }

  /* AO */
  const ao = makeCanvas(size, size);
  const actx = ao.getContext('2d');
  actx.fillStyle = '#e8e8e8';
  actx.fillRect(0, 0, size, size);
  Object.values(ATLAS).forEach((a) => {
    const x = a.x * size, y = a.y * size, w2 = a.w * size, h2 = a.h * size;
    const grd = actx.createLinearGradient(0, y, 0, y + h2);
    grd.addColorStop(0, 'rgba(0,0,0,.28)');
    grd.addColorStop(0.35, 'rgba(0,0,0,0)');
    grd.addColorStop(1, 'rgba(0,0,0,.18)');
    actx.fillStyle = grd;
    actx.fillRect(x, y, w2, h2);
  });

  /* 自发光 */
  const emissive = makeCanvas(size, size);
  const ectx = emissive.getContext('2d');
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, size, size);
  if (spec.archetype === 'construct') {
    const rr3 = atlasRect('torso', size);
    ectx.strokeStyle = mats.accent;
    ectx.lineWidth = 4;
    ectx.strokeRect(rr3.x + 10, rr3.y + 10, rr3.w - 20, rr3.h - 20);
    ectx.beginPath();
    ectx.moveTo(rr3.x + rr3.w * 0.2, rr3.y + rr3.h * 0.5);
    ectx.lineTo(rr3.x + rr3.w * 0.8, rr3.y + rr3.h * 0.5);
    ectx.stroke();
  }

  return { albedo, normal, roughness: rough, ao, emissive, mats };
}

/* ------------------------------ UV 布局 ------------------------------ */
export function drawUvLayout(spec, size = 900) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#191510';
  ctx.fillRect(0, 0, size, size);
  const mats = deriveMaterials(spec);
  const pad = 46;
  const inner = size - pad * 2;
  ctx.strokeStyle = 'rgba(238,229,211,.1)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 8; i++) {
    const p = pad + (inner / 8) * i;
    ctx.beginPath(); ctx.moveTo(p, pad); ctx.lineTo(p, pad + inner); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(pad, p); ctx.lineTo(pad + inner, p); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(238,229,211,.45)';
  ctx.strokeRect(pad, pad, inner, inner);

  const colorKey = { head: mats.skin, hair: mats.hair, torso: mats.primary, arms: mats.skin, legs: mats.secondaryDark, cloth: mats.secondary, leather: mats.leather, metal: mats.metal };
  Object.entries(ATLAS).forEach(([key, a]) => {
    const x = pad + a.x * inner;
    const y = pad + a.y * inner;
    const w = a.w * inner;
    const h = a.h * inner;
    ctx.fillStyle = withAlpha(colorKey[key] || mats.primary, 0.32);
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = withAlpha(colorKey[key] || mats.primary, 0.9);
    ctx.lineWidth = 1.4;
    ctx.strokeRect(x, y, w, h);
    // 内部示意线
    ctx.strokeStyle = 'rgba(238,229,211,.16)';
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(x, y + (h / 4) * i);
      ctx.lineTo(x + w, y + (h / 4) * i);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(238,229,211,.7)';
    ctx.font = '10px Consolas, monospace';
    ctx.fillText(a.label, x + 6, y + 14);
  });

  ctx.fillStyle = 'rgba(238,229,211,.55)';
  ctx.font = '10px Consolas, monospace';
  ctx.fillText('UV LAYOUT · 0–1 SPACE', pad, pad - 16);
  ctx.fillStyle = 'rgba(238,229,211,.85)';
  ctx.font = '600 11px Consolas, monospace';
  ctx.fillText('8 ISLANDS · PACK 81%', pad, size - 20);
  return c;
}

/* ------------------------------ 角色卡 ------------------------------ */
export function drawCharacterCard({ spec, mesh, rig, textures, summary, rng }) {
  const W = 1080, H = 1350;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const mats = deriveMaterials(spec);
  paper(ctx, W, H, '#f2e9d7');
  grain(ctx, W, H, rng, 1800, 0.045);

  // 边框与网格
  ctx.strokeStyle = 'rgba(58,46,28,.22)';
  ctx.lineWidth = 1.4;
  ctx.strokeRect(30.5, 30.5, W - 61, H - 61);
  ctx.strokeStyle = 'rgba(58,46,28,.06)';
  for (let x = 54; x < W - 54; x += 54) {
    ctx.beginPath(); ctx.moveTo(x, 54); ctx.lineTo(x, H - 54); ctx.stroke();
  }

  // 顶部
  ctx.fillStyle = 'rgba(58,46,28,.7)';
  ctx.font = `600 13px ${MONO}`;
  spacedText(ctx, 'GAME ASSET ATELIER', 62, 82, 2.2);
  ctx.font = `10px ${MONO}`;
  ctx.fillStyle = 'rgba(58,46,28,.45)';
  ctx.textAlign = 'right';
  spacedText(ctx, 'CHARACTER SHEET · 角色卡', W - 62, 82, 1.2);
  ctx.textAlign = 'left';
  ctx.strokeStyle = 'rgba(58,46,28,.18)';
  ctx.beginPath(); ctx.moveTo(62, 100); ctx.lineTo(W - 62, 100); ctx.stroke();

  // 标题
  ctx.fillStyle = '#2a231a';
  ctx.font = `600 74px ${SERIF}`;
  ctx.fillText(summary.name, 60, 200);
  ctx.fillStyle = 'rgba(58,46,28,.62)';
  ctx.font = `12px ${MONO}`;
  const sub = `${spec.archetype.toUpperCase()} · ${spec.bodyType.toUpperCase()} · ${spec.headRatio} HEADS · ${spec.style.toUpperCase()}`;
  spacedText(ctx, sub, 64, 236, 1.4);
  ctx.fillStyle = mats.primary;
  ctx.fillRect(62, 254, 64, 4);
  ctx.fillStyle = mats.secondary;
  ctx.fillRect(130, 254, 24, 4);

  // 预览框
  const px = 62, py = 292, pw = W - 124, ph = 616;
  ctx.save();
  rr(ctx, px, py, pw, ph, 14);
  ctx.clip();
  const still = makeCanvas(pw, ph);
  renderStill(still, mesh, {
    yaw: 0.55, pitch: 0.1, pose: summary.pose, skeleton: rig, zoom: 1.02
  });
  ctx.drawImage(still, px, py, pw, ph);
  ctx.restore();
  ctx.strokeStyle = 'rgba(58,46,28,.28)';
  ctx.lineWidth = 1.4;
  rr(ctx, px, py, pw, ph, 14);
  ctx.stroke();

  // 角标
  ctx.fillStyle = 'rgba(242,233,215,.92)';
  rr(ctx, px + 20, py + 20, 74, 26, 13);
  ctx.fill();
  ctx.fillStyle = '#8d3d21';
  ctx.font = `700 11px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.fillText('DEMO', px + 57, py + 37);
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(242,233,215,.6)';
  ctx.font = `9px ${MONO}`;
  ctx.fillText('PREVIEW PROXY · 演示代理', px + 108, py + 37);

  // 数据行
  const stats = [
    ['TRIS', String(summary.tris).replace(/\B(?=(\d{3})+(?!\d))/g, ','), '三角面'],
    ['BONES', String(summary.bones), rig ? rig.standard.toUpperCase() : 'HUMANOID'],
    ['TEXTURE', `${summary.texSize}`, '贴图尺寸 px'],
    ['HEIGHT', `${summary.heightCm}`, '身高 cm']
  ];
  const sy = 946;
  stats.forEach(([label, value, note], i) => {
    const x = 62 + i * 238;
    ctx.fillStyle = 'rgba(58,46,28,.5)';
    ctx.font = `600 10px ${MONO}`;
    spacedText(ctx, label, x, sy, 1.6);
    ctx.fillStyle = '#2a231a';
    ctx.font = `600 34px ${SERIF}`;
    ctx.fillText(value, x, sy + 38);
    ctx.fillStyle = 'rgba(58,46,28,.42)';
    ctx.font = `9px ${MONO}`;
    ctx.fillText(note, x, sy + 56);
    if (i > 0) {
      ctx.strokeStyle = 'rgba(58,46,28,.14)';
      ctx.beginPath();
      ctx.moveTo(x - 20, sy - 14);
      ctx.lineTo(x - 20, sy + 56);
      ctx.stroke();
    }
  });

  // 色盘
  const pal = [
    ['PRIMARY', mats.primary], ['SECONDARY', mats.secondary], ['ACCENT', mats.accent],
    ['SKIN', mats.skin], ['HAIR', mats.hair]
  ];
  const palY = 1046;
  ctx.fillStyle = 'rgba(58,46,28,.5)';
  ctx.font = `600 10px ${MONO}`;
  spacedText(ctx, 'PALETTE', 62, palY, 1.6);
  pal.forEach(([label, color], i) => {
    const x = 62 + i * 150;
    ctx.fillStyle = color;
    ctx.fillRect(x, palY + 16, 34, 34);
    ctx.strokeStyle = 'rgba(58,46,28,.18)';
    ctx.strokeRect(x, palY + 16, 34, 34);
    ctx.fillStyle = 'rgba(58,46,28,.5)';
    ctx.font = `8px ${MONO}`;
    ctx.fillText(label, x + 42, palY + 30);
    ctx.fillStyle = 'rgba(58,46,28,.36)';
    ctx.fillText(color.toUpperCase(), x + 42, palY + 44);
  });

  // 步骤条
  const stepY = 1150;
  ctx.fillStyle = 'rgba(58,46,28,.5)';
  ctx.font = `600 10px ${MONO}`;
  spacedText(ctx, 'PIPELINE', 62, stepY, 1.6);
  const stepNames = ['S1 解析', 'S2 概念', 'S3 白模', 'S4 拓扑', 'S5 绑定', 'S6 贴图', 'S7 导出'];
  stepNames.forEach((name, i) => {
    const x = 82 + i * 138;
    ctx.beginPath();
    ctx.arc(x, stepY + 30, 11, 0, Math.PI * 2);
    ctx.fillStyle = i === 6 ? mats.primary : 'rgba(58,46,28,.12)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(58,46,28,.28)';
    ctx.stroke();
    ctx.fillStyle = i === 6 ? '#f7f1e4' : 'rgba(58,46,28,.7)';
    ctx.font = `7px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(i + 1), x, stepY + 33);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(58,46,28,.62)';
    ctx.font = `9px ${MONO}`;
    ctx.fillText(name, x - 22, stepY + 58);
    if (i < 6) {
      ctx.strokeStyle = 'rgba(58,46,28,.2)';
      ctx.beginPath();
      ctx.moveTo(x + 13, stepY + 30);
      ctx.lineTo(x + 124, stepY + 30);
      ctx.stroke();
    }
  });

  // 页脚
  ctx.strokeStyle = 'rgba(58,46,28,.16)';
  ctx.beginPath();
  ctx.moveTo(62, H - 96);
  ctx.lineTo(W - 62, H - 96);
  ctx.stroke();
  ctx.fillStyle = 'rgba(58,46,28,.55)';
  ctx.font = `9px ${MONO}`;
  ctx.fillText(`SEED ${summary.seed}`, 62, H - 66);
  ctx.fillText(`QA ${summary.qaPass}/${summary.qaTotal} · ${spec.rigStandard.toUpperCase()}`, 62, H - 50);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(58,46,28,.4)';
  ctx.fillText('LOCAL PROCEDURAL PROXY · DEMO ONLY', W - 62, H - 66);
  ctx.fillText(`v0.1.0 · ${new Date(summary.createdAt).toLocaleDateString('zh-CN')}`, W - 62, H - 50);
  ctx.textAlign = 'left';

  return c;
}
