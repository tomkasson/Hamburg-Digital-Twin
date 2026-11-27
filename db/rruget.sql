-- =====================================================================
-- Hamburg-Twin: rrugët nga OpenStreetMap + lidhja me sensorët (Faza 4)
-- =====================================================================

CREATE TABLE IF NOT EXISTS trafiku.rruget (
    osm_id         bigint PRIMARY KEY,
    emri           text,
    ref            text,                    -- p.sh. "B 4", "A 7"
    highway        text NOT NULL,           -- motorway, trunk, primary, secondary ...
    geom           geometry(LineString, 4326) NOT NULL,
    datastream_id  integer REFERENCES trafiku.sensoret ON DELETE SET NULL,  -- sensori që e përfaqëson
    distanca_m     real                     -- sa larg është ai sensor
);
CREATE INDEX IF NOT EXISTS rruget_geom_idx ON trafiku.rruget USING gist (geom);
CREATE INDEX IF NOT EXISTS rruget_ds_idx   ON trafiku.rruget (datastream_id);

ALTER TABLE trafiku.sensoret ADD COLUMN IF NOT EXISTS emri_rruges text;

-- ---------------------------------------------------------------------
-- Referenca e çdo sensori: "piku normal" = percentili 95 i matjeve.
-- Ngarkesa = vlera / piku normal  (0 = bosh, 1 = sa piku i zakonshëm)
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW trafiku.v_reference AS
SELECT datastream_id,
       greatest(percentile_cont(0.95) WITHIN GROUP (ORDER BY vlera), 1)::real AS piku_normal
FROM trafiku.matjet
GROUP BY datastream_id;

-- Rrugët me gjendjen e tanishme (për QGIS)
CREATE OR REPLACE VIEW trafiku.v_rruget_tani AS
SELECT r.osm_id, r.emri, r.ref, r.highway, r.datastream_id,
       g.vlera, g.fundi,
       round((g.vlera / ref.piku_normal)::numeric, 2) AS ngarkesa,
       r.geom
FROM trafiku.rruget r
JOIN trafiku.v_gjendja_tani g USING (datastream_id)
JOIN trafiku.v_reference ref USING (datastream_id);
