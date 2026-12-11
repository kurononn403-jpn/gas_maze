// HUD：呼吸ゲージ・肺ゲージ・心拍数（心電図）と、スマホ用のボタン
(function () {
  const GM = (window.GM = window.GM || {});

  const FONT = '"Hiragino Sans", "Noto Sans JP", "Yu Gothic", sans-serif';

  // 心電図の1拍の形（拍動からの秒数 s と、次の拍動までの秒数 next から高さを求める）
  function ecgWave(s, next) {
    const bump = (x, c, w, h) => h * Math.exp(-((x - c) ** 2) / (2 * w * w));
    let v = 0;
    v += bump(s, 0.0, 0.008, -0.15); // Q
    v += bump(s, 0.018, 0.009, 1.0); // R
    v += bump(s, 0.04, 0.01, -0.3); // S
    v += bump(s, 0.22, 0.04, 0.22); // T
    v += bump(next, 0.12, 0.025, 0.12); // P（次の拍動の少し前）
    return v;
  }

  GM.Hud = class {
    constructor() {
      this.ecg = new Float32Array(200); // 心電図の履歴
      this.ecgPos = 0;
      this.ecgAcc = 0;
      this.height = 74;
    }

    update(dt, body) {
      // 60Hz で記録する
      this.ecgAcc += dt;
      while (this.ecgAcc >= 1 / 60) {
        this.ecgAcc -= 1 / 60;
        const next = body.state === 'faint' ? 9 : ((1 - body.beatPhase) * 60) / body.hr;
        const v = body.state === 'faint' ? 0 : ecgWave(body.sinceBeat, next);
        this.ecg[this.ecgPos] = v;
        this.ecgPos = (this.ecgPos + 1) % this.ecg.length;
      }
    }

    draw(ctx, W, H, body, lantern, t) {
      const h = this.height;
      const y0 = H - h;
      ctx.save();
      const bg = ctx.createLinearGradient(0, y0 - 16, 0, H);
      bg.addColorStop(0, 'rgba(8,6,4,0)');
      bg.addColorStop(0.25, 'rgba(8,6,4,0.78)');
      bg.addColorStop(1, 'rgba(8,6,4,0.9)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, y0 - 16, W, h + 16);

      // 3つの枠に分ける
      const pad = 14;
      const inner = W - pad * 2;
      const wBreath = inner * 0.36, wLung = inner * 0.24, wHeart = inner * 0.4;
      this.drawBreath(ctx, pad, y0 + 8, wBreath - 10, body, lantern, t);
      this.drawLung(ctx, pad + wBreath, y0 + 8, wLung - 10, body, t);
      this.drawHeart(ctx, pad + wBreath + wLung, y0 + 8, wHeart, body, t);
      ctx.restore();
    }

    label(ctx, text, x, y, color) {
      ctx.fillStyle = color || '#bfb39a';
      ctx.font = `12px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(text, x, y);
    }

    drawBreath(ctx, x, y, w, body, lantern, t) {
      const low = body.breath < 25;
      let status = body.holding ? '息を止めている' : '呼吸';
      if (body.state === 'gasp') status = '大きく吸い込んだ！';
      else if (body.state === 'cough') status = 'むせている';
      else if (body.state === 'faint') status = '—';
      this.label(ctx, status, x, y, body.state === 'gasp' || body.state === 'cough' ? '#f0c060' : undefined);
      const by = y + 20, bh = 14;
      ctx.fillStyle = '#211c16';
      ctx.fillRect(x, by, w, bh);
      const v = body.breath / 100;
      let color = body.holding ? '#bfe2ff' : '#7fa7c4';
      if (low && body.holding) color = Math.sin(t * 14) > 0 ? '#ff8a6a' : '#c0503a';
      ctx.fillStyle = color;
      ctx.fillRect(x, by, w * v, bh);
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.strokeRect(x + 0.5, by + 0.5, w - 1, bh - 1);

      // ランタン燃料（小さく）
      const fuel = lantern.fuel / GM.CONFIG.LIGHT.fuelMax;
      const fy = by + bh + 9;
      this.label(ctx, 'ランタン', x, fy - 2);
      ctx.fillStyle = '#211c16';
      ctx.fillRect(x + 56, fy + 2, w - 56, 6);
      ctx.fillStyle = fuel > 0.2 ? '#d89a48' : '#c0503a';
      ctx.fillRect(x + 56, fy + 2, (w - 56) * fuel, 6);
    }

    drawLung(ctx, x, y, w, body, t) {
      const pct = body.lung;
      this.label(ctx, '肺', x, y);
      // 肺の形：左右の葉と気管。汚れた分だけ下から黄土色に染まる
      const cx = x + 40, cy = y + 36, s = 1;
      const lobes = new Path2D();
      lobes.ellipse(cx - 11 * s, cy + 2, 10 * s, 17 * s, 0.12, 0, Math.PI * 2);
      lobes.ellipse(cx + 11 * s, cy + 2, 10 * s, 17 * s, -0.12, 0, Math.PI * 2);
      ctx.save();
      // 息を止めている間は少しふくらんで見える
      const swell = body.holding ? 1.06 : 1 + Math.sin(body.breathPhase * Math.PI * 2) * 0.03;
      ctx.translate(cx, cy);
      ctx.scale(swell, swell);
      ctx.translate(-cx, -cy);
      ctx.fillStyle = '#b77b7b';
      ctx.fill(lobes);
      ctx.clip(lobes);
      const fillH = 40 * (pct / 100);
      const g = ctx.createLinearGradient(0, cy + 20, 0, cy - 20);
      g.addColorStop(0, '#6e5a1c');
      g.addColorStop(1, '#c9a63a');
      ctx.fillStyle = g;
      ctx.fillRect(cx - 30, cy + 20 - fillH, 60, fillH);
      ctx.restore();
      ctx.strokeStyle = '#2a1f17';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 22);
      ctx.lineTo(cx, cy - 8);
      ctx.moveTo(cx, cy - 8);
      ctx.lineTo(cx - 6, cy - 2);
      ctx.moveTo(cx, cy - 8);
      ctx.lineTo(cx + 6, cy - 2);
      ctx.stroke();

      // 数値と段階
      const stage = pct < 25 ? '正常' : pct < 50 ? '軽度' : pct < 75 ? '中度' : pct < 90 ? '重度' : '危篤';
      const col = pct < 25 ? '#d8cfb8' : pct < 50 ? '#e8d070' : pct < 75 ? '#e8a040' : '#ff6a4a';
      ctx.fillStyle = col;
      ctx.font = `bold 20px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(`${Math.floor(pct)}%`, cx + 28, cy + 4);
      ctx.font = `12px ${FONT}`;
      ctx.fillText(stage, cx + 28, cy + 20);
    }

    drawHeart(ctx, x, y, w, body, t) {
      const hr = Math.round(body.hr);
      // 拍動に合わせて脈打つハート
      const beat = Math.exp(-body.sinceBeat * 12);
      const hx = x + 12, hy = y + 12;
      const size = 7 * (1 + beat * 0.35);
      ctx.fillStyle = body.state === 'faint' ? '#555' : hr > 140 ? '#ff4a3a' : '#e05a50';
      ctx.beginPath();
      ctx.moveTo(hx, hy + size * 0.9);
      ctx.bezierCurveTo(hx - size * 1.6, hy - size * 0.2, hx - size * 0.7, hy - size * 1.4, hx, hy - size * 0.5);
      ctx.bezierCurveTo(hx + size * 0.7, hy - size * 1.4, hx + size * 1.6, hy - size * 0.2, hx, hy + size * 0.9);
      ctx.fill();
      ctx.fillStyle = '#efe6d0';
      ctx.font = `bold 20px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(body.state === 'faint' ? '--' : String(hr), x + 26, y + 20);
      const numW = ctx.measureText('000').width;
      ctx.font = `12px ${FONT}`;
      ctx.fillStyle = '#bfb39a';
      ctx.fillText('bpm', x + 30 + numW, y + 20);

      // 心電図
      const gx = x, gy = y + 28, gw = w - 4, gh = 30;
      ctx.fillStyle = 'rgba(10,30,20,0.6)';
      ctx.fillRect(gx, gy, gw, gh);
      ctx.strokeStyle = 'rgba(80,160,110,0.15)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = 1; k < 6; k++) { const lx = gx + (gw * k) / 6; ctx.moveTo(lx, gy); ctx.lineTo(lx, gy + gh); }
      ctx.stroke();
      const n = this.ecg.length;
      ctx.strokeStyle = hr > 140 ? '#ff8a6a' : '#7cf0a0';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let k = 0; k < n; k++) {
        const v = this.ecg[(this.ecgPos + k) % n];
        const px = gx + (gw * k) / (n - 1);
        const py = gy + gh * 0.68 - v * gh * 0.6;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // 持ち物の枠（右上）と地図ボタン
    drawSlots(ctx, input, inv, body, t) {
      ctx.save();
      for (let i = 0; i < inv.slots.length; i++) {
        const b = input.buttons['slot' + i];
        if (!b) continue;
        const s = inv.slots[i];
        const x = b.x - b.w / 2, y = b.y - b.h / 2;
        const equipped = s && s.kind === 'mask' && inv.maskOn;
        ctx.fillStyle = b.id !== null ? 'rgba(255,255,255,0.18)' : 'rgba(10,8,6,0.65)';
        ctx.fillRect(x, y, b.w, b.h);
        ctx.strokeStyle = equipped ? '#cfe0a0' : 'rgba(220,200,160,0.35)';
        ctx.lineWidth = equipped ? 2.5 : 1.5;
        ctx.strokeRect(x + 0.5, y + 0.5, b.w - 1, b.h - 1);
        if (!input.touchMode) {
          ctx.fillStyle = 'rgba(220,210,190,0.55)';
          ctx.font = `11px ${FONT}`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillText(String(i + 1), x + 4, y + 3);
        }
        if (!s) continue;
        ctx.save();
        ctx.translate(b.x, b.y - 3);
        GM.drawItemIcon(ctx, s.kind, b.h * 0.55);
        ctx.restore();
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.font = `bold 12px ${FONT}`;
        ctx.fillStyle = '#efe6d0';
        if (s.count > 1 || s.kind === 'chalk') ctx.fillText(`×${s.count}`, x + b.w - 4, y + b.h - 2);
        if (s.kind === 'mask') {
          ctx.fillStyle = '#211c16';
          ctx.fillRect(x + 5, y + b.h - 7, b.w - 10, 4);
          ctx.fillStyle = s.dur > 25 ? '#a8c878' : '#e07050';
          ctx.fillRect(x + 5, y + b.h - 7, (b.w - 10) * (s.dur / 100), 4);
          if (equipped) {
            ctx.fillStyle = '#cfe0a0';
            ctx.font = `10px ${FONT}`;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillText('装備', x + (input.touchMode ? 4 : 14), y + 3);
          }
        }
      }
      // 酸素缶の残り時間
      if (body.oxygen > 0) {
        const b0 = input.buttons.slot0;
        ctx.fillStyle = '#bfe2ff';
        ctx.font = `bold 13px ${FONT}`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillText(`酸素 ${body.oxygen.toFixed(1)}秒`, input.buttons['slot' + (inv.slots.length - 1)].x + b0.w / 2, b0.y + b0.h / 2 + 6);
      }
      // 地図ボタン
      const mb = input.buttons.map;
      if (mb) {
        ctx.fillStyle = mb.id !== null ? 'rgba(255,255,255,0.18)' : 'rgba(10,8,6,0.65)';
        ctx.fillRect(mb.x - mb.w / 2, mb.y - mb.h / 2, mb.w, mb.h);
        ctx.strokeStyle = 'rgba(220,200,160,0.35)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(mb.x - mb.w / 2 + 0.5, mb.y - mb.h / 2 + 0.5, mb.w - 1, mb.h - 1);
        ctx.fillStyle = '#e8dcb8';
        ctx.font = `bold 13px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(input.touchMode ? '地図' : '地図 (Tab)', mb.x, mb.y);
      }
      ctx.restore();
    }

    // スマホ用：スティックとボタン
    drawTouch(ctx, input, body) {
      if (!input.touchMode) return;
      ctx.save();
      if (input.stick) {
        const r = input.stickRadius(), s = input.stick;
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.strokeStyle = 'rgba(255,255,255,0.3)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(s.ox, s.oy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        let dx = s.x - s.ox, dy = s.y - s.oy;
        const d = Math.hypot(dx, dy);
        if (d > r) { dx *= r / d; dy *= r / d; }
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath();
        ctx.arc(s.ox + dx, s.oy + dy, r * 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
      const labels = { hold: '息止め', run: '走る' };
      for (const [name, b] of Object.entries(input.buttons)) {
        if (!labels[name]) continue;
        const on = b.id !== null;
        const disabled = name === 'hold' && body.state !== 'normal' && body.state !== 'faint';
        ctx.fillStyle = on ? 'rgba(190,226,255,0.35)' : 'rgba(255,255,255,0.1)';
        ctx.strokeStyle = disabled ? 'rgba(255,120,90,0.5)' : 'rgba(255,255,255,0.4)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = disabled ? 'rgba(255,160,130,0.7)' : 'rgba(255,255,255,0.85)';
        ctx.font = `bold ${Math.round(b.r * 0.36)}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(labels[name] || name, b.x, b.y);
      }
      ctx.restore();
    }
  };
})();
