// 地図：ランタンで照らした範囲だけを記録して表示する
(function () {
  const GM = (window.GM = window.GM || {});

  GM.MapView = class {
    constructor(maze) {
      this.maze = maze;
      this.seen = new Uint8Array(maze.w * maze.h);
      this.open = false;
      this.frame = 0;
    }

    markTile(tx, ty) {
      const m = this.maze;
      if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h) return;
      this.seen[ty * m.w + tx] = 1;
    }

    // 光の多角形の各光線に沿ってタイルを記録する（数フレームに1回）
    reveal(ox, oy, polys) {
      if (!polys || this.frame++ % 4 !== 0) return;
      const T = GM.CONFIG.TILE;
      for (const pts of polys) {
        for (let i = 0; i < pts.length; i += 2) {
          const dx = pts[i] - ox, dy = pts[i + 1] - oy;
          const len = Math.hypot(dx, dy);
          const steps = Math.ceil(len / 12);
          for (let k = 0; k <= steps; k++) {
            const x = ox + (dx * k) / steps, y = oy + (dy * k) / steps;
            this.markTile(Math.floor(x / T), Math.floor(y / T));
          }
        }
      }
      // 自分の周り（壁の向こうは見えないが、足元とすぐ隣は分かる）
      const px = Math.floor(ox / T), py = Math.floor(oy / T);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) this.markTile(px + dx, py + dy);
    }

    isSeen(tx, ty) {
      return this.seen[ty * this.maze.w + tx] === 1;
    }

    draw(ctx, W, H, game, t, bottomSpace) {
      const m = this.maze, T = GM.CONFIG.TILE;
      ctx.save();
      ctx.fillStyle = 'rgba(6,5,4,0.88)';
      ctx.fillRect(0, 0, W, H);
      const top = 60, availH = H - top - bottomSpace - 16, availW = W - 32;
      const s = Math.min(availW / m.w, availH / m.h);
      const ox = (W - m.w * s) / 2, oy = top + (availH - m.h * s) / 2;

      ctx.fillStyle = '#e8dcb8';
      ctx.font = 'bold 20px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('地図', W / 2, 28);
      ctx.font = '12px sans-serif';
      ctx.fillStyle = '#a89c80';
      ctx.fillText(game.touch ? '「地図」をもう一度タップで閉じる' : 'Tab / M で閉じる', W / 2, 48);

      // 紙の地図のような色で、見た場所だけ描く
      ctx.fillStyle = '#2a241c';
      ctx.fillRect(ox - 4, oy - 4, m.w * s + 8, m.h * s + 8);
      for (let ty = 0; ty < m.h; ty++)
        for (let tx = 0; tx < m.w; tx++) {
          if (!this.isSeen(tx, ty)) continue;
          if (m.isWall(tx, ty)) ctx.fillStyle = '#4a3e2e';
          else if (m.isSafe(tx, ty)) {
            const z = m.safeZones.find((zz) => Math.hypot(zz.x - tx, zz.y - ty) <= zz.r + 0.5);
            ctx.fillStyle = z && z.used ? '#8a9aa0' : '#9fc4d8';
          }
          else ctx.fillStyle = '#c8b88e';
          ctx.fillRect(ox + tx * s, oy + ty * s, Math.ceil(s), Math.ceil(s));
        }
      // 出口（見つけていれば）
      if (this.isSeen(m.exit.x, m.exit.y)) {
        ctx.fillStyle = '#7fe0ff';
        ctx.beginPath();
        ctx.arc(ox + (m.exit.x + 0.5) * s, oy + (m.exit.y + 0.5) * s, Math.max(3, s * 0.6), 0, Math.PI * 2);
        ctx.fill();
      }
      // チョークの印
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = Math.max(1, s * 0.15);
      for (const mk of game.marks) {
        const x = ox + (mk.x / T) * s, y = oy + (mk.y / T) * s, r = Math.max(2.5, s * 0.4);
        ctx.beginPath();
        ctx.moveTo(x - Math.cos(mk.angle) * r, y - Math.sin(mk.angle) * r);
        ctx.lineTo(x + Math.cos(mk.angle) * r, y + Math.sin(mk.angle) * r);
        ctx.stroke();
      }
      // 自分
      const p = game.player;
      const blink = 0.5 + 0.5 * Math.sin(t * 6);
      ctx.fillStyle = `rgba(255,120,80,${0.6 + blink * 0.4})`;
      ctx.beginPath();
      ctx.arc(ox + (p.x / T) * s, oy + (p.y / T) * s, Math.max(3, s * 0.55), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  };
})();
