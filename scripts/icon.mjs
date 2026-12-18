import png from "png2icons/lib/UPNG.js";

// Use the same rounded silhouette for native window, tray, Dock, ICNS and ICO.
export function desktopIcon(mark) {
  const source = png.decode(mark);
  const { width, height } = source;
  const pixels = new Uint8Array(png.toRGBA8(source)[0]);
  const radius = Math.min(width, height) * 0.23;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = Math.max(0, radius - Math.min(x + 0.5, width - x - 0.5));
      const dy = Math.max(0, radius - Math.min(y + 0.5, height - y - 0.5));
      const coverage = Math.max(
        0,
        Math.min(1, radius + 0.5 - Math.hypot(dx, dy)),
      );
      const alpha = 4 * (y * width + x) + 3;
      pixels[alpha] = Math.round(pixels[alpha] * coverage);
    }
  }
  return Buffer.from(png.encode([pixels.buffer], width, height, 0, [], true));
}
