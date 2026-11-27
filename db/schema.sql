-- =====================================================================
-- Hamburg-Twin: skema e databazës (PostgreSQL + PostGIS)
-- Mund të niset sa herë të duash: nuk fshin asgjë që ekziston.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE SCHEMA IF NOT EXISTS trafiku;

-- ---------------------------------------------------------------------
-- 1) SENSORËT: një rresht për çdo Datastream (Kfz / Fahrrad / Schwerverkehr)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS trafiku.sensoret (
    datastream_id  integer PRIMARY KEY,                 -- ID në SensorThings API
    zaehlstelle    text,                                -- numri i pikës së numërimit
    emri           text        NOT NULL,
    lloji          text        NOT NULL
                   CHECK (lloji IN ('Kfz', 'Fahrrad', 'Schwerverkehr', 'tjeter')),
    geom           geometry(Point, 4326) NOT NULL,
    matja_fundit   timestamptz,                         -- fundi i matjes më të fundit
    statusi        text        CHECK (statusi IN ('aktiv', 'pa sinjal')),
    shtuar_me      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sensoret_geom_idx  ON trafiku.sensoret USING gist (geom);
CREATE INDEX IF NOT EXISTS sensoret_lloji_idx ON trafiku.sensoret (lloji);

-- ---------------------------------------------------------------------
-- 2) MATJET: seria kohore, pa gjeometri (gjeometria jeton te sensoret)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS trafiku.matjet (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    datastream_id  integer     NOT NULL REFERENCES trafiku.sensoret ON DELETE CASCADE,
    fillimi        timestamptz NOT NULL,
    fundi          timestamptz NOT NULL,
    vlera          integer     NOT NULL,
    UNIQUE (datastream_id, fillimi)                     -- asnjë dublikatë
);
CREATE INDEX IF NOT EXISTS matjet_fillimi_idx ON trafiku.matjet (fillimi);

-- ---------------------------------------------------------------------
-- 3) REGJISTRI i mbledhësit: çdo nisje lë një gjurmë
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS trafiku.mbledhjet (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    koha           timestamptz NOT NULL DEFAULT now(),
    matje_te_reja  integer     NOT NULL,
    sensore_aktive integer     NOT NULL,
    sensore_gjithsej integer   NOT NULL,
    gabime         integer     NOT NULL DEFAULT 0
);

-- ---------------------------------------------------------------------
-- 4) VIEWS për QGIS dhe web
-- ---------------------------------------------------------------------

-- Çdo matje me gjeometrinë e sensorit (për Temporal Controller)
CREATE OR REPLACE VIEW trafiku.v_matjet AS
SELECT m.id,
       s.datastream_id,
       s.zaehlstelle,
       s.lloji,
       m.fillimi,
       m.fundi,
       m.vlera,
       s.geom
FROM trafiku.matjet m
JOIN trafiku.sensoret s USING (datastream_id);

-- Gjendja tani: matja më e fundit e çdo sensori
CREATE OR REPLACE VIEW trafiku.v_gjendja_tani AS
SELECT DISTINCT ON (s.datastream_id)
       s.datastream_id,
       s.zaehlstelle,
       s.lloji,
       s.statusi,
       m.fillimi,
       m.fundi,
       m.vlera,
       s.geom
FROM trafiku.sensoret s
LEFT JOIN trafiku.matjet m USING (datastream_id)
ORDER BY s.datastream_id, m.fillimi DESC NULLS LAST;

-- Profili orar: mesatarja e çdo sensori sipas orës së ditës
CREATE OR REPLACE VIEW trafiku.v_profili_orar AS
SELECT s.datastream_id,
       s.zaehlstelle,
       s.lloji,
       extract(hour FROM m.fillimi AT TIME ZONE 'Europe/Berlin')::int AS ora,
       round(avg(m.vlera))::int AS mesatarja,
       count(*)                 AS matje,
       s.geom
FROM trafiku.matjet m
JOIN trafiku.sensoret s USING (datastream_id)
GROUP BY s.datastream_id, s.zaehlstelle, s.lloji, ora, s.geom;
