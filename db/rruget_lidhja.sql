-- =====================================================================
-- Map-matching: lidh sensorët (makina) me rrugët. Niset pas çdo importi.
-- Parametrat: %(kapja_m)s = sa larg mund të jetë sensori nga rruga e vet
--             %(rrezja_m)s = deri ku shtrihet sensori përgjatë së njëjtës rrugë
-- =====================================================================

-- 1) Çdo sensor merr emrin e rrugës më të afërt (brenda kapja_m metrave)
UPDATE trafiku.sensoret s
   SET emri_rruges = (
       SELECT coalesce(r.emri, r.ref)
       FROM trafiku.rruget r
       WHERE ST_DWithin(r.geom::geography, s.geom::geography, %(kapja_m)s)
         AND coalesce(r.emri, r.ref) IS NOT NULL
       ORDER BY r.geom::geography <-> s.geom::geography
       LIMIT 1);

-- 2) Çdo segment rruge merr sensorin më të afërt që ndodhet në të njëjtën rrugë
UPDATE trafiku.rruget SET datastream_id = NULL, distanca_m = NULL;

UPDATE trafiku.rruget r
   SET datastream_id = z.datastream_id,
       distanca_m    = z.distanca
  FROM (
    SELECT DISTINCT ON (r2.osm_id)
           r2.osm_id, s.datastream_id,
           ST_Distance(r2.geom::geography, s.geom::geography) AS distanca
    FROM trafiku.rruget r2
    JOIN trafiku.sensoret s
      ON s.lloji = 'Kfz'
     AND s.emri_rruges IS NOT NULL
     AND s.emri_rruges = coalesce(r2.emri, r2.ref)
     AND ST_DWithin(r2.geom::geography, s.geom::geography, %(rrezja_m)s)
    ORDER BY r2.osm_id, ST_Distance(r2.geom::geography, s.geom::geography)
  ) z
 WHERE r.osm_id = z.osm_id;
