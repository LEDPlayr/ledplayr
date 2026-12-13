-- Buttons now speak a protocol (docs/ButtonProtocol.md), and are added in the UI with a
-- key each. The old buttons can't be carried over, as they have no key.
DROP TABLE buttons;
CREATE TABLE buttons(
    id INTEGER NOT NULL PRIMARY KEY CHECK(id BETWEEN 1 AND 65535),
    name TEXT NOT NULL DEFAULT '',
    key TEXT NOT NULL,
    -- The receiver it's heard through, or NULL for HTTP
    receiver TEXT,

    short_action TEXT CHECK(short_action IN ('no_action', 'schedule', 'playlist', 'sequence', 'stop')) NOT NULL DEFAULT 'no_action',
    short_target TEXT NOT NULL DEFAULT '',
    double_action TEXT CHECK(double_action IN ('no_action', 'schedule', 'playlist', 'sequence', 'stop')) NOT NULL DEFAULT 'no_action',
    double_target TEXT NOT NULL DEFAULT '',
    long_action TEXT CHECK(long_action IN ('no_action', 'schedule', 'playlist', 'sequence', 'stop')) NOT NULL DEFAULT 'no_action',
    long_target TEXT NOT NULL DEFAULT '',

    -- From its last status report
    battery REAL,
    error TEXT NOT NULL DEFAULT '',
    -- Unix seconds
    last_heard BIGINT,
    last_pressed BIGINT
);
