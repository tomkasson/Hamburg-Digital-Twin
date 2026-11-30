-- =====================================================================
-- Hamburg-Twin: burime të tjera të qytetit (Faza 6)
-- Një model i përgjithshëm: objektet (çdo sensor/stacion/segment) + matjet.
-- =====================================================================

CREATE SCHEMA IF NOT EXISTS qyteti;

CREATE TABLE IF NOT EXISTS qyteti.objektet (
    id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    burimi             text NOT NULL,      -- ladepunktet · stadtrad · stadtrad_cargo · fluksi · moti · elba
    jashtem_id         text NOT NULL,      -- ID te burimi (Datastream, stacion …)
    emri               text,
    pershkrimi         text,
    atribute           jsonb NOT NULL DEFAULT '{}',
    geom               geometry(Geometry, 4326),
    koha_fundit        timestamptz,        -- matja më e fundit (kopje për shpejtësi)
    vlera_fundit_num   double precision,
    vlera_fundit_tekst text,
    UNIQUE (burimi, jashtem_id)
);
-- objektet që zhduken nga burimi (njoftime, kantiere) mbeten në histori, por me aktiv = false
ALTER TABLE qyteti.objektet ADD COLUMN IF NOT EXISTS aktiv boolean NOT NULL DEFAULT true;
ALTER TABLE qyteti.objektet ADD COLUMN IF NOT EXISTS pare_se_fundi timestamptz;

CREATE INDEX IF NOT EXISTS objektet_geom_idx   ON qyteti.objektet USING gist (geom);
CREATE INDEX IF NOT EXISTS objektet_burimi_idx ON qyteti.objektet (burimi);

CREATE TABLE IF NOT EXISTS qyteti.matjet (
    objekt_id   bigint      NOT NULL REFERENCES qyteti.objektet ON DELETE CASCADE,
    koha        timestamptz NOT NULL,
    vlera_num   double precision,          -- p.sh. biçikleta të lira, temperatura, niveli i ujit
    vlera_tekst text,                      -- p.sh. CHARGING, fliessend, cloudy
    te_dhena    jsonb,                     -- regjistri i plotë (moti: reshjet, era …)
    PRIMARY KEY (objekt_id, koha)
);
CREATE INDEX IF NOT EXISTS qmatjet_koha_idx ON qyteti.matjet (koha);

-- ---------------------------------------------------------------------
-- ⚡ Pikat e karikimit, të grupuara sipas stacionit
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW qyteti.v_karikimi_tani AS
WITH pikat AS (
    SELECT coalesce(atribute->>'assetID', emri) AS stacioni,
           atribute->>'ownerThing'              AS operatori,
           geom,
           CASE
             WHEN vlera_fundit_tekst = 'AVAILABLE' THEN 'lire'
             WHEN vlera_fundit_tekst IN ('CHARGING', 'PREPARING', 'FINISHING', 'SUSPENDEDEV',
                                         'SUSPENDEDEVSE', 'OCCUPIED', 'RESERVED', 'BLOCKED') THEN 'perdorim'
             WHEN vlera_fundit_tekst IN ('UNAVAILABLE', 'FAULTED', 'OUTOFORDER', 'INOPERATIVE') THEN 'jashte'
             ELSE 'panjohur' END AS gjendja,
           koha_fundit
    FROM qyteti.objektet WHERE burimi = 'ladepunktet'
)
SELECT stacioni,
       max(operatori)                                 AS operatori,
       count(*)                                       AS pika,
       count(*) FILTER (WHERE gjendja = 'lire')       AS te_lira,
       count(*) FILTER (WHERE gjendja = 'perdorim')   AS ne_perdorim,
       count(*) FILTER (WHERE gjendja = 'jashte')     AS jashte_pune,
       max(koha_fundit)                               AS koha_fundit,
       ST_Centroid(ST_Collect(geom))::geometry(Point, 4326) AS geom
FROM pikat
GROUP BY stacioni;

-- ---------------------------------------------------------------------
-- 🚲 StadtRAD: biçikleta + biçikleta transporti për stacion
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW qyteti.v_stadtrad_tani AS
SELECT b.atribute->>'stationsNummer'  AS stacioni,
       b.pershkrimi                   AS emri,
       b.vlera_fundit_num::int        AS bicikleta,
       c.vlera_fundit_num::int        AS bicikleta_transporti,
       b.koha_fundit,
       b.geom
FROM qyteti.objektet b
LEFT JOIN qyteti.objektet c
       ON c.burimi = 'stadtrad_cargo' AND c.atribute->>'stationsNummer' = b.atribute->>'stationsNummer'
WHERE b.burimi = 'stadtrad';

DROP VIEW IF EXISTS qyteti.v_fluksi_tani;
UPDATE qyteti.objektet SET aktiv = false WHERE burimi = 'fluksi';   -- zëvendësuar nga Verkehrslage

-- ---------------------------------------------------------------------
-- 🚦 Gjendja reale e trafikut (Verkehrslage): një rresht për segment
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW qyteti.v_trafiku_tani AS
SELECT id, vlera_fundit_tekst AS klasa,
       atribute->>'strassenklasse' AS klasa_rruges,
       koha_fundit, geom
FROM qyteti.objektet WHERE burimi = 'trafiku' AND aktiv AND vlera_fundit_tekst IS NOT NULL;

-- ---------------------------------------------------------------------
-- 🅿️ Parkimi: garazhet + Park+Ride
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW qyteti.v_parkimi_tani AS
SELECT id,
       atribute->>'name'                                  AS emri,
       CASE burimi WHEN 'parkimi_pr' THEN 'P+R' ELSE coalesce(atribute->>'art', 'Parkhaus') END AS lloji,
       vlera_fundit_num::int                              AS te_lira,
       nullif(atribute->>'stellplaetze_gesamt', '')::numeric::int AS gjithsej,
       atribute->>'linie'                                 AS linja,
       koha_fundit, geom
FROM qyteti.objektet WHERE burimi IN ('parkimi', 'parkimi_pr') AND aktiv;

-- ---------------------------------------------------------------------
-- 🌫 Cilësia e ajrit (HaLm): indeksi 1 (shumë mirë) … 6 (shumë keq)
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW qyteti.v_ajri_tani AS
SELECT id, atribute->>'name' AS emri, atribute->>'stationstyp' AS lloji,
       vlera_fundit_num::int AS indeksi,
       nullif(atribute->>'NO2', '')::int  AS no2,
       nullif(atribute->>'PM10', '')::int AS pm10,
       nullif(atribute->>'SO2', '')::int  AS so2,
       koha_fundit, geom
FROM qyteti.objektet WHERE burimi = 'ajri' AND aktiv;

-- ---------------------------------------------------------------------
-- 🚓 Njoftimet e Policisë dhe 🚧 kantieret: vetëm ato aktive tani
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW qyteti.v_policia_tani AS
SELECT id, atribute->>'status' AS statusi, atribute->>'description' AS pershkrimi,
       atribute->>'art' AS lloji, atribute->>'start' AS nga, atribute->>'end' AS deri, geom
FROM qyteti.objektet WHERE burimi = 'policia' AND aktiv;

CREATE OR REPLACE VIEW qyteti.v_kantieret_tani AS
SELECT id, atribute->>'titel' AS titulli, atribute->>'organisation' AS organizata,
       atribute->>'anlass' AS arsyeja, atribute->>'umfang' AS pershkrimi,
       atribute->>'baubeginn' AS nga, atribute->>'bauende' AS deri,
       atribute->>'internetlink' AS linku, geom
FROM qyteti.objektet WHERE burimi = 'kantieret' AND aktiv;

-- ---------------------------------------------------------------------
-- 🌡 Moti dhe 🌊 Elba: matja e fundit
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW qyteti.v_konteksti_tani AS
SELECT o.burimi, o.emri, m.koha, m.vlera_num, m.vlera_tekst, m.te_dhena, o.geom
FROM qyteti.objektet o
JOIN LATERAL (SELECT * FROM qyteti.matjet WHERE objekt_id = o.id ORDER BY koha DESC LIMIT 1) m ON true
WHERE o.burimi IN ('moti', 'elba');

-- ---------------------------------------------------------------------
-- ⏱ Orari i mbledhjes: kur u pyet çdo burim, çfarë versioni kishte, kur ndryshoi realisht
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS qyteti.orari (
    burimi     text PRIMARY KEY,
    kontrolli  timestamptz,       -- kur u pyet herën e fundit
    versioni   text,              -- koha që raportoi burimi (nëse s'ndryshon, s'shkarkohet sërish)
    ndryshuar  timestamptz        -- kur ndryshoi diçka realisht → sinjal për hartën live
);
