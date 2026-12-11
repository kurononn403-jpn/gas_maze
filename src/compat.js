// 古いブラウザ向けの補い（iOS 15 以前・古い Android など）
(function () {
  const proto = window.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype;
  if (proto && !proto.roundRect) {
    // 角の丸い四角形（半径は1つの数値だけ対応）
    proto.roundRect = function (x, y, w, h, r) {
      let rad = Array.isArray(r) ? r[0] || 0 : r || 0;
      rad = Math.max(0, Math.min(rad, Math.abs(w) / 2, Math.abs(h) / 2));
      this.moveTo(x + rad, y);
      this.lineTo(x + w - rad, y);
      this.arcTo(x + w, y, x + w, y + rad, rad);
      this.lineTo(x + w, y + h - rad);
      this.arcTo(x + w, y + h, x + w - rad, y + h, rad);
      this.lineTo(x + rad, y + h);
      this.arcTo(x, y + h, x, y + h - rad, rad);
      this.lineTo(x, y + rad);
      this.arcTo(x, y, x + rad, y, rad);
      this.closePath();
    };
  }
})();
