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
    // 安全地帯：天井の穴から光が落ちる、乾いた明るい床
    for (const z of maze.safeZones) {
      for (let ty = Math.floor(z.y - 2); ty <= Math.ceil(z.y + 2); ty++)
        for (let tx = Math.floor(z.x - 2); tx <= Math.ceil(z.x + 2); tx++) {
          if (!maze.isSafe(tx, ty)) continue;
          ctx.fillStyle = 'rgba(170,200,215,0.1)';
          ctx.fillRect(tx * T, ty * T, T, T);
        }
      const cx = (z.x + 0.5) * T, cy = (z.y + 0.5) * T;
      const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, T * 1.6);
      g.addColorStop(0, 'rgba(220,235,240,0.35)');
      g.addColorStop(1, 'rgba(220,235,240,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, T * 1.6, 0, Math.PI * 2);
      ctx.fill();
      // 草のような苔
      for (let k = 0; k < 14; k++) {
        const a = rng() * Math.PI * 2, d = rng() * T * 1.3;
        ctx.fillStyle = 'rgba(90,130,80,0.5)';
        ctx.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 2, 3);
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

  // 安全地帯に差し込む光の筋と、舞うほこり（暗闇の後に加算で重ねる）
  GM.drawSafeLight = function (ctx, maze, time, view) {
    const T = GM.CONFIG.TILE;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const z of maze.safeZones) {
      const cx = (z.x + 0.5) * T, cy = (z.y + 0.5) * T;
      if (cx < view.x - 100 || cy < view.y - 100 || cx > view.x + view.w + 100 || cy > view.y + view.h + 100) continue;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, T * 1.9);
      // 新鮮な空気を使ったあとは光が弱まる
      const flick = (0.9 + 0.1 * Math.sin(time * 0.8)) * (z.used ? 0.35 : 1);
      g.addColorStop(0, `rgba(200,225,240,${0.22 * flick})`);
      g.addColorStop(1, 'rgba(200,225,240,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, T * 1.9, 0, Math.PI * 2);
      ctx.fill();
      for (let k = 0; k < (z.used ? 3 : 10); k++) {
        const a = k * 2.4 + time * 0.15 * (k % 2 ? 1 : -1);
        const d = (Math.sin(time * 0.3 + k) * 0.5 + 0.5) * T * 1.2;
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d - ((time * 6 + k * 7) % 20) + 10;
        ctx.fillStyle = `rgba(255,255,240,${0.35 + 0.3 * Math.sin(time * 2 + k)})`;
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }
    ctx.restore();
  };

  // 落盤：崩れた岩をその場の地形画像に描き込む
  GM.drawRubble = function (mapImage, tx, ty, rng) {
    const T = GM.CONFIG.TILE, ctx = mapImage.getContext('2d');
    const x = tx * T, y = ty * T;
    ctx.fillStyle = '#17120e';
    ctx.fillRect(x, y, T, T);
    for (let k = 0; k < 9; k++) {
      const r = rng.range(4, 9);
      ctx.fillStyle = k % 2 ? '#3a2e22' : '#4d3d2c';
      ctx.beginPath();
      ctx.arc(x + rng.range(4, T - 4), y + rng.range(4, T - 4), r, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  // 落盤の前兆：天井から砂がこぼれる
  GM.drawCollapseWarn = function (ctx, c, time) {
    const T = GM.CONFIG.TILE;
    const cx = (c.x + 0.5) * T, cy = (c.y + 0.5) * T;
    ctx.save();
    ctx.fillStyle = 'rgba(160,130,90,0.8)';
    for (let k = 0; k < 24; k++) {
      const fx = cx + Math.sin(k * 12.9898) * T * 0.45;
      const fy = cy - T * 0.5 + ((time * 70 + k * 13) % T);
      ctx.fillRect(fx, fy, 2, 3);
    }
    ctx.strokeStyle = 'rgba(40,30,20,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 12, cy - 10); ctx.lineTo(cx - 2, cy - 2); ctx.lineTo(cx + 4, cy - 8); ctx.lineTo(cx + 12, cy + 6);
    ctx.stroke();
    ctx.restore();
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
    // マスク
    if (p.maskOn) {
      ctx.fillStyle = '#5f6d50';
      ctx.beginPath();
      ctx.ellipse(p.facing.x * 3, p.facing.y * 3, p.radius * 0.62, p.radius * 0.5, Math.atan2(p.facing.y, p.facing.x), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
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
