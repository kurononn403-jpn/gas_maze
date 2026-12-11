// ガスの描画（M1：濃度を単色で塗るだけ。M2で「もくもく」表現にする）
(function () {
  const GM = (window.GM = window.GM || {});

  const LIGHT = [232, 217, 106]; // 薄いガス
  const DARK = [168, 144, 42]; // 濃いガス

  GM.GasRenderer = class {
    constructor(gas) {
      this.gas = gas;
      this.canvas = document.createElement('canvas');
      this.canvas.width = gas.GW;
      this.canvas.height = gas.GH;
      this.ctx = this.canvas.getContext('2d');
      this.image = this.ctx.createImageData(gas.GW, gas.GH);
    }

    // 濃度グリッドを低解像度の画像に書き込む
    update() {
      const c = this.gas.c, data = this.image.data;
      for (let i = 0; i < c.length; i++) {
        const v = Math.min(1, c[i]);
        const p = i * 4;
        data[p] = LIGHT[0] + (DARK[0] - LIGHT[0]) * v;
        data[p + 1] = LIGHT[1] + (DARK[1] - LIGHT[1]) * v;
        data[p + 2] = LIGHT[2] + (DARK[2] - LIGHT[2]) * v;
        data[p + 3] = 255 * Math.min(0.9, v * 1.05);
      }
      this.ctx.putImageData(this.image, 0, 0);
    }

    // ワールド座標で描く（拡大時の補間でなめらかに見える）
    draw(ctx) {
      const scale = this.gas.cellPx;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.canvas, 0, 0, this.gas.GW * scale, this.gas.GH * scale);
      ctx.restore();
    }
  };
})();
