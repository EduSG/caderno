/** O que um bloco de texto pode pedir para a página. */
export interface EditorActions {
  pageId: string;
  openPage(id: string): void;
  createPage(title: string): Promise<{ id: string; title: string }>;
  addBlock(type: 'drawing' | 'image' | 'text', anchorId: string, where: 'beside' | 'below'): void;
  makeCard(front: string, back: string, images?: { front: Blob; back: Blob }): void;
  /** onde a barra de formatação do bloco de texto em edição aparece (abaixo do cabeçalho da página) */
  formatBar: HTMLElement | null;
}
