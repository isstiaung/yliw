-- Live wallpapers. See src/wallpaper/codec.ts for what a row holds and who can read it.
CREATE TABLE wallpapers (
  -- A hash of the secret in the wallpaper's address. The secret itself is never stored.
  id TEXT PRIMARY KEY,
  -- The calendar, encrypted with a key that is also made from that secret.
  blob BLOB NOT NULL,
  -- A hash of the edit key: whoever holds the key may replace or remove the row.
  edit TEXT NOT NULL,
  -- The day it was last stored, and the day a picture was last drawn from it
  -- (0 if never), both counted in days since 1970. They decide when it is removed.
  written INTEGER NOT NULL,
  fetched INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

-- How many bytes of new wallpapers were taken in on each day, to cap it.
CREATE TABLE intake (
  day INTEGER PRIMARY KEY,
  bytes INTEGER NOT NULL
) WITHOUT ROWID;
