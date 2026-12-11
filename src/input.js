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
      // スマホかどうか：指で触る端末なら、マウスとして届いた操作もタッチとして扱う
      // （アプリの中の表示では、指の操作がマウスの操作として届くことがある）
      const mq = (q) => !!(window.matchMedia && window.matchMedia(q).matches);
      this.coarse = mq('(pointer: coarse)') || mq('(hover: none)') ||
        ((navigator.maxTouchPoints || 0) > 0 && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent));
      this.touchMode = this.coarse;
      this.stick = null; // { id, ox, oy, x, y }
      this.buttons = {}; // name → { x, y, r, id }
      this.tapped = false;
      this.buttonPressed = new Set(); // このフレームで押されたボタン

      const block = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'];
      window.addEventListener('keydown', (e) => {
        if (block.includes(e.code)) e.preventDefault();
        if (!this.down.has(e.code)) this.pressed.add(e.code);
        this.down.add(e.code);
      });
      window.addEventListener('keyup', (e) => this.down.delete(e.code));
      window.addEventListener('blur', () => { this.down.clear(); this.releaseTouches(); });

      const opts = { passive: false };
      if (window.PointerEvent) {
        // Pointer Events：指・ペン・マウスをまとめて受け取る
        canvas.addEventListener('pointerdown', (e) => {
          if (!this.isTouchLike(e)) { this.mouseDown(e); return; }
          e.preventDefault();
          try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 対応していなくても続ける */ }
          this.touchDown('p' + e.pointerId, this.toCanvas(e, {}));
        }, opts);
        canvas.addEventListener('pointermove', (e) => {
          if (!this.isTouchLike(e)) { this.mouseMove(e); return; }
          e.preventDefault();
          this.touchMove('p' + e.pointerId, this.toCanvas(e, {}));
        }, opts);
        const up = (e) => {
          if (!this.isTouchLike(e)) { this.mouse.down = false; return; }
          this.touchUp('p' + e.pointerId);
        };
        canvas.addEventListener('pointerup', up);
        canvas.addEventListener('pointercancel', up);
        window.addEventListener('pointerup', up);
        // ページがスクロールしたり拡大したりしないようにする
        canvas.addEventListener('touchstart', (e) => e.preventDefault(), opts);
        canvas.addEventListener('touchmove', (e) => e.preventDefault(), opts);
      } else {
        // Pointer Events がない古いブラウザ
        canvas.addEventListener('mousemove', (e) => this.mouseMove(e));
        canvas.addEventListener('mousedown', (e) => this.mouseDown(e));
        window.addEventListener('mouseup', () => { this.mouse.down = false; });
        const each = (e, fn) => {
          e.preventDefault();
          for (const t of e.changedTouches) fn('t' + t.identifier, this.toCanvas(t, {}));
        };
        canvas.addEventListener('touchstart', (e) => each(e, (id, p) => this.touchDown(id, p)), opts);
        canvas.addEventListener('touchmove', (e) => each(e, (id, p) => this.touchMove(id, p)), opts);
        canvas.addEventListener('touchend', (e) => each(e, (id) => this.touchUp(id)), opts);
        canvas.addEventListener('touchcancel', (e) => each(e, (id) => this.touchUp(id)), opts);
      }
    }

    isTouchLike(e) {
      return e.pointerType === 'touch' || e.pointerType === 'pen' || !e.pointerType || this.coarse;
    }

    mouseMove(e) {
      this.toCanvas(e, this.mouse);
      this.mouse.movedAt = performance.now();
    }

    mouseDown(e) {
      this.toCanvas(e, this.mouse);
      this.mouse.down = true;
      this.mouse.clicked = true;
      const hit = this.hitButton(this.mouse, (b) => b.click);
      if (hit) this.buttonPressed.add(hit);
      else this.tapped = true;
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

    // 位置にあるボタンの名前（丸いボタンは r、四角いボタンは w/h）
    hitButton(p, filter) {
      for (const [name, b] of Object.entries(this.buttons)) {
        if (b.hidden || b.id !== null || (filter && !filter(b))) continue;
        const inside = b.w
          ? p.x >= b.x - b.w / 2 && p.x <= b.x + b.w / 2 && p.y >= b.y - b.h / 2 && p.y <= b.y + b.h / 2
          : Math.hypot(p.x - b.x, p.y - b.y) <= b.r * 1.25;
        if (inside) return name;
      }
      return null;
    }

    touchDown(id, p) {
      this.touchMode = true;
      // ボタンを優先する（少し大きめに判定）
      const hit = this.hitButton(p);
      if (hit) {
        this.buttons[hit].id = id;
        this.buttonPressed.add(hit);
        return;
      }
      this.tapped = true;
      // ボタン以外なら、画面のどこを触ってもスティックになる
      if (!this.stick) this.stick = { id, ox: p.x, oy: p.y, x: p.x, y: p.y };
    }

    touchMove(id, p) {
      if (!this.stick || this.stick.id !== id) return;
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

    touchUp(id) {
      if (this.stick && this.stick.id === id) this.stick = null;
      for (const b of Object.values(this.buttons)) if (b.id === id) b.id = null;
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
    pressedButton(name) { return this.buttonPressed.has(name); }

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
      this.buttonPressed.clear();
    }
  };
})();
