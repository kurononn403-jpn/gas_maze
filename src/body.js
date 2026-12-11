// 体の状態：呼吸ゲージ・肺ゲージ（汚染度）・心拍数と、その相互作用（docs/DESIGN.md 4章）
(function () {
  const GM = (window.GM = window.GM || {});

  // 肺ゲージ（%）に対する段階の基準点。間は直線で補間してなめらかに変化させる
  const LUNG_POINTS = [0, 25, 50, 75, 90, 100];
  const lerpTable = (values, lung) => {
    for (let k = 0; k < LUNG_POINTS.length - 1; k++) {
      const a = LUNG_POINTS[k], b = LUNG_POINTS[k + 1];
      if (lung <= b) {
        const t = Math.max(0, (lung - a) / (b - a));
        return values[k] + (values[k + 1] - values[k]) * t;
      }
    }
    return values[values.length - 1];
  };

  GM.Body = class {
    constructor(snapshot) {
      this.breath = 100; // 呼吸ゲージ 0〜100
      this.lung = 0; // 肺ゲージ 0〜100
      this.hr = 70; // 心拍数
      this.holding = false;
      this.state = 'normal'; // normal / gasp（大きく吸い込む）/ cough（むせ込み）/ faint（気絶）
      this.stateTime = 0;
      this.breathPhase = 0; // 呼吸の周期 0〜1（吸う瞬間に 1 → 0）
      this.beatPhase = 0; // 心拍の周期 0〜1
      this.sinceBeat = 1; // 最後の拍動からの秒数（心電図・脈動に使う）
      this.gaspBoost = 0; // 大きく吸い込んだ直後の心拍の上乗せ
      this.coughTimer = 8;
      this.coughTime = 0; // 軽いせき込みの残り時間
      this.lastIntake = 0;
      this.oxygen = 0; // 酸素缶の残り時間
      this.cleanseLeft = 0; // 安全地帯で、これから減る肺ゲージ
      this.cleanseRate = 0;
      if (snapshot) Object.assign(this, snapshot);
    }

    snapshot() {
      return { breath: 100, lung: this.lung, hr: Math.min(this.hr, 90) };
    }

    // 段階ごとの効果（4.2節の表）
    effects() {
      const l = this.lung;
      return {
        vision: lerpTable([1, 0.85, 0.65, 0.45, 0.3, 0.25], l), // 視界の範囲
        bob: lerpTable([0, 2, 5, 9, 12, 14], l), // 上下の揺れ（px）
        bobNoise: lerpTable([0, 0, 0.1, 0.5, 0.8, 1], l), // 揺れの不規則さ
        sway: lerpTable([0, 0, 0, 0, 5, 8], l), // 左右の揺れ（危篤）
        accelExtra: lerpTable([0, 0.1, 0.25, 0.45, 0.7, 0.8], l), // 動き出しの遅れ（秒）
        speed: lerpTable([1, 1, 1, 0.8, 0.8, 0.75], l), // 最高速度
        edge: lerpTable([0, 0, 0.15, 0.45, 0.6, 0.7], l), // 画面の端の黄色い滲み
        desat: lerpTable([0, 0, 0, 0.1, 0.55, 0.75], l), // 色が抜ける
        flicker: lerpTable([0, 0, 0, 0, 0.25, 0.5], l), // 視界の明滅
        drift: lerpTable([0, 0, 0, 0, 0.35, 0.5], l), // 入力の方向のずれ（ラジアン）
      };
    }

    // ctx: { conc: 足元の濃度, holdInput: 息止めボタン, running, danger: 噴出が近い, mask: 吸い込み倍率 }
    update(dt, ctx) {
      const B = GM.CONFIG.BODY;
      const events = [];
      this.stateTime += dt;
      this.sinceBeat += dt;
      if (this.state === 'faint') return events;
      this.oxygen = Math.max(0, this.oxygen - dt);

      // ---- 状態の切り替え ----
      if (this.state === 'gasp' && this.stateTime >= B.gaspTime) {
        this.state = 'cough';
        this.stateTime = 0;
      } else if (this.state === 'cough' && this.stateTime >= B.coughTime) {
        this.state = 'normal';
        this.stateTime = 0;
      }

      // ---- 呼吸 ----
      const canHold = this.state === 'normal';
      const wasHolding = this.holding;
      this.holding = canHold && ctx.holdInput;
      const hrFactor = 1 + Math.max(0, this.hr - 90) * B.holdHrFactor;

      if (this.holding) {
        if (this.oxygen <= 0) this.breath -= B.holdDrain * hrFactor * dt;
        if (this.breath <= 0) {
          // 息が尽きた：大きく吸い込む
          this.breath = 0;
          this.holding = false;
          this.state = 'gasp';
          this.stateTime = 0;
          this.inhale(ctx, B.gaspIntake);
          this.breath = B.gaspRefill;
          this.gaspBoost = B.gaspHr;
          this.breathPhase = 0;
          events.push('gasp');
        }
      } else {
        if (wasHolding && this.state === 'normal') {
          // 自分で息止めをやめた：止めていた長さに応じて深く吸う
          this.inhale(ctx, 1 + (1 - this.breath / 100) * B.releaseIntake);
          this.breathPhase = 0;
          events.push('release');
        }
        this.breath = Math.min(100, this.breath + B.breathRecover * (1 - Math.min(1, ctx.conc) * 0.6) * dt);

        // 普段の呼吸：心拍が高く、肺が汚れているほど浅く速い
        if (this.state !== 'gasp') {
          const rate = B.respRate + (this.hr - 70) * 0.15 + this.lung * 0.08; // 回/分
          this.breathPhase += (rate / 60) * dt;
          if (this.breathPhase >= 1) {
            this.breathPhase -= 1;
            this.inhale(ctx, this.state === 'cough' ? 1.3 : 1);
            events.push('breath');
          }
        }
      }

      // きれいな空気の中での自然な回復（設定で 0 にしている）
      if (B.lungRecover > 0 && ctx.conc < B.cleanConc && !this.holding) {
        this.lung = Math.max(0, this.lung - B.lungRecover * (1 - ctx.conc / B.cleanConc) * dt);
      }
      // 安全地帯の新鮮な空気：決まった量だけ、数秒かけて減る
      if (this.cleanseLeft > 0) {
        const d = Math.min(this.cleanseLeft, this.cleanseRate * dt);
        this.cleanseLeft -= d;
        this.lung = Math.max(0, this.lung - d);
      }

      // 軽いせき込み（肺が25%以上）
      if (this.lung >= 25 && this.state === 'normal') {
        this.coughTimer -= dt * (0.5 + this.lung / 100);
        if (this.coughTimer <= 0) {
          this.coughTimer = 6 + Math.random() * 9;
          this.coughTime = 0.45;
          this.breath = Math.max(0, this.breath - 6);
          events.push('cough');
        }
      }
      this.coughTime = Math.max(0, this.coughTime - dt);

      // ---- 心拍 ----
      this.gaspBoost = Math.max(0, this.gaspBoost - B.gaspHr * dt / 5);
      let target = B.restHr;
      if (ctx.running) target += 40;
      if (this.holding) target += (1 - this.breath / 100) * 30;
      target += this.lung * 0.6;
      target += this.gaspBoost;
      if (ctx.danger) target += 20;
      if (ctx.safe) target -= 10;
      target = Math.min(B.maxHr, Math.max(60, target));
      const tau = target > this.hr ? 2.0 : 5.0;
      this.hr += (target - this.hr) * (1 - Math.exp(-dt / tau));
      this.beatPhase += (this.hr / 60) * dt;
      if (this.beatPhase >= 1) {
        this.beatPhase -= 1;
        this.sinceBeat = 0;
        events.push('beat');
      }

      if (this.lung >= 100) {
        this.lung = 100;
        this.state = 'faint';
        this.stateTime = 0;
        events.push('faint');
      }
      return events;
    }

    cleanse(amount, seconds) {
      this.cleanseLeft = amount;
      this.cleanseRate = amount / seconds;
    }

    useOxygen(seconds) {
      this.oxygen = seconds;
      this.breath = 100;
      if (this.state === 'cough') { this.state = 'normal'; this.stateTime = 0; }
    }

    inhale(ctx, size) {
      const B = GM.CONFIG.BODY;
      if (this.oxygen > 0) { this.lastIntake = 0; return; } // 酸素缶から吸っている
      const c = Math.max(0, ctx.conc - B.harmlessConc);
      const amount = c * B.intake * size * (ctx.mask || 1);
      this.lung = Math.min(100, this.lung + amount);
      this.lastIntake = amount;
    }

    // 操作の制限
    canMove() { return this.state !== 'gasp' && this.state !== 'faint'; }
    speedScale() {
      let s = this.effects().speed;
      if (this.state === 'cough') s *= 0.5;
      if (this.coughTime > 0) s *= 0.7;
      return s;
    }
  };
})();
