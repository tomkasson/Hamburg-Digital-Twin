-- =====================================================================
-- Hamburg-Twin: views analitike (Faza 3)
-- Kohët llogariten në orën e Hamburgut (Europe/Berlin).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Cilësia e të dhënave: sa matje ka çdo sensor kundrejt sa duhej të kishte,
-- sa boshllëqe ka dhe sa i gjatë është boshllëku më i madh.
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW trafiku.v_cilesia AS
WITH kufijte AS (
    SELECT min(fillimi) AS nga, max(fillimi) AS deri FROM trafiku.matjet
), hapat AS (
    SELECT datastream_id,
           lead(fillimi) OVER (PARTITION BY datastream_id ORDER BY fillimi) - fillimi AS hapi
    FROM trafiku.matjet
), per_sensor AS (
    SELECT datastream_id,
           count(*)                                            AS matje,
           count(*) FILTER (WHERE hapi > interval '15 minutes') AS boshlleqe,
           max(hapi) - interval '15 minutes'                   AS boshlleku_max
    FROM hapat
    GROUP BY datastream_id
)
SELECT s.datastream_id,
       s.zaehlstelle,
       s.lloji,
       s.statusi,
       coalesce(p.matje, 0)                                          AS matje,
       (extract(epoch FROM k.deri - k.nga) / 900)::int + 1           AS te_pritura,
       round(100.0 * coalesce(p.matje, 0)
             / ((extract(epoch FROM k.deri - k.nga) / 900) + 1), 1)  AS plotesia_pct,
       coalesce(p.boshlleqe, 0)                                      AS boshlleqe,
       greatest(p.boshlleku_max, interval '0')                       AS boshlleku_max,
       s.matja_fundit,
       s.geom
FROM trafiku.sensoret s
CROSS JOIN kufijte k
LEFT JOIN per_sensor p USING (datastream_id);

-- ---------------------------------------------------------------------
-- Profili javor: mesatarja e automjeteve NË ORË, sipas orës së ditës,
-- veçmas për ditë pune dhe fundjavë.
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW trafiku.v_profili_javor AS
SELECT s.datastream_id,
       s.zaehlstelle,
       s.lloji,
       CASE WHEN extract(isodow FROM m.fillimi AT TIME ZONE 'Europe/Berlin') IN (6, 7)
            THEN 'fundjavë' ELSE 'ditë pune' END                       AS tipi_dites,
       extract(hour FROM m.fillimi AT TIME ZONE 'Europe/Berlin')::int AS ora,
       round(avg(m.vlera) * 4)::int                                   AS mesatarja_ne_ore,
       count(*)                                                       AS matje,
       s.geom
FROM trafiku.matjet m
JOIN trafiku.sensoret s USING (datastream_id)
GROUP BY s.datastream_id, s.zaehlstelle, s.lloji, tipi_dites, ora, s.geom;

-- ---------------------------------------------------------------------
-- Ngarkesa e çdo pike: mesatarja ditore + ora e pikut në ditë pune.
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW trafiku.v_ngarkesa AS
WITH ditore AS (
    SELECT datastream_id,
           (fillimi AT TIME ZONE 'Europe/Berlin')::date AS dita,
           sum(vlera) AS gjithsej,
           count(*)   AS matje
    FROM trafiku.matjet
    GROUP BY 1, 2
), mesatarja AS (                       -- vetëm ditë të plota (≥ 90 nga 96 matje)
    SELECT datastream_id, round(avg(gjithsej))::int AS mesatarja_ditore, count(*) AS dite
    FROM ditore WHERE matje >= 90
    GROUP BY datastream_id
), kulmi AS (
    SELECT DISTINCT ON (datastream_id) datastream_id, ora AS ora_kulmit, mesatarja_ne_ore AS kulmi_ne_ore
    FROM trafiku.v_profili_javor
    WHERE tipi_dites = 'ditë pune'
    ORDER BY datastream_id, mesatarja_ne_ore DESC
)
SELECT s.datastream_id, s.zaehlstelle, s.lloji,
       m.mesatarja_ditore, m.dite, k.ora_kulmit, k.kulmi_ne_ore, s.geom
FROM trafiku.sensoret s
LEFT JOIN mesatarja m USING (datastream_id)
LEFT JOIN kulmi k     USING (datastream_id);

-- ---------------------------------------------------------------------
-- Qyteti: shuma e të gjithë sensorëve për çdo orë, sipas llojit.
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW trafiku.v_qyteti_orar AS
SELECT date_trunc('hour', m.fillimi AT TIME ZONE 'Europe/Berlin') AS ora,
       s.lloji,
       sum(m.vlera)                     AS gjithsej,
       count(DISTINCT m.datastream_id)  AS sensore
FROM trafiku.matjet m
JOIN trafiku.sensoret s USING (datastream_id)
GROUP BY 1, 2;
