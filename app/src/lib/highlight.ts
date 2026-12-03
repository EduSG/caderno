// Realce de código compartilhado pelo editor e pelos blocos de código do Excalidraw.
// A gramática de Go do highlight.js só marca palavras-chave, números e strings, e o
// código fica quase todo na cor do texto. Aqui ela ganha chamadas de função,
// operadores e pontuação.
import go from 'highlight.js/lib/languages/go';
import nginx from 'highlight.js/lib/languages/nginx';
import { common, createLowlight } from 'lowlight';

type Grammar = typeof go;

// palavras que vêm antes de "(" sem serem chamadas, e funções nativas (já têm cor própria)
const GO_NOT_CALLS =
  'break|case|chan|const|continue|default|defer|else|fallthrough|for|func|go|goto|if|import|interface|map|package|range|return|select|struct|switch|type|var|' +
  'append|cap|clear|close|complex|copy|delete|imag|len|make|max|min|new|panic|print|println|real|recover';

const goRich: Grammar = (hljs) => {
  const lang = go(hljs);
  // a regra original de ":=" só existe para não colorir nada; a de operadores abaixo cuida dele
  const silent = (m: any) => !m.scope && !m.className && String(m.begin ?? m.match ?? '').includes(':=');
  lang.contains = [
    ...lang.contains.filter((m) => !silent(m)),
    { scope: 'title.function.invoke', match: new RegExp(`\\b(?!(?:${GO_NOT_CALLS})\\b)[A-Za-z_]\\w*(?=\\s*(?:\\[[^\\]]*\\])?\\()`), relevance: 0 },
    { scope: 'operator', match: /:=|<-|\+\+|--|&&|\|\||[=!<>]=|[-+*/%&|^]=?|[<>=!]/, relevance: 0 },
    { scope: 'punctuation', match: /[{}()[\],;.]/, relevance: 0 },
  ];
  return lang;
};

export const lowlight = createLowlight(common);
lowlight.register({ go: goRich, nginx });
