export type Quality = 'low' | 'medium' | 'high';

/** Global graphics settings, read by the world builder and the renderer. */
export const settings = {
  quality: 'medium' as Quality,
};

export const QUALITY = {
  low: { pixelRatio: 1, shadows: false, bloom: false, grass: 0, ao: false, post: false },
  medium: { pixelRatio: 1.25, shadows: true, bloom: true, grass: 9000, ao: false, post: true },
  high: { pixelRatio: 1.5, shadows: true, bloom: true, grass: 22000, ao: true, post: true },
};
