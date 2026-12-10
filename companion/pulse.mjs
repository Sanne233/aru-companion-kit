import { clamp } from './dimensions.mjs';
export function computePulse(state, now = Date.now()) {
  const d = state.drives, e = state.emotion;
  const drift = Math.sin(now / 97000) * 1.5 + Math.sin(now / 41000) * .8;
  const hr = Math.round(clamp(67 + (e.arousal - 30) * .24 + d.libido * .07 + d.anger * .08 + d.possess * .025 + drift, 48, 150));
  return { hr, breathing: hr >= 100 ? '偏急' : hr >= 85 ? '偏浅' : '平稳', simulated: true };
}
