import { describe, expect, it } from 'vitest';
import { firstEmoji } from './emoji';

describe('firstEmoji', () => {
  it('mantém inteiros os emojis compostos', () => {
    for (const e of ['📚', '👨‍👩‍👧‍👦', '🇧🇷', '👍🏽', '✏️', '1️⃣']) expect(firstEmoji(`${e} resto`)).toBe(e);
  });
  it('pega só o primeiro', () => expect(firstEmoji(' 🚀🔥')).toBe('🚀'));
  it('recusa texto comum', () => {
    for (const t of ['', 'a', '12', '#', 'abc 📚']) expect(firstEmoji(t)).toBe('');
  });
});
