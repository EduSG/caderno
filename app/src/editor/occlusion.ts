// Cartão de ocultação: duas fotos do desenho, uma com o trecho selecionado
// coberto (pergunta) e outra com ele contornado (resposta).
type Lib = typeof import('./excalidraw');

export interface Occlusion {
  answer: string;
  images: { front: Blob; back: Blob };
}

const MARGIN = 6;

export async function occlusionImages(lib: Lib, excalidraw: any): Promise<Occlusion> {
  const elements: any[] = [...excalidraw.getSceneElements()];
  const chosen = excalidraw.getAppState().selectedElementIds;
  // o texto preso a uma caixa ou seta faz parte dela
  const selected = elements.filter((e) => chosen[e.id] || (e.containerId && chosen[e.containerId]));
  if (!selected.length) throw new Error('selecione o que quer esconder');
  const [x1, y1, x2, y2] = lib.getCommonBounds(selected as any);
  const box = (fill: string) =>
    lib.convertToExcalidrawElements([
      {
        type: 'rectangle',
        x: x1 - MARGIN,
        y: y1 - MARGIN,
        width: x2 - x1 + MARGIN * 2,
        height: y2 - y1 + MARGIN * 2,
        strokeColor: '#b7791f',
        backgroundColor: fill,
        fillStyle: 'solid',
        strokeWidth: 2,
        roughness: 0,
      },
    ])[0]!;
  const render = (overlay: any) =>
    lib.exportToBlob({
      elements: [...elements, overlay],
      files: excalidraw.getFiles(),
      mimeType: 'image/png',
      appState: { exportBackground: true, viewBackgroundColor: '#ffffff', exportWithDarkMode: true },
      exportPadding: 16,
      getDimensions: (width: number, height: number) => {
        const scale = Math.min(2, 2400 / Math.max(width, height));
        return { width: width * scale, height: height * scale, scale };
      },
    });
  const answer = selected
    .map((e) => e.customData?.code ?? e.originalText ?? e.text ?? '')
    .filter(Boolean)
    .join('\n');
  return {
    answer: answer || 'Veja o diagrama.',
    images: { front: await render(box('#ffd666')), back: await render(box('transparent')) },
  };
}
