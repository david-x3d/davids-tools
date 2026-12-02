type PngRequest = { pixels: ImageData; color: string; tolerance: number };

self.onmessage = ({ data }: MessageEvent<PngRequest>) => {
  const { pixels, color, tolerance } = data;
  const [red, green, blue] = [1, 3, 5].map((start) =>
    Number.parseInt(color.slice(start, start + 2), 16),
  );
  const rgba = pixels.data;
  const cutoff = tolerance * 2.55;
  const feather = 8;
  const cutoffSquared = cutoff ** 2 * 3;
  const outerSquared = (cutoff + feather) ** 2 * 3;
  const stride = pixels.width * 4;
  const progressInterval = Math.ceil(pixels.height / 100);
  for (let y = 0; y < pixels.height; y++) {
    for (let i = y * stride; i < (y + 1) * stride; i += 4) {
      if (!rgba[i + 3]) continue;
      const distanceSquared =
        (rgba[i] - red) ** 2 +
        (rgba[i + 1] - green) ** 2 +
        (rgba[i + 2] - blue) ** 2;
      if (distanceSquared <= cutoffSquared) rgba[i + 3] = 0;
      else if (distanceSquared < outerSquared)
        rgba[i + 3] *= (Math.sqrt(distanceSquared / 3) - cutoff) / feather;
    }
    if ((y + 1) % progressInterval === 0)
      postMessage({ progress: (y + 1) / pixels.height });
  }
  postMessage({ pixels }, { transfer: [rgba.buffer] });
};

export {};
