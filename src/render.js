// 洞窟・プレイヤー・デバッグ表示の描画
(function () {
  const GM = (window.GM = window.GM || {});

  // 洞窟の地形を1枚の画像に描いておく
  GM.renderMapImage = function (maze, gas, rng) {
    const T = GM.CONFIG.TILE;
    const canvas = document.createElement('canvas');
    canvas.width = maze.w * T;
    canvas.height = maze.h * T;
    const ctx = canvas.getContext('2d');
    const lerp = (a, b, t) => Math.round(a + (b - a) * t);

    for (let ty = 0; ty < maze.h; ty++) {
      for (let tx = 0; tx < maze.w; tx++) {
        const x = tx * T, y = ty * T;
        if (maze.isWall(tx, ty)) {
          ctx.fillStyle = '#17120e';
          ctx.fillRect(x, y, T, T);
          continue;
        }
        // 床：高いほど明るく、低いほど暗く湿った色
        const h = (maze.height[ty * maze.w + tx] + 1) / 2;
        ctx.fillStyle = `rgb(${lerp(34, 74, h)},${lerp(33, 64, h)},${lerp(30, 50, h)})`;
        ctx.fillRect(x, y, T, T);
        // 小石や凹凸
        for (let k = 0; k < 5; k++) {
          const s = rng.range(1, 3);
          ctx.fillStyle = rng() < 0.5 ? 'rgba(0,0,0,0.22)' : 'rgba(255,240,200,0.06)';
          ctx.fillRect(x + rng() * T, y + rng() * T, s, s);
        }
      }
    }
    // 壁の縁：床に面した辺を明るく
    ctx.lineWidth = 3;
    for (let ty = 0; ty < maze.h; ty++) {
      for (let tx = 0; tx < maze.w; tx++) {
        if (!maze.isWall(tx, ty)) continue;
        const x = tx * T, y = ty * T;
        ctx.strokeStyle = '#4a3b2c';
        ctx.beginPath();
        if (!maze.isWall(tx, ty + 1)) { ctx.moveTo(x, y + T - 1.5); ctx.lineTo(x + T, y + T - 1.5); }
        if (!maze.isWall(tx, ty - 1)) { ctx.moveTo(x, y + 1.5); ctx.lineTo(x + T, y + 1.5); }
        if (!maze.isWall(tx - 1, ty)) { ctx.moveTo(x + 1.5, y); ctx.lineTo(x + 1.5, y + T); }
        if (!maze.isWall(tx + 1, ty)) { ctx.moveTo(x + T - 1.5, y); ctx.lineTo(x + T - 1.5, y + T); }
        ctx.stroke();
      }
    }
    // スタート地点
    const st = maze.start;
    ctx.fillStyle = 'rgba(120,160,200,0.35)';
    ctx.beginPath();
    ctx.arc((st.x + 0.5) * T, (st.y + 0.5) * T, T * 0.4, 0, Math.PI * 2);
    ctx.fill();
    // 発生源：黒ずんだ割れ目
    for (const s of gas.sources) {
      const cx = (s.tx + 0.5) * T, cy = (s.ty + 0.5) * T;
      ctx.fillStyle = s.burst ? '#3a2a10' : '#2a2412';
      ctx.beginPath();
      ctx.ellipse(cx, cy, T * 0.42, T * 0.3, 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0c0a06';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - 10, cy - 4); ctx.lineTo(cx - 2, cy + 1); ctx.lineTo(cx + 3, cy - 3); ctx.lineTo(cx + 11, cy + 4);
      ctx.stroke();
    }
    return canvas;
  };

  GM.drawExit = function (ctx, maze, time) {
    const T = GM.CONFIG.TILE;
    const cx = (maze.exit.x + 0.5) * T, cy = (maze.exit.y + 0.5) * T;
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.5);
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, T * 1.6);
    g.addColorStop(0, `rgba(190,230,255,${0.55 + 0.25 * pulse})`);
    g.addColorStop(1, 'rgba(190,230,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - T * 2, cy - T * 2, T * 4, T * 4);
    ctx.fillStyle = '#dff2ff';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('出口', cx, cy + 4);
  };

  // 噴出の前兆と噴出中の目印
  GM.drawSources = function (ctx, gas, time) {
    const T = GM.CONFIG.TILE;
    for (const s of gas.sources) {
      if (!s.burst || s.state === 'idle') continue;
      const cx = (s.tx + 0.5) * T, cy = (s.ty + 0.5) * T;
      if (s.state === 'warn') {
        // ぶくぶく泡立つ
        for (let k = 0; k < 4; k++) {
          const a = time * 3 + k * 1.7;
          const r = 3 + ((time * 4 + k) % 1) * 5;
          ctx.strokeStyle = 'rgba(220,200,90,0.8)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(cx + Math.cos(a) * 8, cy + Math.sin(a * 1.3) * 6, r, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = 'rgba(240,220,90,0.5)';
        ctx.beginPath();
        ctx.arc(cx, cy, T * (0.6 + s.stateTime), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  GM.drawPlayer = function (ctx, p, lantern) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(0, p.radius * 0.6, p.radius, p.radius * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d9cbb0';
    ctx.strokeStyle = '#3b2f22';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // 向き
    ctx.fillStyle = '#3b2f22';
    ctx.beginPath();
    ctx.arc(p.facing.x * p.radius * 0.55, p.facing.y * p.radius * 0.55, 2.5, 0, Math.PI * 2);
    ctx.fill();
    // ランタン
    if (lantern) {
      const lx = Math.cos(lantern.aim) * (p.radius + 3), ly = Math.sin(lantern.aim) * (p.radius + 3);
      ctx.fillStyle = lantern.fuel > 0 ? '#ffd27a' : '#a07a40';
      ctx.strokeStyle = '#3b2f22';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(lx, ly, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  };

  GM.drawWind = function (ctx, gas, view) {
    const step = 4, px = gas.cellPx;
    ctx.strokeStyle = 'rgba(120,200,255,0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const gx0 = Math.max(0, Math.floor(view.x / px)), gy0 = Math.max(0, Math.floor(view.y / px));
    const gx1 = Math.min(gas.GW - 1, Math.ceil((view.x + view.w) / px));
    const gy1 = Math.min(gas.GH - 1, Math.ceil((view.y + view.h) / px));
    for (let gy = gy0 - (gy0 % step) + 2; gy <= gy1; gy += step) {
      for (let gx = gx0 - (gx0 % step) + 2; gx <= gx1; gx += step) {
        const i = gy * gas.GW + gx;
        if (!gas.open[i]) continue;
        const x = (gx + 0.5) * px, y = (gy + 0.5) * px;
        const s = 5;
        ctx.moveTo(x, y);
        ctx.lineTo(x + gas.windX[i] * s, y + gas.windY[i] * s);
      }
    }
    ctx.stroke();
  };
})();
