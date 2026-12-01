import { describe, expect, it } from 'vitest';
import { hasOwnText } from './images';

describe('hasOwnText', () => {
  const files = [{ name: 'foto.png' }];
  it('ignora o nome e o caminho do próprio arquivo', () => {
    for (const t of ['', 'foto.png', '/home/x/foto.png', 'file:///home/x/foto.png\n']) expect(hasOwnText(t, files)).toBe(false);
  });
  it('reconhece texto copiado junto com a imagem', () => expect(hasOwnText('célula A1\tcélula B1', files)).toBe(true));
});
