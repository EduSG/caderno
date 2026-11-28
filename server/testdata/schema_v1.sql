
CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  weekly_goal_minutes INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('curso','livro','video','artigo','documentacao','outro')),
  title TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL DEFAULT 'aulas',
  total INTEGER NOT NULL DEFAULT 0 CHECK (total >= 0),
  current INTEGER NOT NULL DEFAULT 0 CHECK (current >= 0),
  status TEXT NOT NULL DEFAULT 'fila' CHECK (status IN ('fila','andamento','pausado','concluido')),
  topic_id TEXT REFERENCES topics(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pages (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  topic_id TEXT REFERENCES topics(id) ON DELETE SET NULL,
  source_id TEXT REFERENCES sources(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'estudando' CHECK (status IN ('a_estudar','estudando','revisar','dominado')),
  tags TEXT NOT NULL DEFAULT '[]',
  width TEXT NOT NULL DEFAULT 'wide' CHECK (width IN ('narrow','wide','full')),
  blocks TEXT NOT NULL DEFAULT '[]',
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE VIRTUAL TABLE IF NOT EXISTS pages_fts USING fts5(
  page_id UNINDEXED, title, body, tags, tokenize = "unicode61 remove_diacritics 2"
);

CREATE TABLE IF NOT EXISTS links (
  from_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  to_id TEXT NOT NULL,
  PRIMARY KEY (from_id, to_id)
);

CREATE TABLE IF NOT EXISTS views (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  config TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  page_id TEXT REFERENCES pages(id) ON DELETE SET NULL,
  front TEXT NOT NULL,
  back TEXT NOT NULL,
  suspended INTEGER NOT NULL DEFAULT 0,
  due INTEGER NOT NULL,
  fsrs TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS cards_due ON cards(suspended, due);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL,
  reviewed_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  topic_id TEXT REFERENCES topics(id) ON DELETE SET NULL,
  page_id TEXT REFERENCES pages(id) ON DELETE SET NULL,
  source_id TEXT REFERENCES sources(id) ON DELETE SET NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  note TEXT NOT NULL DEFAULT ''
);
-- no máximo um cronômetro rodando
CREATE UNIQUE INDEX IF NOT EXISTS one_running_session ON sessions((ended_at IS NULL)) WHERE ended_at IS NULL;

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  created_at INTEGER NOT NULL
);
