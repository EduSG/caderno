/**
 * O primeiro emoji do texto, inteiro (família, bandeira e tom de pele juntam
 * vários códigos). Vazio se o texto não começar por um.
 */
export function firstEmoji(text: string): string {
  const first = new Intl.Segmenter().segment(text.trim())[Symbol.iterator]().next().value?.segment ?? '';
  const isEmoji = /\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|⃣/u.test(first);
  return isEmoji && [...first].length <= 16 ? first : '';
}
