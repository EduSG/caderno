// Salvamento automático: uma requisição por vez, sempre com a versão mais nova
// do rascunho. Conflito (409) pausa tudo até a pessoa decidir.
export type SaveState = 'saved' | 'dirty' | 'saving' | 'offline' | 'conflict';

export class Saver<T> {
  state: SaveState = 'saved';
  private pending: T | null = null;
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;

  constructor(
    private version: number,
    private send: (draft: T, version: number) => Promise<number>,
    private isConflict: (e: unknown) => boolean,
    public onState: (s: SaveState) => void = () => {},
    private delay = 700,
  ) {}

  get currentVersion() {
    return this.version;
  }

  get unsaved() {
    return this.pending !== null || this.running !== null;
  }

  push(draft: T) {
    this.pending = draft;
    if (this.state === 'conflict') return;
    if (!this.running) this.set('dirty');
    this.schedule(this.delay);
  }

  flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.running) return this.running.then(() => (this.state === 'saved' || this.state === 'dirty' ? this.flush() : undefined));
    if (this.pending === null || this.state === 'conflict') return Promise.resolve();
    const draft = this.pending;
    this.pending = null;
    this.set('saving');
    this.running = this.send(draft, this.version)
      .then((version) => {
        this.version = version;
        this.failures = 0;
        this.set(this.pending === null ? 'saved' : 'dirty');
        if (this.pending !== null) this.schedule(this.delay);
      })
      .catch((e) => {
        this.pending ??= draft;
        if (this.isConflict(e)) {
          this.set('conflict');
        } else {
          this.set('offline');
          this.schedule(Math.min(30_000, 1000 * 2 ** this.failures++));
        }
      })
      .finally(() => {
        this.running = null;
      });
    return this.running;
  }

  /** Resolve um conflito mantendo o rascunho local sobre a versão do servidor. */
  overwrite(serverVersion: number) {
    this.version = serverVersion;
    this.state = 'dirty';
    return this.flush();
  }

  discard() {
    clearTimeout(this.timer);
    this.pending = null;
    this.set('saved');
  }

  private schedule(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), ms);
  }

  private set(s: SaveState) {
    this.state = s;
    this.onState(s);
  }
}
