export type FrameTechnicalMetrics = {
  perceptualHash: string;
  brightness: number;
  blackFrameRatio: number;
  sharpness: number;
  temporalDifference?: number;
  qualityScore: number;
};

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value));
}

function validatePixels(pixels: Uint8Array, width: number, height: number, previous?: Uint8Array) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new RangeError("frame dimensions must be positive integers");
  }
  if (pixels.length !== width * height) throw new RangeError("grayscale buffer size does not match dimensions");
  if (previous && previous.length !== pixels.length) throw new RangeError("previous grayscale buffer size does not match");
}

function averageHash(pixels: Uint8Array) {
  const samples = Array.from({ length: 64 }, (_, index) =>
    pixels[Math.min(pixels.length - 1, Math.floor(index * pixels.length / 64))] ?? 0
  );
  const average = samples.reduce((total, value) => total + value, 0) / samples.length;
  let hash = "";
  for (let index = 0; index < samples.length; index += 4) {
    const nibble = samples.slice(index, index + 4).reduce(
      (value, sample) => (value << 1) | (sample >= average ? 1 : 0),
      0,
    );
    hash += nibble.toString(16);
  }
  return hash;
}

function sharpnessScore(pixels: Uint8Array, width: number, height: number) {
  if (width < 3 || height < 3) return 0;
  let total = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const index = y * width + x;
      const laplacian = 4 * pixels[index]!
        - pixels[index - 1]!
        - pixels[index + 1]!
        - pixels[index - width]!
        - pixels[index + width]!;
      total += Math.abs(laplacian);
      count += 1;
    }
  }
  return clamp01(total / Math.max(1, count) / 510);
}

function temporalDifference(pixels: Uint8Array, previous: Uint8Array) {
  const differences = Array.from(pixels, (value, index) => Math.abs(value - previous[index]!)).sort((a, b) => a - b);
  const percentileIndex = Math.min(differences.length - 1, Math.floor(differences.length * 0.9));
  return clamp01((differences[percentileIndex] ?? 0) / 255);
}

export function computeFrameTechnicalMetrics(
  pixels: Uint8Array,
  width: number,
  height: number,
  previous?: Uint8Array,
): FrameTechnicalMetrics {
  validatePixels(pixels, width, height, previous);
  const brightness = pixels.reduce((total, value) => total + value, 0) / pixels.length / 255;
  const blackFrameRatio = pixels.filter((value) => value <= 16).length / pixels.length;
  const sharpness = sharpnessScore(pixels, width, height);
  const exposureScore = clamp01(1 - Math.abs(brightness - 0.5) * 2);
  return {
    perceptualHash: averageHash(pixels),
    brightness: clamp01(brightness),
    blackFrameRatio: clamp01(blackFrameRatio),
    sharpness,
    temporalDifference: previous ? temporalDifference(pixels, previous) : undefined,
    qualityScore: clamp01(sharpness * 0.55 + exposureScore * 0.35 + (1 - blackFrameRatio) * 0.1),
  };
}
