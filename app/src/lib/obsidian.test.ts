import { getSchema } from '@tiptap/core';
import LZString from 'lz-string';
import { describe, expect, it } from 'vitest';
import { textExtensions } from '../editor/extensions';
import { parseScene, planImport, stripComments, type VaultFile } from './obsidian';

const file = (path: string, content: string | Uint8Array = ''): VaultFile => ({
  path,
  modified: 1000,
  text: async () => String(content),
  bytes: async () => (typeof content === 'string' ? new TextEncoder().encode(content) : content),
});

const schema = getSchema(textExtensions());
/** todo documento gerado precisa ser aceito pelo editor, senão o conteúdo sumiria */
function validate(plan: Awaited<ReturnType<typeof planImport>>) {
  for (const page of plan.pages) {
    for (const b of page.blocks) if (b.type === 'text') schema.nodeFromJSON(b.data.doc).check();
  }
}

const scene = JSON.stringify({ elements: [{ id: '1', type: 'rectangle' }, { id: '2', isDeleted: true }], files: {} });
const excalidrawMd = (block: string) => `---\nexcalidraw-plugin: parsed\n---\n# Excalidraw Data\n\n## Embedded Files\nabcdef1234567890: [[foto.png]]\n\n%%\n## Drawing\n${block}\n%%`;

const everything = `---
tags: [Go, concorrência]
status: revisar
autor: Fulano
---
# Título com **negrito**, *itálico*, ~~riscado~~ e \`a<b & c\`

Linha um
linha dois com #tag-solta e [[Canais|os canais]] e [[Canais#Select]] e [[Não existe]].

- item
  - sub item com [site](https://exemplo.com) e [**forte link**](https://x.y)
- [ ] pendente
- [x] feita
- normal de novo

3. três
4. quatro

> [!warning] Cuidado
> corpo do aviso

> citação com
> \`\`\`go
> x := 1
> \`\`\`

| a | b |
|---|---|
| [[Canais\\|apelido]] |   |

\`\`\`go
// [[não é link]] #nao-e-tag %% fica %%
\`\`\`

%% comentário
escondido %%

Antes ![[foto.png|300]] depois

![[diagrama.excalidraw]]

<div>html cru</div>

- 
- **negrito \`com código\`**

---

![remota](https://exemplo.com/a.png)
`;

describe('importação do Obsidian', () => {
  const vault = [
    file('Go/Tudo.md', everything),
    file('Go/Canais.md', ''),
    file('Go/diagrama.excalidraw.md', excalidrawMd('```json\n' + scene + '\n```')),
    file('anexos/foto.png', new Uint8Array([137, 80, 78, 71])),
    file('solto.excalidraw', scene),
    file('.obsidian/app.json', '{}'),
    file('.trash/velha.md', 'lixo'),
    file('mapa.canvas', '{}'),
  ];

  it('gera documentos válidos e preserva o conteúdo', async () => {
    const plan = await planImport(vault);
    validate(plan);
    expect(plan.pages.map((p) => p.title).sort()).toEqual(['Canais', 'Go', 'Tudo', 'solto']);
    const page = plan.pages.find((p) => p.title === 'Tudo')!;
    const go = plan.pages.find((p) => p.title === 'Go')!;
    expect(page.parentId).toBe(go.id);
    expect(plan.pages.indexOf(go)).toBeLessThan(plan.pages.indexOf(page));
    expect(page.status).toBe('revisar');
    expect(page.tags.sort()).toEqual(['concorrência', 'go', 'tag-solta']);
    expect(page.blocks.map((b) => b.type)).toEqual(['text', 'text', 'image', 'drawing', 'text']);

    const all = JSON.stringify(page.blocks);
    for (const kept of ['a<b & c', 'autor', 'Fulano', 'Cuidado', 'html cru', '[[Não existe]]', '[[não é link]] #nao-e-tag %% fica %%', 'taskList', 'orderedList', 'apelido', 'depois', 'x := 1']) {
      expect(all).toContain(kept);
    }
    expect(all).not.toContain('escondido');
    const canais = plan.pages.find((p) => p.title === 'Canais')!.id;
    expect(all).toContain(`"id":"${canais}","title":"Canais","label":"os canais"`);
    expect(all).toContain('Canais › Select');
    const drawing = page.blocks.find((b) => b.type === 'drawing')!;
    expect(drawing.data.elements).toHaveLength(1);
    expect(drawing.data.files.abcdef1234567890.dataURL).toMatch(/^data:image\/png;base64,/);
    expect([...plan.images.keys()]).toEqual(['anexos/foto.png']);
    expect(plan.warnings.join('\n')).toMatch(/Não existe/);
    expect(plan.warnings.join('\n')).toMatch(/canvas/);
  });

  it('usa a nota da própria pasta como página da pasta', async () => {
    const plan = await planImport([file('Redes/Redes.md', 'índice'), file('Redes/TCP.md', 'x')]);
    expect(plan.pages).toHaveLength(2);
    expect(plan.pages[0]).toMatchObject({ title: 'Redes', parentId: null });
    expect(plan.pages[1]!.parentId).toBe(plan.pages[0]!.id);
  });

  it('lê desenho comprimido', () => {
    const packed = LZString.compressToBase64(scene).replace(/(.{20})/g, '$1\n');
    expect(parseScene(excalidrawMd('```compressed-json\n' + packed + '\n```')).elements).toHaveLength(1);
  });

  it('não remove %% de dentro de código', () => {
    expect(stripComments('a %%x%% b `%%y%%`')).toBe('a  b `%%y%%`');
  });
});

describe('markdown do Claude', () => {
  it('vira um documento válido do editor', async () => {
    const { markdownToDoc } = await import('./obsidian');
    const doc = markdownToDoc('Contexto curto.\n\n## Seção\n\n- um\n- [ ] tarefa\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```go\nfmt.Println("oi")\n```\n\n> nota com **negrito** e `código`');
    schema.nodeFromJSON(doc).check();
    const json = JSON.stringify(doc);
    for (const s of ['heading', 'bulletList', 'taskList', 'table', 'codeBlock', 'blockquote', 'fmt.Println']) expect(json).toContain(s);
  });

  it('liga [[Título]] às páginas do caderno pelo título ou pelo id', async () => {
    const { markdownToDoc } = await import('./obsidian');
    const pages = [
      { id: 'a1', title: 'CRUD com net/http + database/sql' },
      { id: 'b2', title: 'Design Patterns em Go' },
    ];
    const doc = markdownToDoc('Veja [[crud com net/http + database/sql]], [[Design Patterns em Go|os padrões]], [[b2]] e [[Não existe]].', pages);
    schema.nodeFromJSON(doc).check();
    const links = JSON.stringify(doc).match(/"type":"wikilink","attrs":\{[^}]*\}/g) ?? [];
    expect(links).toHaveLength(3);
    expect(links[0]).toContain('"id":"a1"');
    expect(links[1]).toContain('"label":"os padrões"');
    expect(links[2]).toContain('"id":"b2"');
    expect(JSON.stringify(doc)).toContain('[[Não existe]]');
  });
});
