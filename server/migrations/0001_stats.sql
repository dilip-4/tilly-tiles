-- One row per visit. "device" is a random id; nothing here says who anyone is.
CREATE TABLE visits (
  id TEXT PRIMARY KEY,
  device TEXT NOT NULL,
  at INTEGER NOT NULL,
  fresh INTEGER NOT NULL,
  kind TEXT NOT NULL,
  browser TEXT NOT NULL,
  version TEXT NOT NULL,
  menu INTEGER NOT NULL,
  free INTEGER NOT NULL,
  adventure INTEGER NOT NULL,
  daily INTEGER NOT NULL,
  fps INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX visits_at ON visits (at);
CREATE INDEX visits_device ON visits (device);

-- (visit, seq) is unique, so something sent twice is only counted once.
CREATE TABLE stages (
  visit TEXT NOT NULL,
  seq INTEGER NOT NULL,
  at INTEGER NOT NULL,
  stage TEXT NOT NULL,
  how TEXT NOT NULL,
  hint INTEGER NOT NULL,
  stars INTEGER NOT NULL,
  sec INTEGER NOT NULL,
  PRIMARY KEY (visit, seq)
) WITHOUT ROWID;
CREATE INDEX stages_at ON stages (at);

CREATE TABLE errors (
  visit TEXT NOT NULL,
  seq INTEGER NOT NULL,
  at INTEGER NOT NULL,
  message TEXT NOT NULL,
  PRIMARY KEY (visit, seq)
) WITHOUT ROWID;
CREATE INDEX errors_at ON errors (at);
