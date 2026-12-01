import { vi } from 'vitest';

/**
 * The own-key AI is hidden in a release build and in builds from main (`platform/ownKeyAi.ts`, k-0597, k-0666), but its tests exercise
 * the code that is kept, so every test file sees the switch on. `platform/ownKeyAi.test.ts` pins the
 * real value and the hidden behaviour with `vi.doMock`.
 */
vi.mock('@/platform/ownKeyAi', () => ({ OWN_KEY_AI_ENABLED: true }));
