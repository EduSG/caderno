// Realce de código compartilhado pelo editor e pelos blocos de código do Excalidraw.
// A gramática de Go do highlight.js só marca palavras-chave, números e strings, e o
// código fica quase todo na cor do texto. Aqui ela ganha chamadas de função,
// operadores e pontuação.
import go from 'highlight.js/lib/languages/go';
import nginx from 'highlight.js/lib/languages/nginx';
import pgsql from 'highlight.js/lib/languages/pgsql';
import sql from 'highlight.js/lib/languages/sql';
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

// SQL: as gramáticas marcam palavras-chave, strings e números, mas chamadas (NOW(), COUNT(*)),
// operadores, parâmetros e o "tabela." de "tabela.coluna" ficavam na cor do texto.
const SQL_NOT_CALLS =
  'in|values|exists|any|all|some|on|using|as|over|filter|within|returning|table|into|key|references|check|unique|primary|foreign|not|and|or|from|where|join|' +
  'select|lateral|with|index|default|constraint|by|then|when|else|case|is|between|like|ilike|set|update|insert|delete|create|alter|drop|grant|cast|array|row|' +
  'conflict|do|limit|offset|union|except|intersect|group|order|having|recursive|view|function|procedure|returns|language|trigger|extension|varchar|char|' +
  'character|numeric|decimal|timestamp|timestamptz|time|interval|int|integer|bigint|smallint|text|boolean|serial|bigserial|uuid|jsonb|json|date|real|float|' +
  'double|precision|bytea|bit|varbinary|enum|partition|include|tuple|nullif|coalesce';

const sqlRich =
  (base: Grammar): Grammar =>
  (hljs) => {
    const lang = base(hljs);
    // na frente das regras da gramática: a do pgsql pega "nome(" sem cor nenhuma.
    // Nenhuma começa como comentário ou string, então não roubam esses trechos.
    lang.contains = [
      { scope: 'title.function.invoke', match: new RegExp(`(?<!\\b(?:on|into|table|references|exists|update|join|from|index)\\s+)\\b(?!(?:${SQL_NOT_CALLS})\\b)[A-Za-z_][\\w$]*(?=\\s*\\()`, 'i'), relevance: 0 },
      { scope: 'variable', match: /\b[A-Za-z_]\w*(?=\.[A-Za-z_*"])/, relevance: 0 },
      { scope: 'meta', match: /\$\d+|:[A-Za-z_]\w*|\?(?=[\s,)])/, relevance: 0 },
      { scope: 'operator', match: /::|<>|!=|<=|>=|\|\||->>?|#>>?|@>|<@|[=<>+*%~]|\/(?!\*)|-(?!-)/, relevance: 0 },
      { scope: 'punctuation', match: /[(),;.]/, relevance: 0 },
      ...lang.contains,
    ];
    return lang;
  };

// Redis: o comando no começo da linha, strings, números e padrões de chave
const redis: Grammar = () => ({
  name: 'Redis',
  case_insensitive: true,
  contains: [
    { scope: 'comment', begin: /#/, end: /$/ },
    { scope: 'string', begin: /"/, end: /"/, contains: [{ begin: /\\./ }] },
    { scope: 'string', begin: /'/, end: /'/ },
    { scope: 'meta', match: /^[\w.:-]+>/ },
    { scope: 'keyword', match: /(?<=^\s*|^[\w.:-]+>\s*)[A-Za-z]+(?:\.[A-Za-z]+)?(?=\s|$)/ },
    { scope: 'number', match: /(?<=\s)-?\d+(?:\.\d+)?(?=\s|$)/ },
    { scope: 'built_in', match: /(?<=\s)(?:EX|PX|NX|XX|KEEPTTL|GET|WITHSCORES|LIMIT|COUNT|MATCH|TYPE|BLOCK|STREAMS|GROUP|MAXLEN|\*|\$|>)(?=\s|$)/ },
  ],
});

export const lowlight = createLowlight(common);
lowlight.register({ go: goRich, nginx, sql: sqlRich(sql), pgsql: sqlRich(pgsql), redis });
// nomes que o pessoal usa na cerca de código (```postgres, ```mysql...)
lowlight.registerAlias({
  pgsql: ['postgres', 'postgresql', 'psql', 'plpgsql'],
  sql: ['mysql', 'mariadb', 'sqlite', 'sqlite3', 'tsql', 'mssql', 'plsql'],
  javascript: ['mongodb', 'mongo', 'mongosh'],
  redis: ['redis-cli'],
});
