CREATE TABLE channel_maps (
    id TEXT NOT NULL PRIMARY KEY,

    map TEXT NOT NULL
);

ALTER TABLE sequences ADD COLUMN channel_map_id TEXT REFERENCES channel_maps(id);
ALTER TABLE sequences ADD COLUMN layout_fingerprint TEXT;
