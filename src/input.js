// 入力：キーボード・マウス・タッチ（スマホ）
(function () {
  const GM = (window.GM = window.GM || {});

  GM.Input = class {
    constructor(canvas) {
      this.canvas = canvas;
      this.down = new Set();
      this.pressed = new Set(); // このフレームで押されたキー
      this.mouse = { x: 0, y: 0, down: false, clicked: false, movedAt: -1e9 };

      // タッチ操作
      this.touchMode = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
      this.stick = null; // { id, ox, oy, x, y }
      this.buttons = {}; // name → { x, y, r, id }
      this.tapped = false;

      const block = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'];
      window.addEventListener('keydown', (e) => {
        if (block.includes(e.code)) e.preventDefault();
        if (!this.down.has(e.code)) this.pressed.add(e.code);
        this.down.add(e.code);
      });
      window.addEventListener('keyup', (e) => this.down.delete(e.code));
      window.addEventListener('blur', () => { this.down.clear(); this.releaseTouches(); });

      canvas.addEventListener('mousemove', (e) => {
        this.toCanvas(e, this.mouse);
        this.mouse.movedAt = performance.now();
      });
      canvas.addEventListener('mousedown', (e) => {
        this.toCanvas(e, this.mouse);
        this.mouse.down = true;
        this.mouse.clicked = true;
        this.tapped = true;
      });
      window.addEventListener('mouseup', () => { this.mouse.down = false; });

      const opts = { passive: false };
      canvas.addEventListener('touchstart', (e) => this.onTouchStart(e), opts);
      canvas.addEventListener('touchmove', (e) => this.onTouchMove(e), opts);
      canvas.addEventListener('touchend', (e) => this.onTouchEnd(e), opts);
      canvas.addEventListener('touchcancel', (e) => this.onTouchEnd(e), opts);
    }

    toCanvas(e, out) {
      const r = this.canvas.getBoundingClientRect();
      out.x = ((e.clientX - r.left) / r.width) * this.canvas.width;
      out.y = ((e.clientY - r.top) / r.height) * this.canvas.height;
      return out;
    }

    // 画面上のボタンの位置（main.js が画面の大きさに合わせて決める）
    setButtons(layout) {
      for (const [name, b] of Object.entries(layout)) {
        const old = this.buttons[name];
        this.buttons[name] = { ...b, id: old ? old.id : null };
      }
    }

    onTouchStart(e) {
      e.preventDefault();
      this.touchMode = true;
      this.tapped = true;
      for (const t of e.changedTouches) {
        const p = this.toCanvas(t, {});
        // ボタンを優先する（少し大きめに判定）
        let hit = null;
        for (const [name, b] of Object.entries(this.buttons)) {
          if (b.id === null && Math.hypot(p.x - b.x, p.y - b.y) <= b.r * 1.25) { hit = name; break; }
        }
        if (hit) { this.buttons[hit].id = t.identifier; continue; }
        // 画面の左側（6割）はどこを触ってもスティックになる
        if (!this.stick && p.x < this.canvas.width * 0.6) {
          this.stick = { id: t.identifier, ox: p.x, oy: p.y, x: p.x, y: p.y };
        }
      }
    }

    onTouchMove(e) {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (this.stick && t.identifier === this.stick.id) {
          const p = this.toCanvas(t, {});
          this.stick.x = p.x;
          this.stick.y = p.y;
          // 指が大きく離れたら、スティックの中心が指を追いかける
          const max = this.stickRadius();
          const dx = p.x - this.stick.ox, dy = p.y - this.stick.oy, d = Math.hypot(dx, dy);
          if (d > max * 1.6) {
            this.stick.ox = p.x - (dx / d) * max * 1.6;
            this.stick.oy = p.y - (dy / d) * max * 1.6;
          }
        }
      }
    }

    onTouchEnd(e) {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (this.stick && t.identifier === this.stick.id) this.stick = null;
        for (const b of Object.values(this.buttons)) if (b.id === t.identifier) b.id = null;
      }
    }

    releaseTouches() {
      this.stick = null;
      for (const b of Object.values(this.buttons)) b.id = null;
    }

    stickRadius() {
      return Math.min(this.canvas.width, this.canvas.height) * 0.09 + 20;
    }

    isDown(...codes) { return codes.some((c) => this.down.has(c)); }
    wasPressed(code) { return this.pressed.has(code); }
    button(name) { return !!(this.buttons[name] && this.buttons[name].id !== null); }

    holdBreath() { return this.isDown('Space') || this.button('hold'); }
    running() { return this.isDown('ShiftLeft', 'ShiftRight') || this.button('run'); }

    moveVector() {
      let x = 0, y = 0;
      if (this.isDown('KeyA', 'ArrowLeft')) x -= 1;
      if (this.isDown('KeyD', 'ArrowRight')) x += 1;
      if (this.isDown('KeyW', 'ArrowUp')) y -= 1;
      if (this.isDown('KeyS', 'ArrowDown')) y += 1;
      const len = Math.hypot(x, y);
      if (len) return { x: x / len, y: y / len };
      if (this.stick) {
        // スティック：倒した量に応じてゆっくり〜普通に歩く
        const max = this.stickRadius();
        const dx = this.stick.x - this.stick.ox, dy = this.stick.y - this.stick.oy;
        const d = Math.hypot(dx, dy);
        if (d < max * 0.18) return { x: 0, y: 0 };
        const m = Math.min(1, (d - max * 0.18) / (max * 0.6)) * 0.6 + 0.4;
        return { x: (dx / d) * m, y: (dy / d) * m };
      }
      return { x: 0, y: 0 };
    }

    endFrame() {
      this.pressed.clear();
      this.mouse.clicked = false;
      this.tapped = false;
    }
  };
})();
