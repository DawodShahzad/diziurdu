/**
 * Computes the target shrunk scale for a title logo rendered inside a fixed
 * bounding frame with `object-contain object-bottom-left`.
 *
 * Rules:
 * - If width-constrained (0% right empty space):
 *   - Top empty space >= 40% -> do NOT shrink (scale 1)
 *   - Otherwise -> full normal shrink (`normalShrunkScale`)
 * - If height-constrained (empty space on the right side of the logo frame):
 *   - Right empty space < 45% -> 100% of normal shrink (`normalShrunkScale`)
 *   - Right empty space 45%–55% -> 50% of normal shrink strength
 *   - Right empty space > 55% and <= 66% -> 33% of normal shrink strength
 *   - Right empty space > 66% -> do NOT shrink (scale 1)
 */
export function getLogoShrunkScale(
  naturalWidth: number,
  naturalHeight: number,
  frameWidth: number,
  frameHeight: number,
  normalShrunkScale: number
): number {
  if (
    !Number.isFinite(naturalWidth) ||
    !Number.isFinite(naturalHeight) ||
    !Number.isFinite(frameWidth) ||
    !Number.isFinite(frameHeight) ||
    naturalWidth <= 0 ||
    naturalHeight <= 0 ||
    frameWidth <= 0 ||
    frameHeight <= 0
  ) {
    return normalShrunkScale;
  }

  const normalShrinkStrength = Math.max(0, 1 - normalShrunkScale);
  const imgAspect = naturalWidth / naturalHeight;
  const frameAspect = frameWidth / frameHeight;

  if (imgAspect >= frameAspect) {
    // Width-constrained: rendered width === frameWidth, rendered height === frameWidth / imgAspect
    const topFreeRatio = 1 - frameAspect / imgAspect;
    if (topFreeRatio >= 0.4) {
      return 1;
    }
    return normalShrunkScale;
  }

  // Height-constrained: rendered height === frameHeight, rendered width === frameHeight * imgAspect
  const rightEmptyRatio = 1 - imgAspect / frameAspect;
  if (rightEmptyRatio > 0.66) {
    return 1;
  }
  if (rightEmptyRatio > 0.55) {
    return Number((1 - normalShrinkStrength * 0.33).toFixed(4));
  }
  if (rightEmptyRatio >= 0.45) {
    return Number((1 - normalShrinkStrength * 0.5).toFixed(4));
  }
  return normalShrunkScale;
}

export function shouldLogoShrinkInFrame(
  naturalWidth: number,
  naturalHeight: number,
  frameWidth: number,
  frameHeight: number
): boolean {
  return getLogoShrunkScale(naturalWidth, naturalHeight, frameWidth, frameHeight, 0.7) < 0.999;
}
