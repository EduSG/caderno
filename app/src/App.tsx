import { useEffect, useState } from 'react';
import { Route, Routes } from 'react-router-dom';
import { api, DEFAULT_SERVER, isDesktop, isMobileApp, session, setUnauthorizedHandler } from './api/client';
import { startLocalServer } from './lib/desktop';
import { localOnly } from './lib/edition';
import { LocalFailed } from './screens/Diagnostics';
import { logError } from './lib/errlog';
import { queryClient } from './api/queries';
import { Agenda } from './screens/Agenda';
import { Cards } from './screens/Cards';
import { Tasks } from './screens/Tasks';
import { lazy, Suspense } from 'react';
import { Library } from './screens/Library';
import { Connect, TrashScreen } from './screens/Misc';
import { Settings } from './screens/Settings';
import { PageView } from './screens/PageView';
import { Review } from './screens/Review';
import { Sources } from './screens/Sources';
import { Today } from './screens/Today';
import { Vault } from './screens/Vault';
import { Topics } from './screens/Topics';
import { Empty } from './ui/common';
import { Shell } from './ui/Shell';
import { TitleBar } from './ui/TitleBar';
import { Toaster } from './ui/toast';

// o conversor de Markdown só é baixado quando alguém vai importar
const ImportScreen = lazy(() => import('./screens/Import').then((m) => ({ default: m.ImportScreen })));

type Auth = 'checking' | 'out' | 'in';

export function App() {
  const [auth, setAuth] = useState<Auth>('checking');

  useEffect(() => {
    setUnauthorizedHandler(() => setAuth('out'));
    // edição local: sempre o servidor embutido, sem tela de escolha
    if (isDesktop && localOnly && !isMobileApp) session.local = true;
    // celular: não há servidor embutido; parte do servidor da Seygo
    if (isMobileApp) {
      session.local = false;
      if (!session.server) session.server = DEFAULT_SERVER;
    }
    if (isDesktop && !session.server && !session.local) return setAuth('out');
    // modo local: o servidor embutido sobe junto com o app a cada abertura
    const ready = session.local ? startLocalServer() : Promise.resolve('');
    ready
      .then(() => api.get<{ authRequired?: boolean }>('/auth/status'))
      .then(
        (s) => setAuth(!s.authRequired || session.token ? 'in' : 'out'),
        (e) => {
          if (session.local) logError({ kind: 'app', message: 'servidor local: ' + String((e as Error)?.message ?? e) });
          setAuth('out');
        },
      );
  }, []);

  async function disconnect() {
    // encerra a sessão no servidor; sem rede, sai mesmo assim
    await api.post('/auth/logout').catch(() => {});
    session.token = '';
    if (isDesktop) {
      session.server = isMobileApp ? DEFAULT_SERVER : '';
      session.local = false;
    }
    queryClient.clear();
    setAuth('out');
  }

  if (auth === 'checking') return <TitleBar />;
  return (
    <div className="frame">
      <TitleBar />
      <div className="frame-body">
      {auth === 'out' && isDesktop && localOnly && !isMobileApp ? (
        <LocalFailed />
      ) : auth === 'out' ? (
        <Connect onDone={() => (queryClient.clear(), setAuth('in'))} />
      ) : (
        <Shell>
          <Routes>
            <Route path="/" element={<Today />} />
            <Route path="/p/:id" element={<PageView />} />
            <Route path="/agenda" element={<Agenda />} />
            <Route path="/tarefas" element={<Tasks />} />
            <Route path="/paginas" element={<Library />} />
            <Route path="/revisar" element={<Review />} />
            <Route path="/revisar/cartoes" element={<Cards />} />
            <Route path="/cartoes" element={<Cards />} />
            <Route path="/fontes" element={<Sources />} />
            <Route path="/areas" element={<Topics />} />
            <Route
              path="/importar"
              element={
                <Suspense fallback={null}>
                  <ImportScreen />
                </Suspense>
              }
            />
            <Route path="/cofre" element={<Vault />} />
            <Route path="/lixeira" element={<TrashScreen />} />
            <Route path="/ajustes/:secao?" element={<Settings onDisconnect={() => void disconnect()} />} />
            <Route path="*" element={<Empty>Página não encontrada.</Empty>} />
          </Routes>
        </Shell>
      )}
      </div>
      <Toaster />
    </div>
  );
}
