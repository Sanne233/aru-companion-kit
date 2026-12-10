// The fusion engine is an independent implementation. See docs/SOURCES.md.
export const DIMENSIONS = Object.freeze({
  possess: { name: '想念与靠近', baseline: 25, growthPerHour: 12, decayHalfLifeHours: 0, silenceAfterMinutes: 30, threshold: 85, naturalCeiling: 100, nightMultiplier: 2 / 3, canInitiate: true },
  monitor: { name: '牵挂', baseline: 20, growthPerHour: 4, decayHalfLifeHours: 0, silenceAfterMinutes: 90, threshold: 80, naturalCeiling: 90, nightMultiplier: .5, canInitiate: true },
  share: { name: '分享欲', baseline: 20, growthPerHour: 3, decayHalfLifeHours: 0, silenceAfterMinutes: 60, threshold: 75, naturalCeiling: 85, nightMultiplier: .5, canInitiate: true },
  libido: { name: '情欲', baseline: 0, growthPerHour: 0, decayHalfLifeHours: 3, silenceAfterMinutes: 0, threshold: 90, naturalCeiling: 100, nightMultiplier: 1, canInitiate: false },
  curiosity: { name: '好奇', baseline: 20, growthPerHour: 1, decayHalfLifeHours: 0, silenceAfterMinutes: 120, threshold: 80, naturalCeiling: 65, nightMultiplier: .5, canInitiate: false },
  boredom: { name: '无聊', baseline: 15, growthPerHour: 6, decayHalfLifeHours: 0, silenceAfterMinutes: 210, threshold: 72, naturalCeiling: 100, nightMultiplier: .5, canInitiate: true },
  duty: { name: '行动力', baseline: 20, growthPerHour: 1, decayHalfLifeHours: 0, silenceAfterMinutes: 120, threshold: 80, naturalCeiling: 60, nightMultiplier: .5, canInitiate: false },
  reflection: { name: '反思', baseline: 15, growthPerHour: .5, decayHalfLifeHours: 0, silenceAfterMinutes: 180, threshold: 80, naturalCeiling: 55, nightMultiplier: .5, canInitiate: false },
  grieve: { name: '难过', baseline: 0, growthPerHour: 0, decayHalfLifeHours: 10, silenceAfterMinutes: 30, threshold: 65, naturalCeiling: 100, nightMultiplier: 1, canInitiate: true },
  anger: { name: '烦躁与生气', baseline: 0, growthPerHour: 0, decayHalfLifeHours: 6, silenceAfterMinutes: 30, threshold: 68, naturalCeiling: 100, nightMultiplier: 1, canInitiate: true },
  favored: { name: '想被偏爱', baseline: 0, growthPerHour: 0, decayHalfLifeHours: 12, silenceAfterMinutes: 30, threshold: 75, naturalCeiling: 100, nightMultiplier: 1, canInitiate: true },
});
export const DRIVE_KEYS = Object.freeze(Object.keys(DIMENSIONS));
export const NEGATIVE = new Set(['anger', 'grieve', 'favored']);
export const clamp = (n, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, Number.isFinite(n) ? n : lo));
export const round = n => Math.round(n * 1000) / 1000;
