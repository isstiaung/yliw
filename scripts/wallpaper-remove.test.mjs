import { describe, expect, it } from 'vitest';
import { recordIdFor, removalOf } from './wallpaper-remove.mjs';
import { newSecret, recordIdOf } from '../src/wallpaper/codec';

describe('recordIdFor', () => {
  it('finds the same record the server does, from an address or the secret alone', async () => {
    const secret = newSecret();
    const id = await recordIdOf(secret);
    expect(recordIdFor(`https://yliw.example/w/${secret}.png?size=1179x2556&for=lock&tz=Asia/Kolkata`)).toBe(id);
    expect(recordIdFor(`https://yliw.example/w/${secret}.png`)).toBe(id);
    expect(recordIdFor(` ${secret}\n`)).toBe(id);
  });

  it.each(['', 'https://yliw.example/', 'https://yliw.example/w/short.png', 'not an address'])('refuses %j', address => {
    expect(recordIdFor(address)).toBeNull();
  });
});

describe('removalOf', () => {
  it('removes that record and nothing else', async () => {
    const id = await recordIdOf(newSecret());
    expect(removalOf(id)).toBe(`DELETE FROM wallpapers WHERE id = '${id}'`);
  });

  it.each(['', "x' OR '1'='1", "a".repeat(42), `${'a'.repeat(43)}'`, `${'a'.repeat(43)}; DROP TABLE wallpapers`])('refuses %j', id => {
    expect(() => removalOf(id)).toThrow();
  });
});
