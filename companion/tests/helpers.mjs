import { FusionRuntime } from '../runtime.mjs';
import { DemoHost } from '../demo-host.mjs';
import { normalizeConfig } from '../config.mjs';
import { newState } from '../emotion-engine.mjs';
export const T0 = Date.parse('2026-12-10T12:00:00Z');
export function fixture(options = {}) {
  let time = options.now ?? T0;
  const aru = new DemoHost(() => time);
  const runtime = new FusionRuntime({ directory: '', aru, demo: true, memory: true, clock: () => time, log: () => {}, ...options });
  return { runtime, aru, now: () => time, advance: ms => time += ms };
}
export function base(patch = {}, now = T0) {
  const cfg = normalizeConfig(patch), state = newState(cfg, now);
  state.lastUser = { messageId: 'u1', conversationId: 'c1', at: now - 7200000 };
  state.silenceSince = now - 7200000;
  return { cfg, state };
}
