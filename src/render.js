/* 渲染层：Canvas 绘制 + 粒子/震屏/红闪/漂浮得分。只读规则状态，不改规则。 */
"use strict";

function createRenderer(canvas) {
  const ctx = canvas.getContext("2d");
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let cell = 20, dpr = 1;
  let parts = [], floats = [], shake = 0, flash = 0, flashRGB = "251,75,95", tongue = 0;

  function resize() {
    const w = canvas.clientWidth;
    if (!w) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(w * dpr);
    cell = canvas.width / Core.COLS;
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  function burst(cx, cy, rgb, n, speed) {
    if (reduceMotion) n = Math.min(n, 8);
    const px = (cx + .5) * cell, py = (cy + .5) * cell;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (.35 + Math.random());
      parts.push({ x: px, y: py, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, decay: .02 + Math.random() * .025, size: 1.5 + Math.random() * 3, rgb });
    }
  }
  function addFloat(cx, cy, text, rgb) { floats.push({ x: (cx + .5) * cell, y: (cy + .3) * cell, text, rgb, life: 1 }); }
  function addShake(v) { if (!reduceMotion) shake = Math.max(shake, v); }
  function addFlash(rgb) { flash = 1; flashRGB = rgb; }
  function resetFx() { parts = []; floats = []; shake = 0; flash = 0; }

  function lerpPts(st, t) {
    const pts = [];
    for (let i = 0; i < st.snake.length; i++) {
      const p = st.prevSnake[Math.min(i, st.prevSnake.length - 1)] || st.snake[i];
      pts.push([(p[0] + (st.snake[i][0] - p[0]) * t + .5) * cell, (p[1] + (st.snake[i][1] - p[1]) * t + .5) * cell]);
    }
    return pts;
  }

  function frame(st, now, t) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (shake > 0) {
      ctx.translate((Math.random() - .5) * shake * dpr, (Math.random() - .5) * shake * dpr);
      shake *= .86; if (shake < .4) shake = 0;
    }
    ctx.fillStyle = "rgba(127,163,155,.10)";
    for (let y = 0; y < Core.ROWS; y++) for (let x = 0; x < Core.COLS; x++)
      ctx.fillRect((x + .5) * cell - 1, (y + .5) * cell - 1, 2, 2);

    for (const [x, y] of st.obstacles) {
      const px = x * cell, py = y * cell;
      ctx.fillStyle = "#7c2d12"; ctx.fillRect(px + cell * .08, py + cell * .08, cell * .84, cell * .84);
      ctx.fillStyle = "#c2610c"; ctx.fillRect(px + cell * .08, py + cell * .08, cell * .84, cell * .2);
      ctx.strokeStyle = "rgba(251,191,36,.5)"; ctx.lineWidth = Math.max(1, cell * .05);
      ctx.strokeRect(px + cell * .08, py + cell * .08, cell * .84, cell * .84);
    }

    if (st.food) {
      const pulse = 1 + Math.sin(now / 220) * .12;
      const fx = (st.food[0] + .5) * cell, fy = (st.food[1] + .5) * cell, r = cell * .3 * pulse;
      ctx.save(); ctx.shadowColor = "#f43f7e"; ctx.shadowBlur = cell * .7;
      ctx.fillStyle = "#f43f7e"; ctx.beginPath(); ctx.arc(fx, fy, r, 0, 7); ctx.fill(); ctx.restore();
      ctx.fillStyle = "rgba(255,255,255,.75)"; ctx.beginPath(); ctx.arc(fx - r * .3, fy - r * .35, r * .26, 0, 7); ctx.fill();
    }
    if (st.bonus) {
      const bx = (st.bonus[0] + .5) * cell, by = (st.bonus[1] + .5) * cell, r = cell * .34;
      ctx.save(); ctx.shadowColor = "#fbbf24"; ctx.shadowBlur = cell * .8;
      ctx.fillStyle = "#fbbf24"; ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * .45 : r;
        ctx.lineTo(bx + Math.cos(a) * rr, by + Math.sin(a) * rr);
      }
      ctx.closePath(); ctx.fill(); ctx.restore();
      ctx.strokeStyle = "rgba(251,191,36,.85)"; ctx.lineWidth = Math.max(1.5, cell * .08);
      ctx.beginPath(); ctx.arc(bx, by, cell * .46, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (st.bonusLeft / Core.BONUS_MS)); ctx.stroke();
    }

    const pts = lerpPts(st, t);
    for (let i = pts.length - 1; i >= 0; i--) {
      const f = i / Math.max(pts.length - 1, 1);
      const hue = 80 + f * 90, light = 58 - f * 16;
      const r = cell * (.42 - f * .13);
      ctx.fillStyle = `hsl(${hue} 85% ${light}%)`;
      if (i === 0) { ctx.save(); ctx.shadowColor = "#a3e635"; ctx.shadowBlur = cell * .8; }
      ctx.beginPath(); ctx.arc(pts[i][0], pts[i][1], r, 0, 7); ctx.fill();
      if (i === 0) ctx.restore();
      if (i % 2 === 0 && i > 0) {
        ctx.fillStyle = "rgba(255,255,255,.14)";
        ctx.beginPath(); ctx.arc(pts[i][0] - r * .25, pts[i][1] - r * .3, r * .3, 0, 7); ctx.fill();
      }
    }
    if (pts.length) {
      const [hx, hy] = pts[0], d = Core.DIRS[st.dir], px = -d[1], py = d[0];
      ctx.fillStyle = "#071016";
      ctx.beginPath(); ctx.arc(hx + d[0] * cell * .14 + px * cell * .16, hy + d[1] * cell * .14 + py * cell * .16, cell * .085, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(hx + d[0] * cell * .14 - px * cell * .16, hy + d[1] * cell * .14 - py * cell * .16, cell * .085, 0, 7); ctx.fill();
      tongue += 16;
      if (tongue % 2400 < 260) {
        ctx.strokeStyle = "#f43f7e"; ctx.lineWidth = Math.max(1, cell * .07);
        ctx.beginPath(); ctx.moveTo(hx + d[0] * cell * .4, hy + d[1] * cell * .4);
        ctx.lineTo(hx + d[0] * cell * .66, hy + d[1] * cell * .66); ctx.stroke();
      }
    }

    parts = parts.filter(p => p.life > 0);
    for (const p of parts) {
      p.x += p.vx * dpr; p.y += p.vy * dpr; p.vy += .06 * dpr; p.life -= p.decay;
      ctx.fillStyle = `rgba(${p.rgb},${Math.max(p.life, 0)})`;
      ctx.fillRect(p.x, p.y, p.size * dpr, p.size * dpr);
    }
    floats = floats.filter(f => f.life > 0);
    for (const f of floats) {
      f.y -= .7 * dpr; f.life -= .016;
      ctx.font = `700 ${Math.round(cell * .62)}px "Segoe UI",sans-serif`;
      ctx.fillStyle = `rgba(${f.rgb},${Math.max(f.life, 0)})`;
      ctx.textAlign = "center"; ctx.fillText(f.text, f.x, f.y);
    }
    if (flash > 0) {
      ctx.fillStyle = `rgba(${flashRGB},${flash * .32})`;
      ctx.fillRect(-20, -20, canvas.width + 40, canvas.height + 40);
      flash *= .9; if (flash < .02) flash = 0;
    }
  }

  return { resize, frame, burst, addFloat, addShake, addFlash, resetFx, get cell() { return cell; } };
}