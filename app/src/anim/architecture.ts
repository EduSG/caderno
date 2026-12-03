// Modelos de arquitetura: simulam o sistema em "tiques" e gravam um passo por
// tique, com as mensagens que viajaram nele. Como nos algoritmos, a cena
// guardada é só o resultado.
import type { Template } from './templates';
import type { FlowMark, FlowNode, FlowStep, Packet } from './types';

function int(text: string, lo: number, hi: number, what: string): number {
  const n = Number(text);
  if (!Number.isInteger(n) || n < lo || n > hi) throw new Error(`${what}: use um inteiro de ${lo} a ${hi}.`);
  return n;
}

const req = (from: string, to: string, label: string, hop = 0): Packet => ({ from, to, label, kind: 'request', ...(hop ? { hop } : {}) });
const res = (from: string, to: string, label: string, hop = 0): Packet => ({ from, to, label, kind: 'response', ...(hop ? { hop } : {}) });
const err = (from: string, to: string, label: string, hop = 0): Packet => ({ from, to, label, kind: 'error', ...(hop ? { hop } : {}) });
const evt = (from: string, to: string, label: string, hop = 0): Packet => ({ from, to, label, kind: 'event', ...(hop ? { hop } : {}) });

// ---------- load balancer ----------

/** quanto cada requisição demora, em tiques: algumas são pesadas (relatórios) */
const DURATIONS = [4, 1, 1, 4, 1, 2, 1, 1, 3, 1, 1, 2, 1, 1, 1, 2];

export const loadBalancer: Template = {
  id: 'lb',
  label: 'Load balancer',
  group: 'Arquitetura',
  can3d: true,
  fields: [
    {
      key: 'algo',
      label: 'Algoritmo',
      initial: 'rr',
      options: [
        { value: 'rr', label: 'Round robin (um de cada vez)' },
        { value: 'least', label: 'Menos conexões (least_conn)' },
      ],
    },
    { key: 'servers', label: 'Servidores', initial: '3' },
    { key: 'requests', label: 'Requisições', initial: '8' },
    { key: 'fail', label: 'Servidor que cai no meio (0 = nenhum)', initial: '2' },
  ],
  build(input) {
    const least = input.algo === 'least';
    const n = int(input.servers!, 2, 5, 'Servidores');
    const total = int(input.requests!, 2, 16, 'Requisições');
    const fail = int(input.fail!, 0, n, 'Servidor que cai');
    const servers = Array.from({ length: n }, (_, i) => `s${i + 1}`);
    const name = (s: string) => `App ${s.slice(1)}`;
    const nodes: FlowNode[] = [{ id: 'c', label: 'Clientes', type: 'client' }, { id: 'lb', label: 'Load balancer', type: 'lb' }, ...servers.map((s) => ({ id: s, label: name(s), type: 'service' as const }))];
    const links = [{ from: 'c', to: 'lb' }, ...servers.map((s) => ({ from: 'lb', to: s }))];
    const serverLine = (s: string) => (least ? 2 : 1) + Number(s.slice(1));
    const proxyLine = n + (least ? 7 : 6);
    const code = [
      'upstream app {',
      ...(least ? ['    least_conn;'] : []),
      ...servers.map((s) => `    server app${s.slice(1)}:8080;`),
      '}',
      'server {',
      '    listen 80;',
      '    location / {',
      '        proxy_pass http://app;',
      '    }',
      '}',
    ].join('\n');

    const down = new Set<string>();
    const conns = new Map(servers.map((s) => [s, [] as { id: number; left: number }[]]));
    const steps: FlowStep[] = [];
    let rr = 0;
    const snapshot = (s: Omit<FlowStep, 'nodes' | 'labels' | 'links'>, extra: Record<string, FlowMark> = {}) => {
      const nodesMark: Record<string, FlowMark> = {};
      const labels: Record<string, string> = {};
      const linkMark: Record<string, 'down'> = {};
      for (const sv of servers) {
        const k = conns.get(sv)!.length;
        if (down.has(sv)) {
          nodesMark[sv] = 'down';
          labels[sv] = 'fora do ar';
          linkMark[`lb>${sv}`] = 'down';
        } else {
          labels[sv] = `${k} ${k === 1 ? 'conexão' : 'conexões'}`;
          if (k >= 2) nodesMark[sv] = 'busy';
          else if (k === 1) nodesMark[sv] = 'active';
        }
      }
      steps.push({ ...s, nodes: { ...nodesMark, ...extra }, labels, links: linkMark });
    };

    snapshot({
      line: proxyLine,
      note: `Os clientes só conhecem um endereço: o do load balancer. Ele repassa cada requisição para um dos ${n} servidores, ${least ? 'escolhendo o que tem menos conexões abertas' : 'um de cada vez, em rodízio'}.`,
    });

    let sent = 0;
    const failAt = fail ? Math.max(2, Math.floor(total / 2)) : -1;
    for (let tick = 0; sent < total || servers.some((s) => conns.get(s)!.length); tick++) {
      const packets: Packet[] = [];
      const notes: string[] = [];
      // quem terminou responde: servidor → LB → cliente
      for (const s of servers) {
        const list = conns.get(s)!;
        for (const c of list) c.left--;
        for (const c of list.filter((x) => x.left <= 0)) packets.push(res(s, 'lb', `200 #${c.id}`), res('lb', 'c', `200 #${c.id}`, 1));
        conns.set(s, list.filter((x) => x.left > 0));
      }

      if (sent === failAt) {
        const victim = `s${fail}`;
        const lost = conns.get(victim)!;
        down.add(victim);
        conns.set(victim, []);
        snapshot(
          {
            packets: [err('lb', victim, 'health check'), ...lost.map((c) => err('lb', 'c', `502 #${c.id}`, 1))],
            note: `${name(victim)} caiu. O health check do LB falha e ele sai do rodízio${lost.length ? `; ${lost.length === 1 ? 'a requisição que estava nele volta' : 'as requisições que estavam nele voltam'} com erro 502 (o cliente pode tentar de novo)` : ''}. As próximas vão só para os outros.`,
          },
          { lb: 'active' },
        );
      }

      let line: number | undefined;
      if (sent < total) {
        const alive = servers.filter((s) => !down.has(s));
        let target: string;
        if (least) {
          target = alive.reduce((best, s) => (conns.get(s)!.length < conns.get(best)!.length ? s : best));
        } else {
          while (down.has(servers[rr % n]!)) rr++;
          target = servers[rr % n]!;
          rr++;
        }
        sent++;
        const before = conns.get(target)!.length;
        const dur = DURATIONS[(sent - 1) % DURATIONS.length]!;
        conns.get(target)!.push({ id: sent, left: dur });
        packets.push(req('c', 'lb', `#${sent}`), req('lb', target, `#${sent}`, 1));
        line = serverLine(target);
        notes.push(
          least
            ? `#${sent} vai para ${name(target)}, que tinha ${before} ${before === 1 ? 'conexão' : 'conexões'} (o menor número).`
            : `#${sent} vai para ${name(target)}: é a vez dele no rodízio${before ? `, mesmo já tendo ${before} em andamento` : ''}.`,
        );
        if (dur >= 3) notes.push(`Essa é pesada: vai ocupar o servidor por ${dur} tiques.`);
      } else notes.push('Sem requisições novas: os servidores terminam o que têm.');
      const answered = packets.filter((p) => p.kind === 'response' && p.from === 'lb').map((p) => p.label!.slice(4));
      if (answered.length) notes.push(`Respondidas: ${answered.join(', ')}.`);
      snapshot({ packets, line, note: notes.join(' ') });
    }
    snapshot({
      line: proxyLine,
      note: least
        ? 'Fim. Com least_conn, requisições pesadas não se acumulam no mesmo servidor: quem está ocupado recebe menos.'
        : 'Fim. O rodízio é simples e justo na contagem, mas ignora a carga: um servidor com requisições pesadas continua recebendo a sua vez. Compare com "menos conexões".',
    });
    return { kind: 'flow', title: least ? 'Load balancer: menos conexões' : 'Load balancer: round robin', nodes, links, code: { lang: 'nginx', source: code }, steps };
  },
};

// ---------- fila com consumers ----------

export const queueConsumers: Template = {
  id: 'queue',
  label: 'Fila com consumers',
  group: 'Arquitetura',
  can3d: true,
  fields: [
    { key: 'messages', label: 'Mensagens', initial: '8' },
    { key: 'consumers', label: 'Consumers', initial: '2' },
    {
      key: 'crash',
      label: 'Um consumer cai no meio?',
      initial: 'sim',
      options: [
        { value: 'sim', label: 'Sim: mostra a reentrega (sem ack, a mensagem volta)' },
        { value: 'nao', label: 'Não' },
      ],
    },
  ],
  build(input) {
    const total = int(input.messages!, 2, 16, 'Mensagens');
    const k = int(input.consumers!, 1, 4, 'Consumers');
    const crash = input.crash === 'sim' && total >= 4;
    const cs = Array.from({ length: k }, (_, i) => `w${i + 1}`);
    const name = (c: string) => `Consumer ${c.slice(1)}`;
    const nodes: FlowNode[] = [
      { id: 'api', label: 'API (producer)', type: 'producer' },
      { id: 'q', label: 'Fila de pedidos', type: 'queue' },
      ...cs.map((c) => ({ id: c, label: name(c), type: 'consumer' as const })),
      { id: 'db', label: 'Banco', type: 'db' },
    ];
    const links = [{ from: 'api', to: 'q' }, ...cs.map((c) => ({ from: 'q', to: c })), ...cs.map((c) => ({ from: c, to: 'db' }))];
    // o primeiro consumer é mais lento: a fila cresce quando a produção passa da vazão
    const speed = (c: string) => (c === 'w1' ? 3 : 2);
    const queue: string[] = [];
    const work = new Map<string, { msg: string; left: number } | null>(cs.map((c) => [c, null]));
    const off = new Map<string, number>(); // consumer fora do ar → tiques até voltar
    const steps: FlowStep[] = [];
    let produced = 0;
    let done = 0;
    let crashed = false;
    const snap = (s: Omit<FlowStep, 'nodes' | 'labels' | 'items'>) => {
      const marks: Record<string, FlowMark> = {};
      const labels: Record<string, string> = { q: `${queue.length} na fila`, db: `${done} gravados` };
      for (const c of cs) {
        const w = work.get(c);
        if (off.has(c)) (marks[c] = 'down'), (labels[c] = 'caiu');
        else if (w) (marks[c] = 'busy'), (labels[c] = `processando ${w.msg}`);
        else labels[c] = 'livre';
      }
      if (queue.length >= 4) marks.q = 'busy';
      steps.push({ ...s, nodes: marks, labels, items: { q: [...queue] } });
    };
    snap({ note: 'A API não processa o pedido na hora: publica uma mensagem na fila e já responde ao usuário. Os consumers tiram mensagens da fila no ritmo deles.' });

    for (let tick = 0; tick < 80 && (produced < total || queue.length || [...work.values()].some(Boolean)); tick++) {
      const packets: Packet[] = [];
      const notes: string[] = [];
      let line: number | undefined;
      // produção em rajada: 2 por tique, mais rápido do que os consumers dão conta
      for (let i = 0; i < 2 && produced < total; i++) {
        produced++;
        queue.push(`m${produced}`);
        packets.push(evt('api', 'q', `m${produced}`));
      }
      if (packets.length) notes.push(`A API publica ${packets.map((p) => p.label).join(' e ')}.`);

      // consumer que volta
      for (const [c, left] of off) {
        if (left <= 1) {
          off.delete(c);
          notes.push(`${name(c)} voltou.`);
        } else off.set(c, left - 1);
      }

      for (const c of cs) {
        if (off.has(c)) continue;
        const w = work.get(c);
        if (w) {
          w.left--;
          // queda no meio do processamento: sem ack, a fila devolve a mensagem
          if (crash && !crashed && done >= 2 && c === cs[cs.length - 1]) {
            crashed = true;
            work.set(c, null);
            off.set(c, 3);
            queue.unshift(w.msg);
            packets.push(err(c, 'q', `${w.msg} volta`, 1));
            notes.push(`${name(c)} caiu no meio de ${w.msg}, sem confirmar (ack). A fila devolve ${w.msg} para o começo: outro consumer vai pegá-la. Entrega "pelo menos uma vez": o processamento precisa ser idempotente.`);
            continue;
          }
          if (w.left <= 0) {
            done++;
            work.set(c, null);
            packets.push(req(c, 'db', `grava ${w.msg}`), res(c, 'q', `ack ${w.msg}`, 1));
            notes.push(`${name(c)} terminou ${w.msg}, gravou e confirmou (ack).`);
            line = 5;
          }
        }
      }
      for (const c of cs) {
        if (off.has(c) || work.get(c) || !queue.length) continue;
        const msg = queue.shift()!;
        work.set(c, { msg, left: speed(c) });
        packets.push(evt('q', c, msg, 1));
        notes.push(`${name(c)} pega ${msg}.`);
        line ??= 3;
      }
      if (!notes.length) notes.push('Os consumers continuam processando.');
      snap({ packets, line, note: notes.join(' ') });
    }
    snap({ line: 2, note: `Fim: ${done} mensagens processadas. A fila absorveu a rajada sem derrubar ninguém; para drenar mais rápido, basta adicionar consumers.` });
    return {
      kind: 'flow',
      title: 'Fila com consumers',
      nodes,
      links,
      code: {
        lang: 'python',
        source: 'def consumir(fila):\n    while True:\n        msg = fila.receber()   # espera chegar algo\n        processar(msg)\n        fila.ack(msg)          # só agora sai da fila de vez',
      },
      steps,
    };
  },
};

// ---------- cache-aside ----------

export const cacheAside: Template = {
  id: 'cache',
  label: 'Cache (cache-aside)',
  group: 'Arquitetura',
  can3d: true,
  fields: [{ key: 'keys', label: 'Requisições (chaves, em ordem)', initial: 'user:1 user:2 user:1 user:1 user:3 user:2' }],
  build(input) {
    const keys = input.keys!.split(/[\s,;]+/).filter(Boolean);
    if (keys.length < 1 || keys.length > 12) throw new Error('Use de 1 a 12 chaves.');
    const nodes: FlowNode[] = [
      { id: 'c', label: 'Cliente', type: 'client', x: 0, y: 1 },
      { id: 'api', label: 'API', type: 'service', x: 1, y: 1 },
      { id: 'cache', label: 'Redis', type: 'cache', x: 2, y: 0 },
      { id: 'db', label: 'Postgres', type: 'db', x: 2, y: 2 },
    ];
    const links = [
      { from: 'c', to: 'api' },
      { from: 'api', to: 'cache' },
      { from: 'api', to: 'db' },
    ];
    const cached: string[] = [];
    let hits = 0;
    let queries = 0;
    const steps: FlowStep[] = [];
    const snap = (s: Omit<FlowStep, 'items' | 'labels'>) =>
      steps.push({ ...s, items: { cache: [...cached] }, labels: { db: `${queries} consultas`, cache: `${hits} acertos` } });
    snap({ line: 1, note: 'Cache-aside: a API olha primeiro no cache (memória, ~1 ms). Só se não achar vai ao banco (~20 ms) e guarda o resultado no cache para a próxima vez.' });
    for (const key of keys) {
      snap({ line: 2, packets: [req('c', 'api', `GET ${key}`), req('api', 'cache', `get ${key}`, 1)], nodes: { api: 'active' }, note: `Pediram ${key}. A API pergunta ao cache primeiro.` });
      if (cached.includes(key)) {
        hits++;
        snap({ line: 6, packets: [res('cache', 'api', key), res('api', 'c', '200', 1)], nodes: { cache: 'ok' }, note: `HIT: ${key} estava no cache. Resposta rápida, e o banco nem ficou sabendo.` });
        continue;
      }
      snap({ line: 3, packets: [err('cache', 'api', 'miss')], nodes: { cache: 'muted' }, note: `MISS: ${key} não está no cache.` });
      queries++;
      snap({ line: 4, packets: [req('api', 'db', 'SELECT'), res('db', 'api', key, 1)], nodes: { db: 'busy' }, note: `A API busca ${key} no banco, o caminho lento.` });
      cached.push(key);
      snap({ line: 5, packets: [evt('api', 'cache', `set ${key}`), res('api', 'c', '200', 1)], nodes: { cache: 'active' }, note: `Guarda ${key} no cache com validade (TTL de 60 s) e responde. A próxima leitura de ${key} não vai ao banco.` });
    }
    snap({
      line: 6,
      note: `Fim: ${keys.length} leituras, ${hits} vindas do cache e só ${queries} no banco. Cuidado: se ${keys[0]} mudar no banco, o cache fica desatualizado até o TTL vencer (ou até alguém apagar a chave).`,
    });
    return {
      kind: 'flow',
      title: 'Cache-aside',
      nodes,
      links,
      code: {
        lang: 'python',
        source: 'def buscar_usuario(id):\n    user = cache.get(id)\n    if user is None:\n        user = db.query(id)\n        cache.set(id, user, ttl=60)\n    return user',
      },
      steps,
    };
  },
};

// ---------- pub/sub ----------

export const pubSub: Template = {
  id: 'pubsub',
  label: 'Pub/Sub (tópico com assinantes)',
  group: 'Arquitetura',
  can3d: true,
  fields: [
    { key: 'events', label: 'Eventos', initial: '3' },
    { key: 'subs', label: 'Assinantes', initial: 'E-mail, Estoque, Analytics', hint: 'nomes separados por vírgula' },
  ],
  build(input) {
    const total = int(input.events!, 1, 8, 'Eventos');
    const names = input.subs!.split(',').map((s) => s.trim()).filter(Boolean);
    if (names.length < 1 || names.length > 5) throw new Error('Use de 1 a 5 assinantes.');
    const subs = names.map((label, i) => ({ id: `sub${i}`, label }));
    const nodes: FlowNode[] = [
      { id: 'pub', label: 'Pedidos', type: 'producer' },
      { id: 'topic', label: 'pedido.criado', type: 'topic' },
      ...subs.map((s) => ({ id: s.id, label: s.label, type: 'consumer' as const })),
    ];
    const links = [{ from: 'pub', to: 'topic' }, ...subs.map((s) => ({ from: 'topic', to: s.id }))];
    // o último assinante fica fora do ar no segundo evento e recebe o atraso quando volta
    const flaky = subs.length > 1 && total > 1 ? subs.at(-1)! : undefined;
    const backlog: string[] = [];
    const got = new Map(subs.map((s) => [s.id, 0]));
    const steps: FlowStep[] = [];
    const labels = () => Object.fromEntries(subs.map((s) => [s.id, `${got.get(s.id)} recebidos`]));
    const items = (): Record<string, string[]> => (flaky && backlog.length ? { topic: backlog.map((e) => `${e} → ${flaky.label}`) } : {});
    steps.push({ line: 2, labels: labels(), note: `O serviço de pedidos publica no tópico sem saber quem está ouvindo. Cada assinante recebe a sua própria cópia de cada evento.` });
    for (let e = 1; e <= total; e++) {
      const ev = `#${e}`;
      const offNow = flaky && e === 2;
      const backNow = flaky && e === 3;
      if (backNow && backlog.length) {
        const pending = backlog.splice(0);
        got.set(flaky.id, got.get(flaky.id)! + pending.length);
        steps.push({ line: 6, packets: pending.map((p) => evt('topic', flaky.id, p)), labels: labels(), items: items(), nodes: { [flaky.id]: 'active' }, note: `${flaky.label} voltou e recebe o que perdeu (${pending.join(', ')}): a assinatura é durável, o tópico guardou.` });
      }
      const targets = subs.filter((s) => !(offNow && s.id === flaky!.id));
      for (const s of targets) got.set(s.id, got.get(s.id)! + 1);
      if (offNow) backlog.push(ev);
      steps.push({
        line: 2,
        packets: [evt('pub', 'topic', ev), ...targets.map((s) => evt('topic', s.id, ev, 1))],
        labels: labels(),
        items: items(),
        nodes: Object.fromEntries([...targets.map((s) => [s.id, 'active']), ...(offNow ? [[flaky!.id, 'down']] : [])]),
        note: offNow
          ? `Pedido ${ev} criado. ${flaky!.label} está fora do ar: os outros recebem normalmente e o tópico guarda ${ev} para ele.`
          : `Pedido ${ev} criado: o tópico entrega uma cópia para ${targets.length === 1 ? targets[0]!.label : `cada um dos ${targets.length} assinantes`}, em paralelo.`,
      });
    }
    if (backlog.length && flaky) {
      const pending = backlog.splice(0);
      got.set(flaky.id, got.get(flaky.id)! + pending.length);
      steps.push({ line: 6, packets: pending.map((p) => evt('topic', flaky.id, p)), labels: labels(), nodes: { [flaky.id]: 'active' }, note: `${flaky.label} voltou e recebe ${pending.join(', ')}.` });
    }
    steps.push({ line: 5, labels: labels(), note: 'Fim. Para criar um assinante novo (por exemplo, notas fiscais), basta assinar o tópico: o serviço de pedidos não muda nada. Esse é o desacoplamento do pub/sub.' });
    return {
      kind: 'flow',
      title: 'Pub/Sub',
      nodes,
      links,
      code: {
        lang: 'python',
        source: '# quem publica não conhece os assinantes\nbroker.publicar("pedido.criado", pedido)\n\n# cada serviço assina por conta própria\n@broker.assinar("pedido.criado")\ndef ao_criar_pedido(pedido):\n    ...',
      },
      steps,
    };
  },
};
