import type { SessionKind } from '@/engine/schedule';

/** One color per session kind (tokens in index.css); the light / Sunday sessions share one. */
export const KIND_COLOR: Record<SessionKind, string> = {
  push: 'var(--kind-push)',
  push_light: 'var(--kind-push)',
  pull: 'var(--kind-pull)',
  pull_light: 'var(--kind-pull)',
  upper: 'var(--kind-upper)',
  full_upper: 'var(--kind-upper)',
  legs: 'var(--kind-legs)',
  badminton: 'var(--kind-badminton)',
  walk: 'var(--kind-light)',
  zone2: 'var(--kind-light)',
  core: 'var(--kind-light)',
};
