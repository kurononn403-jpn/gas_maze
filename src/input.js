// キーボードとマウスの入力
(function () {
  const GM = (window.GM = window.GM || {});

  GM.Input = class {
    constructor(canvas) {
      this.down = new Set();
      this.pressed = new Set(); // このフレームで押されたキー
      this.mouse = { x: 0, y: 0, down: false, clicked: false, movedAt: -1e9 };
      const block = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'];
      window.addEventListener('keydown', (e) => {
        if (block.includes(e.code)) e.preventDefault();
        if (!this.down.has(e.code)) this.pressed.add(e.code);
        this.down.add(e.code);
      });
      window.addEventListener('keyup', (e) => this.down.delete(e.code));
      window.addEventListener('blur', () => this.down.clear());
      const toCanvas = (e) => {
        const r = canvas.getBoundingClientRect();
        this.mouse.x = ((e.clientX - r.left) / r.width) * canvas.width;
        this.mouse.y = ((e.clientY - r.top) / r.height) * canvas.height;
      };
      canvas.addEventListener('mousemove', (e) => { toCanvas(e); this.mouse.movedAt = performance.now(); });
      canvas.addEventListener('mousedown', (e) => { toCanvas(e); this.mouse.down = true; this.mouse.clicked = true; });
      window.addEventListener('mouseup', () => { this.mouse.down = false; });
    }

    isDown(...codes) { return codes.some((c) => this.down.has(c)); }
    wasPressed(code) { return this.pressed.has(code); }

    moveVector() {
      let x = 0, y = 0;
      if (this.isDown('KeyA', 'ArrowLeft')) x -= 1;
      if (this.isDown('KeyD', 'ArrowRight')) x += 1;
      if (this.isDown('KeyW', 'ArrowUp')) y -= 1;
      if (this.isDown('KeyS', 'ArrowDown')) y += 1;
      const len = Math.hypot(x, y);
      return len ? { x: x / len, y: y / len } : { x: 0, y: 0 };
    }

    endFrame() {
      this.pressed.clear();
      this.mouse.clicked = false;
    }
  };
})();
