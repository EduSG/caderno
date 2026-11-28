// Edição do app. O repositório aberto (GitHub) define VITE_CADERNO_EDITION=local em app/.env:
// o desktop usa só o servidor embutido, como um app de notas local. Sem isso, vale a edição
// da Seygo, que também conecta a um servidor com login.
export const localOnly = import.meta.env.VITE_CADERNO_EDITION === 'local';
