"""Hamburg-Twin: ndërton projektin QGIS nga PostGIS (Faza 2).

Niset në konsolën Python të QGIS:
    exec(open(r"C:/Users/albi_/Hamburg-Twin/qgis/ngarko_projektin.py", encoding="utf-8").read())

Fjalëkalimi NUK ruhet në projekt: lexohet nga %APPDATA%/postgresql/pgpass.conf.
"""

import os

from qgis.core import (Qgis, QgsCategorizedSymbolRenderer, QgsCoordinateReferenceSystem,
                       QgsDataSourceUri, QgsGradientColorRamp, QgsGradientStop, QgsHeatmapRenderer, QgsInterval, QgsMarkerSymbol,
                       QgsPalLayerSettings, QgsProject, QgsProviderRegistry, QgsRasterLayer,
                       QgsRendererCategory, QgsTemporalUtils, QgsTextBufferSettings,
                       QgsTextFormat, QgsVectorLayer, QgsVectorLayerSimpleLabeling, QgsWkbTypes)
from qgis.PyQt.QtGui import QColor, QFont
from qgis.utils import iface

RRENJA = os.path.join(os.path.expanduser("~"), "Hamburg-Twin")
DB = dict(host="localhost", port="5432", dbname="hamburg_twin", user="postgres")
P = QgsProject.instance()


def lidhja_ne_browser():
    """Lidhja 'Hamburg-Twin' te Browser → PostgreSQL (pa fjalëkalim)."""
    md = QgsProviderRegistry.instance().providerMetadata("postgres")
    uri = "host={host} port={port} dbname={dbname} user={user}".format(**DB)
    md.saveConnection(md.createConnection(uri, {}), "Hamburg-Twin")


def shtresa(tabela, celesi, emri, filtri=""):
    uri = QgsDataSourceUri()
    uri.setConnection(DB["host"], DB["port"], DB["dbname"], DB["user"], "")
    uri.setDataSource("trafiku", tabela, "geom", filtri, celesi)
    uri.setSrid("4326")
    uri.setWkbType(QgsWkbTypes.Point)
    uri.setUseEstimatedMetadata(True)
    lyr = QgsVectorLayer(uri.uri(False), emri, "postgres")
    if not lyr.isValid():
        raise RuntimeError(f"Shtresa '{emri}' nuk u hap. A ekziston pgpass.conf?")
    return lyr


def harta_baze():
    url = "type=xyz&url=https://tile.openstreetmap.org/{z}/{x}/{y}.png&zmax=19&zmin=0"
    osm = QgsRasterLayer(url, "OpenStreetMap", "wms")
    osm.renderer().setOpacity(0.6)          # pak e zbehur, që të dallohet trafiku
    return osm


def trafiku_heatmap():
    """Seria kohore si heatmap e peshuar me numrin e makinave."""
    lyr = shtresa("v_matjet", "id", "Trafiku i makinave (heatmap)", "\"lloji\" = 'Kfz'")
    hm = QgsHeatmapRenderer()
    hm.setWeightExpression("vlera")
    hm.setRadius(45)
    hm.setRadiusUnit(Qgis.RenderUnit.Pixels)
    hm.setMaximumValue(300)                 # shkallë fikse → kuadrot krahasohen mes tyre
    # nga e verdha transparente (pak trafik) te e kuqja e errët (shumë trafik)
    ramp = QgsGradientColorRamp(QColor(255, 255, 178, 0), QColor("#bd0026"), False, [
        QgsGradientStop(0.15, QColor(255, 255, 178, 160)),
        QgsGradientStop(0.40, QColor("#fecc5c")),
        QgsGradientStop(0.65, QColor("#fd8d3c")),
        QgsGradientStop(0.85, QColor("#f03b20"))])
    hm.setColorRamp(ramp)
    lyr.setRenderer(hm)
    lyr.setOpacity(0.85)

    tp = lyr.temporalProperties()
    tp.setIsActive(True)
    tp.setMode(Qgis.VectorTemporalMode.FeatureDateTimeStartAndEndFromFields)
    tp.setStartField("fillimi")
    tp.setEndField("fundi")
    return lyr


def gjendja_tani():
    """Matja më e fundit për çdo sensor: jeshile = aktiv, e kuqe = pa sinjal."""
    lyr = shtresa("v_gjendja_tani", "datastream_id", "Sensorët: gjendja tani", "\"lloji\" = 'Kfz'")
    kategorite = []
    for vlera, ngjyra, forma, emri in (("aktiv", "#1a9850", "circle", "aktiv"),
                                       ("pa sinjal", "#d73027", "cross2", "pa sinjal")):
        sym = QgsMarkerSymbol.createSimple({"name": forma, "color": ngjyra, "size": "3",
                                            "outline_color": "white", "outline_width": "0.4"})
        kategorite.append(QgsRendererCategory(vlera, sym, emri))
    lyr.setRenderer(QgsCategorizedSymbolRenderer("statusi", kategorite))

    etiketa = QgsPalLayerSettings()
    etiketa.fieldName = "vlera"
    fmt = QgsTextFormat()
    fmt.setFont(QFont("Segoe UI", 8))
    fmt.setColor(QColor("#222222"))
    buf = QgsTextBufferSettings()
    buf.setEnabled(True)
    buf.setSize(1)
    buf.setColor(QColor("white"))
    fmt.setBuffer(buf)
    etiketa.setFormat(fmt)
    lyr.setLabeling(QgsVectorLayerSimpleLabeling(etiketa))
    lyr.setLabelsEnabled(True)
    return lyr


def kontrolluesi_kohor():
    tc = iface.mapCanvas().temporalController()
    tc.setTemporalExtents(QgsTemporalUtils.calculateTemporalRangeForProject(P))
    tc.setFrameDuration(QgsInterval(15 * 60))
    tc.setNavigationMode(Qgis.TemporalNavigationMode.Animated)
    tc.setFramesPerSecond(6)
    tc.setCurrentFrameNumber(0)
    return tc


# ---------------------------------------------------------------------------
P.clear()
P.setCrs(QgsCoordinateReferenceSystem("EPSG:3857"))
P.setTitle("Hamburg-Twin: trafiku")
lidhja_ne_browser()

for lyr in (harta_baze(), trafiku_heatmap(), gjendja_tani()):   # renditja: poshtë → lart
    P.addMapLayer(lyr)

sensoret = P.mapLayersByName("Sensorët: gjendja tani")[0]
iface.setActiveLayer(sensoret)
iface.zoomToActiveLayer()

tc = kontrolluesi_kohor()
skedari = os.path.join(RRENJA, "qgis", "hamburg_twin.qgz")
P.write(skedari)
print(f"Gati: {tc.totalFrameCount()} kuadro | projekti: {skedari}")
