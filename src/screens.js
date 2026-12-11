// 画面：タイトル・ポーズ・気絶（ゲームオーバー）・脱出（クリア）
(function () {
  const GM = (window.GM = window.GM || {});
  const FONT = '"Hiragino Sans", "Noto Sans JP", "Yu Gothic", sans-serif';
  const SERIF = '"Hiragino Mincho ProN", "Noto Serif JP", "Yu Mincho", serif';

  const fmtTime = (sec) => {
    const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
    return `${m}分${String(s).padStart(2, '0')}秒`;
  };

  // 縦に並ぶボタンの配置
  function column(W, top, labels, width) {
    const w = Math.min(width || 300, W - 48), h = 52, gap = 14;
    return labels.map(([name, label], k) => ({ name, label, x: W / 2, y: top + k * (h + gap) + h / 2, w, h }));
  }

  GM.Screens = {
    fmtTime,

    // 画面ごとのボタン
    buttons(screen, W, H, ctx) {
      const sound = ctx.soundOn ? '音：オン' : '音：オフ';
      if (screen === 'title') {
        return column(W, H * 0.6, [['start', 'はじめる'], ['sound', sound]], 280);
      }
      if (screen === 'pause') {
        return column(W, H * 0.42, [['resume', 'つづける'], ['sound', sound], ['title', 'タイトルへ']], 280);
      }
      if (screen === 'faint') {
        return column(W, H * 0.6, [['retry', 'この階層からやり直す'], ['title', 'タイトルへ']], 300);
      }
      if (screen === 'clear') {
        return column(W, H * 0.66, [['again', 'もう一度'], ['title', 'タイトルへ']], 280);
      }
      return [];
    },

    drawButtons(g, list, input) {
      for (const b of list) {
        const ib = input.buttons['ui_' + b.name];
        const on = ib && ib.id !== null;
        const x = b.x - b.w / 2, y = b.y - b.h / 2;
        g.fillStyle = on ? 'rgba(232,217,106,0.35)' : 'rgba(20,16,10,0.75)';
        g.fillRect(x, y, b.w, b.h);
        g.strokeStyle = b.name === 'start' || b.name === 'resume' || b.name === 'retry' || b.name === 'again'
          ? 'rgba(232,217,106,0.85)' : 'rgba(220,200,160,0.4)';
        g.lineWidth = 2;
        g.strokeRect(x + 1, y + 1, b.w - 2, b.h - 2);
        g.fillStyle = '#efe6c8';
        g.font = `bold 18px ${FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(b.label, b.x, b.y + 1);
      }
    },

    drawTitle(g, W, H, t, touch) {
      // 暗く沈めて、黄色い霧の中に題字を浮かべる
      g.fillStyle = 'rgba(8,6,3,0.55)';
      g.fillRect(0, 0, W, H);
      const vg = g.createRadialGradient(W / 2, H * 0.4, Math.min(W, H) * 0.2, W / 2, H * 0.45, Math.hypot(W, H) * 0.6);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, 'rgba(0,0,0,0.8)');
      g.fillStyle = vg;
      g.fillRect(0, 0, W, H);

      const size = Math.min(84, W * 0.14);
      const y = H * 0.3;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `900 ${size}px ${SERIF}`;
      // にじむ黄色い光
      g.shadowColor = 'rgba(232,210,90,0.8)';
      g.shadowBlur = 28 + Math.sin(t * 1.4) * 8;
      g.fillStyle = '#e8d96a';
      g.fillText('GAS MAZE', W / 2, y);
      g.shadowBlur = 0;
      g.fillStyle = 'rgba(40,30,8,0.35)';
      g.fillText('GAS MAZE', W / 2 + 2, y + 3);
      g.fillStyle = '#f2e7a8';
      g.fillText('GAS MAZE', W / 2, y);

      g.font = `${Math.min(20, W * 0.042)}px ${SERIF}`;
      g.fillStyle = '#d8ccb0';
      g.fillText('黄色い霧の迷宮から、地上へ脱出せよ', W / 2, y + size * 0.85);

      // 遊び方
      const lines = touch
        ? ['ドラッグで移動　「息止め」長押しでガスを吸わない', '右上の枠でアイテム　肺が100%で気絶']
        : ['WASD で移動　Shift で走る　Space 長押しで息止め', 'マウスでランタン　1〜4 でアイテム　Tab で地図　Esc でポーズ'];
      g.font = `${Math.min(14, W * 0.032)}px ${FONT}`;
      g.fillStyle = 'rgba(200,190,165,0.85)';
      lines.forEach((l, k) => g.fillText(l, W / 2, H * 0.47 + k * 22));
      g.font = `12px ${FONT}`;
      g.fillStyle = 'rgba(180,170,150,0.6)';
      g.fillText('音が出ます（ボタンで切り替え）', W / 2, H * 0.47 + 52);
    },

    drawPause(g, W, H) {
      g.fillStyle = 'rgba(6,5,3,0.72)';
      g.fillRect(0, 0, W, H);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#efe6c8';
      g.font = `bold 34px ${SERIF}`;
      g.fillText('ポーズ', W / 2, H * 0.3);
    },

    drawFaint(g, W, H, info, t) {
      const a = Math.min(1, info.time / 1.2);
      g.fillStyle = `rgba(4,3,2,${0.75 * a})`;
      g.fillRect(0, 0, W, H);
      g.globalAlpha = a;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#d8c070';
      g.font = `bold 44px ${SERIF}`;
      g.fillText('気絶した', W / 2, H * 0.3);
      g.font = `15px ${FONT}`;
      g.fillStyle = '#c8bca0';
      g.fillText('黄色い霧が、意識を奪っていく……', W / 2, H * 0.3 + 44);
      g.font = `14px ${FONT}`;
      g.fillStyle = '#a89c80';
      g.fillText(`${info.floor}　経過 ${fmtTime(info.time0)}　やり直し ${info.retries}回`, W / 2, H * 0.3 + 80);
      g.globalAlpha = 1;
    },

    drawClear(g, W, H, info, t) {
      // 地上の朝の光
      const a = Math.min(1, info.time / 1.5);
      const sky = g.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, `rgba(250,236,200,${0.92 * a})`);
      sky.addColorStop(1, `rgba(190,210,220,${0.92 * a})`);
      g.fillStyle = sky;
      g.fillRect(0, 0, W, H);
      g.globalAlpha = a;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#3a3020';
      g.font = `bold 46px ${SERIF}`;
      g.fillText('地上へ脱出！', W / 2, H * 0.26);
      g.font = `16px ${FONT}`;
      g.fillStyle = '#5a4c34';
      g.fillText('久しぶりの、きれいな空気。', W / 2, H * 0.26 + 46);
      const rows = [
        ['かかった時間', fmtTime(info.time0)],
        ['やり直し', `${info.retries}回`],
        ['最後の肺の汚れ', `${Math.floor(info.lung)}%`],
        ['使ったアイテム', `${info.used}個`],
      ];
      g.font = `15px ${FONT}`;
      rows.forEach(([k, v], i) => {
        const y = H * 0.42 + i * 28;
        g.fillStyle = '#6a5c44';
        g.textAlign = 'right';
        g.fillText(k, W / 2 - 12, y);
        g.fillStyle = '#2a2014';
        g.textAlign = 'left';
        g.font = `bold 15px ${FONT}`;
        g.fillText(v, W / 2 + 12, y);
        g.font = `15px ${FONT}`;
      });
      g.globalAlpha = 1;
    },
  };
})();
