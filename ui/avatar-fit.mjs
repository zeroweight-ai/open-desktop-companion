// Size the native window once from the neutral mesh. A moving vertex must
// never resize the window while WebGL is drawing into it.
export class AvatarFit {
  constructor([x, y, width, height]) {
    this.frame = { x: x + width / 2, y: y + height / 2, width, height };
  }
  measure(positions, [dx, dy], width, height) {
    let left = Infinity,
      right = -Infinity,
      top = Infinity,
      bottom = -Infinity;
    for (let i = 0; i < positions.length; i += 2) {
      const x = positions[i],
        y = positions[i + 1];
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    let size;
    if (!this.bounds) {
      this.center = { x: (left + right) / 2, y: (top + bottom) / 2 };
      // Reserve room for hair swing, shoulder motion and speech tracking.
      this.bounds = {
        width: right - left + 0.12 * this.frame.height,
        height: bottom - top + 0.08 * this.frame.height,
      };
      size = {
        width: this.bounds.width / this.frame.height,
        height: this.bounds.height / this.frame.height,
      };
    }
    // Limit camera drift before changing scale. Only an oversized mesh
    // needs a wider field of view, independent of the requested pan.
    const pad = this.frame.height * 0.012;
    const scale = Math.min(
      width / Math.max(this.bounds.width, right - left + 2 * pad),
      height / Math.max(this.bounds.height, bottom - top + 2 * pad),
    );
    const halfWidth = width / (2 * scale) - pad;
    const halfHeight = height / (2 * scale) - pad;
    const x = Math.max(
      right - halfWidth,
      Math.min(left + halfWidth, this.center.x + dx),
    );
    const y = Math.max(
      bottom - halfHeight,
      Math.min(top + halfHeight, this.center.y + dy),
    );
    return {
      size,
      pan: [x - this.frame.x, y - this.frame.y],
      zoom:
        scale / Math.min(width / this.frame.width, height / this.frame.height),
    };
  }
}
