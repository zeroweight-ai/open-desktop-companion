// A fixed camera, sized once from the neutral mesh. The character moves inside
// the frame, so the camera must not follow and cancel that movement.
export class AvatarFit {
  constructor([x, y, width, height]) {
    this.frame = { x: x + width / 2, y: y + height / 2, width, height };
  }
  measure(positions, width, height) {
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
      const unit = this.frame.height;
      const side = 0.13 * unit;
      this.body = { x: (left + right) / 2, bottom, height: bottom - top };
      this.bounds = {
        // Room to sway, lean and swing hair on both sides and above.
        width: right - left + 2 * side,
        // The art ends at the waist. Keep that edge just below the window, so
        // the character rises from it and can bob without floating.
        height: bottom - top + 0.09 * unit - 0.055 * unit,
        bottom: bottom - 0.055 * unit,
      };
      size = {
        width: this.bounds.width / unit,
        height: this.bounds.height / unit,
        side: side / unit,
      };
    }
    const scale = Math.min(
      width / this.bounds.width,
      height / this.bounds.height,
    );
    // Only an extreme pose reaches the edge. Follow it just enough to keep
    // the head and arms inside.
    const pad = this.frame.height * 0.012;
    const halfWidth = width / (2 * scale) - pad;
    const x =
      right - left > 2 * halfWidth
        ? (left + right) / 2
        : Math.max(right - halfWidth, Math.min(left + halfWidth, this.body.x));
    const halfHeight = height / (2 * scale);
    const y = Math.min(this.bounds.bottom - halfHeight, top - pad + halfHeight);
    return {
      size,
      pan: [x - this.frame.x, y - this.frame.y],
      zoom:
        scale / Math.min(width / this.frame.width, height / this.frame.height),
    };
  }
}
