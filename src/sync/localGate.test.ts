import { describe, expect, it } from 'vitest';
import { createLocalGate } from './localGate';

const tick = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};
function later() {
  let open = () => {};
  const promise = new Promise<void>((resolve) => (open = resolve));
  return { promise, open };
}

describe('the local gate', () => {
  it('a hold starts at once with no turn under way, and nests', async () => {
    const gate = createLocalGate();
    const order: string[] = [];
    const held = gate.hold(async () => {
      order.push('outer');
      await gate.hold(async () => void order.push('inner'));
    });
    expect(order).toEqual(['outer', 'inner']);
    await held;
  });

  it('a hold waits for the turn under way, and goes before every turn still waiting', async () => {
    const gate = createLocalGate();
    const order: string[] = [];
    const first = later();
    const turns = [
      gate.turn(async () => {
        order.push('turn 1');
        await first.promise;
        order.push('turn 1 ends');
      }),
      gate.turn(async () => void order.push('turn 2')),
    ];
    const held = gate.hold(async () => {
      await tick();
      order.push('hold');
    });
    await tick();
    expect(order).toEqual(['turn 1']);
    first.open();
    await Promise.all([...turns, held]);
    expect(order).toEqual(['turn 1', 'turn 1 ends', 'hold', 'turn 2']);
  });

  it('no turn starts until the last overlapping hold ends', async () => {
    const gate = createLocalGate();
    const a = later();
    const b = later();
    const holds = [gate.hold(() => a.promise), gate.hold(() => b.promise)];
    let ran = false;
    const turn = gate.turn(async () => void (ran = true));
    a.open();
    await tick();
    expect(ran).toBe(false);
    b.open();
    await Promise.all([...holds, turn]);
    expect(ran).toBe(true);
  });

  it('a failed hold or turn lets the next one go', async () => {
    const gate = createLocalGate();
    await expect(gate.turn(async () => Promise.reject(new Error('disk')))).rejects.toThrow('disk');
    await expect(gate.hold(async () => Promise.reject(new Error('gone')))).rejects.toThrow('gone');
    expect(await gate.turn(async () => 'next')).toBe('next');
    expect(await gate.hold(async () => 'then')).toBe('then');
  });
});
