CREATE TABLE events (
    id text PRIMARY KEY,
    kind text NOT NULL,
    payload text NOT NULL
);

CREATE TABLE processed_events (
    event_id text PRIMARY KEY REFERENCES events (id)
);

CREATE TABLE counters (
    name text PRIMARY KEY,
    value bigint NOT NULL
);
