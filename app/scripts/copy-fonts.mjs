// O Excalidraw busca fontes em um CDN por padrão; copiamos para funcionar offline.
import { cpSync } from 'node:fs';
cpSync('node_modules/@excalidraw/excalidraw/dist/prod/fonts', 'public/excalidraw/fonts', { recursive: true });
