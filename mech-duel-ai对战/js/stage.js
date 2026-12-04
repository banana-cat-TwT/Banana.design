/* =========================================================
 * stage.js — 复古像素场景：夜空 / 月面 / 城市剪影 / 钢铁擂台
 * ========================================================= */
const Stage = (() => {
  const W = 480, H = 270, GROUND = 224;

  let stars = [];
  let clouds = [];
  let buildings = [];
  let drones = [];

  function rand(seed) {
    const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  function init() {
    stars = [];
    for (let i = 0; i < 74; i++) {
      stars.push({
        x: Math.round(rand(i * 3 + 1) * W),
        y: Math.round(rand(i * 7 + 2) * 150) + 6,
        s: rand(i * 11 + 3) > 0.82 ? 2 : 1,
        p: rand(i * 13 + 4) * Math.PI * 2,
        sp: 0.6 + rand(i * 17 + 5) * 1.8
      });
    }

    clouds = [];
    for (let i = 0; i < 5; i++) {
      clouds.push({
        x: rand(i * 21 + 8) * W,
        y: 62 + rand(i * 23 + 9) * 92,
        w: 46 + rand(i * 27 + 10) * 70,
        h: 4 + rand(i * 29 + 11) * 5,
        sp: 1.6 + rand(i * 31 + 12) * 2.6,
        a: 0.05 + rand(i * 33 + 13) * 0.08
      });
    }

    buildings = [];
    let x = -40;
    let idx = 0;
    while (x < W + 30) {
      const w = 20 + Math.round(rand(idx * 5 + 1) * 34);
      const h = 26 + Math.round(rand(idx * 7 + 2) * 72);
      const win = [];
      for (let wy = 6; wy < h - 6; wy += 7) {
        for (let wx = 3; wx < w - 3; wx += 6) {
          if (rand(idx * 41 + wx * 3.1 + wy * 1.7) > 0.58) {
            win.push({ x: wx, y: wy, c: rand(wx * 7 + wy * 13 + idx) > 0.86 ? '#ffd166' : '#3f6c96' });
          }
        }
      }
      buildings.push({
        x, w, h, win,
        col: rand(idx * 3 + 4) > 0.7 ? '#0c1322' : '#0a101d',
        spire: h > 74 && rand(idx * 9 + 6) > 0.5,
        beacon: rand(idx * 19 + 7) > 0.55
      });
      x += w + 3 + Math.round(rand(idx * 11 + 3) * 8);
      idx++;
    }

    drones = [
      { x: 60, y: 70, p: 0, sp: 0.7 },
      { x: 402, y: 52, p: 2.1, sp: 0.52 },
      { x: 268, y: 96, p: 4.2, sp: 0.9 }
    ];
  }

  function disc(c, cx, cy, r, color) {
    c.fillStyle = color;
    for (let dy = -r; dy <= r; dy++) {
      const w = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)));
      c.fillRect(Math.round(cx - w), Math.round(cy + dy), w * 2, 1);
    }
  }

  function drawSky(c, time) {
    const g = c.createLinearGradient(0, 0, 0, GROUND);
    g.addColorStop(0, '#070b1a');
    g.addColorStop(0.55, '#151a35');
    g.addColorStop(0.85, '#2a1a3c');
    g.addColorStop(1, '#39203f');
    c.fillStyle = g;
    c.fillRect(0, 0, W, GROUND);

    // 星
    for (const s of stars) {
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(time * s.sp + s.p));
      c.globalAlpha = tw;
      c.fillStyle = s.s > 1 ? '#cfe7ff' : '#8fb4dd';
      c.fillRect(s.x, s.y, s.s, s.s);
    }
    c.globalAlpha = 1;

    // 月亮光晕
    const mg = c.createRadialGradient(392, 101, 6, 392, 101, 60);
    mg.addColorStop(0, 'rgba(255, 236, 190, 0.22)');
    mg.addColorStop(1, 'rgba(255, 236, 190, 0)');
    c.fillStyle = mg;
    c.fillRect(320, 40, 150, 128);

    disc(c, 392, 101, 22, '#e8dcc0');
    disc(c, 390, 99, 19, '#f4ecd6');
    disc(c, 384, 94, 4, '#d9cbaa');
    disc(c, 398, 106, 4, '#d9cbaa');
    disc(c, 395, 92, 2, '#d9cbaa');
    disc(c, 382, 108, 3, '#e0d3b3');

    // 云层
    for (const cl of clouds) {
      const cx = ((cl.x - time * cl.sp * 4) % (W + 140) + W + 140) % (W + 140) - 70;
      c.globalAlpha = cl.a * 0.9;
      c.fillStyle = '#8ea6d8';
      c.fillRect(Math.round(cx), Math.round(cl.y), Math.round(cl.w), Math.round(cl.h));
      c.fillRect(Math.round(cx + cl.w * 0.16), Math.round(cl.y - 2), Math.round(cl.w * 0.58), 2);
      c.fillRect(Math.round(cx + cl.w * 0.34), Math.round(cl.y - 4), Math.round(cl.w * 0.28), 2);
      c.globalAlpha = 1;
    }
  }

  function drawCity(c, time, camX) {
    c.save();
    c.translate(-camX * 0.35, 0);

    for (const b of buildings) {
      const baseY = GROUND;
      c.fillStyle = b.col;
      c.fillRect(b.x, baseY - b.h, b.w, b.h);
      c.fillStyle = '#131c31';
      c.fillRect(b.x, baseY - b.h, 2, b.h);

      for (const w of b.win) {
        c.fillStyle = w.c;
        c.fillRect(b.x + w.x, baseY - b.h + w.y, 2, 3);
      }
      if (b.spire) {
        c.fillStyle = '#111a2c';
        c.fillRect(b.x + (b.w >> 1), baseY - b.h - 14, 1, 14);
        c.fillStyle = '#2f4a6b';
        c.fillRect(b.x + (b.w >> 1) - 2, baseY - b.h - 15, 5, 1);
      }
      if (b.beacon) {
        const on = Math.sin(time * 3 + b.x * 0.1) > 0.2;
        if (on) {
          c.fillStyle = '#ff5f5f';
          c.fillRect(b.x + (b.w >> 1) - 1, baseY - b.h - 3, 2, 2);
        }
      }
    }

    // 中景：天线塔
    const tx = 246;
    c.fillStyle = '#0a0f1c';
    c.fillRect(tx - 3, 150, 6, 74);
    c.fillRect(tx - 8, 186, 16, 2);
    c.fillRect(tx - 12, 204, 24, 2);
    c.fillStyle = '#1c2a44';
    c.fillRect(tx - 5, 156, 1, 68);
    const blink = Math.sin(time * 2.6) > 0;
    if (blink) {
      c.fillStyle = '#ff6b6b';
      c.fillRect(tx - 1, 146, 3, 3);
    }
    c.globalAlpha = 0.5;
    c.fillStyle = '#2a3d5f';
    c.fillRect(tx - 1, 108, 2, 38);
    c.globalAlpha = 1;

    // 悬停无人机
    for (const d of drones) {
      const dx = d.x + Math.sin(time * d.sp + d.p) * 16;
      const dy = d.y + Math.cos(time * d.sp * 1.7 + d.p) * 4;
      c.fillStyle = '#121a2b';
      c.fillRect(Math.round(dx), Math.round(dy), 8, 3);
      c.fillStyle = '#243450';
      c.fillRect(Math.round(dx) + 1, Math.round(dy) - 1, 4, 1);
      const blink2 = Math.sin(time * 5 + d.p) > 0.1;
      if (blink2) {
        c.fillStyle = '#6ff3ff';
        c.fillRect(Math.round(dx) + 7, Math.round(dy) + 1, 1, 1);
      }
    }

    c.restore();
  }

  function drawGround(c, time) {
    // 擂台后沿
    c.fillStyle = '#111827';
    c.fillRect(0, GROUND - 6, W, 8);
    c.fillStyle = '#39445e';
    c.fillRect(0, GROUND - 4, W, 4);
    c.fillStyle = '#5c6d90';
    c.fillRect(0, GROUND - 4, W, 1);

    // 地台主体
    c.fillStyle = '#0b111d';
    c.fillRect(0, GROUND, W, H - GROUND);
    // 网格
    c.strokeStyle = 'rgba(64, 96, 150, 0.35)';
    c.lineWidth = 1;
    for (let i = 0; i <= 10; i++) {
      const x = i * 48;
      c.beginPath();
      c.moveTo(x, GROUND);
      c.lineTo(x + (x - 240) * 0.12, H);
      c.stroke();
    }
    for (let i = 1; i <= 3; i++) {
      const y = GROUND + i * i * 3.4;
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(W, y);
      c.stroke();
    }

    // 中央指示标识
    c.globalAlpha = 0.4;
    c.strokeStyle = '#6ff3ff';
    c.beginPath();
    c.moveTo(226, 240);
    c.lineTo(240, 234);
    c.lineTo(254, 240);
    c.lineTo(240, 246);
    c.closePath();
    c.stroke();
    c.globalAlpha = 1;

    // 左右机位灯光
    const lg = c.createLinearGradient(0, GROUND - 6, 0, H);
    lg.addColorStop(0, 'rgba(111, 243, 255, 0)');
    lg.addColorStop(0.35, 'rgba(111, 243, 255, 0.14)');
    lg.addColorStop(1, 'rgba(111, 243, 255, 0)');
    c.fillStyle = lg;
    c.fillRect(20, GROUND - 6, 90, H - GROUND + 6);
    const rg = c.createLinearGradient(0, GROUND - 6, 0, H);
    rg.addColorStop(0, 'rgba(255, 107, 107, 0)');
    rg.addColorStop(0.35, 'rgba(255, 107, 107, 0.12)');
    rg.addColorStop(1, 'rgba(255, 107, 107, 0)');
    c.fillStyle = rg;
    c.fillRect(370, GROUND - 6, 90, H - GROUND + 6);

    // 前沿警示条
    for (let i = 0; i < 40; i++) {
      c.fillStyle = i % 2 === 0 ? '#26314a' : '#1a2338';
      c.fillRect(i * 12, H - 6, 12, 2);
    }
    c.fillStyle = '#05080f';
    c.fillRect(0, H - 4, W, 4);

    // 地面指示灯
    const pulse = 0.5 + 0.5 * Math.sin(time * 3);
    c.globalAlpha = 0.35 + pulse * 0.4;
    c.fillStyle = '#6ff3ff';
    c.fillRect(28, GROUND + 2, 3, 1);
    c.fillStyle = '#ff6b6b';
    c.fillRect(449, GROUND + 2, 3, 1);
    c.globalAlpha = 1;
  }

  function draw(c, time, camX) {
    drawSky(c, time);
    drawCity(c, time, camX);
    drawGround(c, time);
  }

  init();
  return { draw, GROUND, W, H };
})();
