// Imagens que chegam por Ctrl+V ou arrastadas para a página.

/** Imagens da área de transferência ou do arraste. Alguns navegadores só as expõem em `items`. */
export function imageFiles(data: DataTransfer): File[] {
  let files = [...data.files];
  if (!files.length) files = [...data.items].filter((i) => i.kind === 'file').map((i) => i.getAsFile()).filter((f): f is File => !!f);
  return files.filter((f) => f.type.startsWith('image/'));
}

/**
 * Há texto de verdade junto com a imagem? Planilhas e editores copiam os dois, e
 * então quem está escrevendo quer o texto. Gerenciadores de arquivos mandam como
 * texto o caminho ou o nome do arquivo copiado: isso não conta.
 */
export function hasOwnText(text: string, files: { name: string }[]): boolean {
  return text
    .split('\n')
    .map((line) => line.trim())
    .some((line) => line && !line.startsWith('file://') && !files.some((f) => line === f.name || line.endsWith(`/${f.name}`)));
}
