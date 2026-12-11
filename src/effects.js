// 画面効果：視界の揺れ・狭まり・黄色い滲み・色抜け・明滅・脈動・白飛び・吹き出し
(function () {
  const GM = (window.GM = window.GM || {});

  GM.Effects = class {
    constructor() {
      this.flash = 0; // 大きく吸い込んだときの黄色い白飛び
      this.pulse = 0; // 心拍の脈動
      this.shake = 0; // 揺れ（落盤）
      this.texts = []; // 「ゴホッ」などの吹き出し
      this.noise = GM.makeNoise(99);
      this.time = 0;
    }

    onEvent(name, body, player) {
      if (name === 'gasp') {
        this.flash = 1;
        this.say(player, 'ゼェッ！', '#ffe27a', 1.4);
      } else if (name === 'cough') {
        this.say(player, 'ゴホッ', '#e8d070', 1.0);
      } else if (name === 'release') {
        if (body.breath < 60) this.say(player, 'はぁっ', '#cfe6ff', 0.8);
      } else if (name === 'beat') {
        if (body.hr > 140) this.pulse = 1;
      } else if (name === 'faint') {
        this.say(player, '……', '#bbb', 2);
      }
    }

    say(player, text, color, life) {
      // 出たばかりの吹き出しと重ならないように、上へずらす
      const recent = this.texts.filter((tx) => tx.age < 0.6).length;
      this.texts.push({ x: player.x, y: player.y - 18 - recent * 17, text, color, age: 0, life });
    }

    update(dt) {
      this.time += dt;
      this.flash = Math.max(0, this.flash - dt / 0.7);
      this.pulse = Math.max(0, this.pulse - dt / 0.18);
      this.shake = Math.max(0, this.shake - dt * 1.5);
      for (const tx of this.texts) { tx.age += dt; tx.y -= dt * 18; }
      this.texts = this.texts.filter((tx) => tx.age < tx.life);
    }

    // カメラのずれ：呼吸に合わせた上下の揺れ（息を止めていると止まる）＋不規則な揺れ
    cameraOffset(body) {
      const e = body.effects(), t = this.time;
      const breathWave = Math.sin(body.breathPhase * Math.PI * 2);
      const n = (this.noise(t * 1.7, 3.3) - 0.5) * 2;
      let y = e.bob * (breathWave * (1 - e.bobNoise) + n * e.bobNoise);
      let x = e.sway * Math.sin(t * 0.9 + Math.sin(t * 0.37) * 2);
      if (body.state === 'gasp') y += Math.sin(t * 40) * 3 * (1 - body.stateTime);
      if (body.state === 'cough') x += Math.sin(t * 33) * 2;
      if (this.shake > 0) {
        x += (this.noise(t * 25, 5.5) - 0.5) * 14 * this.shake;
        y += (this.noise(7.7, t * 25) - 0.5) * 14 * this.shake;
      }
      return { x, y };
    }

    // 脈動の拡大率
    zoom() {
      return 1 + this.pulse * 0.012;
    }

    // 入力の方向のずれ（危篤のときのふらつき）
    drift(body) {
      const e = body.effects();
      if (!e.drift) return 0;
      return (this.noise(this.time * 0.6, 8.1) - 0.5) * 2 * e.drift;
    }

    // 世界の上に重ねる効果（HUDより下）
    drawOverlay(ctx, W, H, body, playerScreen) {
      const e = body.effects(), t = this.time;
      ctx.save();

      // 色が抜ける
      if (e.desat > 0) {
        ctx.globalCompositeOperation = 'saturation';
        ctx.fillStyle = `rgba(128,128,128,${e.desat})`;
        ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'source-over';
      }

      const minDim = Math.min(W, H), far = Math.hypot(W, H);
      const px = playerScreen.x, py = playerScreen.y;

      // 画面の端が黄色く滲む（自分を中心に、暗くする前に重ねる）
      if (e.edge > 0) {
        const wob = 1 + 0.06 * Math.sin(t * 1.3);
        const eg = ctx.createRadialGradient(px, py, minDim * 0.22 * wob * e.vision, px, py, far * 0.6);
        eg.addColorStop(0, 'rgba(190,160,40,0)');
        eg.addColorStop(1, `rgba(190,160,40,${e.edge * 0.6})`);
        ctx.fillStyle = eg;
        ctx.fillRect(0, 0, W, H);
      }

      // 視界が狭まる：自分を中心に周りを暗くする
      const inner = minDim * 0.42 * e.vision, outer = far * 0.55 * e.vision + minDim * 0.12;
      const vg = ctx.createRadialGradient(px, py, inner, px, py, outer);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, `rgba(0,0,0,${0.12 + (1 - e.vision) * 0.7})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);

      // 息が尽きかけ：周りが赤黒く脈打つ
      if (body.holding && body.breath < 30) {
        const k = (1 - body.breath / 30) * (0.55 + 0.45 * Math.sin(t * 9));
        const rg = ctx.createRadialGradient(W / 2, H / 2, minDim * 0.25, W / 2, H / 2, Math.hypot(W, H) * 0.55);
        rg.addColorStop(0, 'rgba(60,0,0,0)');
        rg.addColorStop(1, `rgba(60,0,0,${0.55 * k})`);
        ctx.fillStyle = rg;
        ctx.fillRect(0, 0, W, H);
      }

      // 危篤：視界が明滅する
      if (e.flicker > 0) {
        const n = this.noise(t * 6, 1.1);
        if (n > 0.62) {
          ctx.fillStyle = `rgba(0,0,0,${Math.min(0.9, (n - 0.62) * 2.5 * e.flicker * 2)})`;
          ctx.fillRect(0, 0, W, H);
        }
      }

      // 大きく吸い込んだ瞬間の黄色い白飛び
      if (this.flash > 0) {
        ctx.fillStyle = `rgba(255,240,150,${this.flash * 0.75})`;
        ctx.fillRect(0, 0, W, H);
      }

      // 気絶：暗転
      if (body.state === 'faint') {
        ctx.fillStyle = `rgba(0,0,0,${Math.min(0.85, body.stateTime * 0.6)})`;
        ctx.fillRect(0, 0, W, H);
      }
      ctx.restore();
    }

    // 吹き出し（ワールド座標）
    drawTexts(ctx) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 15px "Hiragino Sans", "Noto Sans JP", sans-serif';
      for (const tx of this.texts) {
        const a = Math.min(1, (tx.life - tx.age) / 0.4, tx.age / 0.08);
        ctx.globalAlpha = Math.max(0, a);
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.strokeText(tx.text, tx.x, tx.y);
        ctx.fillStyle = tx.color;
        ctx.fillText(tx.text, tx.x, tx.y);
      }
      ctx.restore();
    }
  };
})();
