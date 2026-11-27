"""Faza 3: analiza e trafikut -> raport HTML me grafikë.

    .venv\\Scripts\\python src\\analiza.py

Përditëson views analitike (db/analiza.sql) dhe shkruan
raporte/raporti_<data>.html + raporte/raporti_fundit.html
"""

import datetime as dt
import json

import db
from konfig import RRENJA, logger

log = logger("analiza")
RAPORTE = RRENJA / "raporte"


def te_dhenat(conn) -> dict:
    q = lambda sql, *a: conn.execute(sql, a).fetchall()

    nga, deri, matje = q("SELECT min(fillimi), max(fundi), count(*) FROM trafiku.matjet")[0]
    sensore, aktive = q("SELECT count(*), count(*) FILTER (WHERE statusi = 'aktiv') FROM trafiku.sensoret")[0]
    plotesia = q("SELECT round(avg(plotesia_pct), 1) FROM trafiku.v_cilesia")[0][0]

    profili = {}
    for lloji, tipi, ora, vlera in q("""
            SELECT lloji, tipi_dites, ora, round(avg(mesatarja_ne_ore))::int
            FROM trafiku.v_profili_javor GROUP BY 1, 2, 3 ORDER BY 1, 2, 3"""):
        profili.setdefault(lloji, {}).setdefault(tipi, [None] * 24)[ora] = vlera

    top = [dict(zip(("zaehlstelle", "mesatarja", "ora", "kulmi"), r)) for r in q("""
            SELECT zaehlstelle, mesatarja_ditore, ora_kulmit, kulmi_ne_ore
            FROM trafiku.v_ngarkesa
            WHERE lloji = 'Kfz' AND mesatarja_ditore IS NOT NULL
            ORDER BY mesatarja_ditore DESC LIMIT 10""")]

    seria = {}
    for ora, lloji, gjithsej in q("""
            SELECT to_char(ora, 'YYYY-MM-DD"T"HH24:00'), lloji, gjithsej
            FROM trafiku.v_qyteti_orar ORDER BY ora"""):
        seria.setdefault(lloji, []).append({"x": ora, "y": int(gjithsej)})

    cilesia = [dict(zip(("zaehlstelle", "lloji", "statusi", "plotesia", "boshlleqe", "max_ore"), r)) for r in q("""
            SELECT zaehlstelle, lloji, statusi, plotesia_pct::float, boshlleqe,
                   round(extract(epoch FROM boshlleku_max) / 3600, 1)::float
            FROM trafiku.v_cilesia
            WHERE plotesia_pct < 99.5 OR statusi = 'pa sinjal'
            ORDER BY plotesia_pct""")]

    # pikët e qytetit (ditë pune, makina): ora me mesataren më të lartë para dhe pas mesditës
    kfz = profili.get("Kfz", {}).get("ditë pune", [None] * 24)
    kulm = lambda orat: max(orat, key=lambda h: kfz[h] or 0)
    return {
        "gjeneruar": dt.datetime.now().strftime("%d.%m.%Y %H:%M"),
        "nga": nga.astimezone().strftime("%d.%m.%Y %H:%M") if nga else "–",
        "deri": deri.astimezone().strftime("%d.%m.%Y %H:%M") if deri else "–",
        "matje": matje, "sensore": sensore, "aktive": aktive, "plotesia": float(plotesia or 0),
        "kulmi_mengjes": kulm(range(5, 12)), "kulmi_mbremje": kulm(range(12, 21)),
        "profili": profili, "top": top, "seria": seria, "cilesia": cilesia,
    }


HTML = r"""<!DOCTYPE html>
<html lang="sq"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hamburg-Twin · Analiza e trafikut</title>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4"></script>
<script src="https://cdn.jsdelivr.net/npm/chartjs-adapter-date-fns@3"></script>
<style>
 :root{--bg:#f6f7f9;--card:#fff;--ink:#1d2430;--mute:#6b7280;--line:#e5e7eb;--kfz:#d7301f;--fahrrad:#2b8cbe;--sv:#6a51a3}
 *{box-sizing:border-box} body{margin:0;font:15px/1.5 "Segoe UI",system-ui,sans-serif;background:var(--bg);color:var(--ink)}
 header{padding:28px 32px 8px} h1{margin:0;font-size:26px} .sub{color:var(--mute)}
 main{padding:16px 32px 40px;display:grid;gap:18px;grid-template-columns:repeat(12,1fr)}
 .card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:18px 20px}
 .kpi{grid-column:span 3} .kpi b{display:block;font-size:28px} .kpi span{color:var(--mute);font-size:13px}
 .w6{grid-column:span 6} .w12{grid-column:span 12}
 h2{font-size:16px;margin:0 0 4px} .note{color:var(--mute);font-size:13px;margin:0 0 12px}
 table{width:100%;border-collapse:collapse;font-size:14px} th,td{padding:7px 8px;border-bottom:1px solid var(--line);text-align:left}
 th{color:var(--mute);font-weight:600} td.n{text-align:right;font-variant-numeric:tabular-nums}
 .bar{height:8px;border-radius:4px;background:var(--kfz);opacity:.75}
 .pill{padding:2px 8px;border-radius:99px;font-size:12px} .ok{background:#e7f5ec;color:#1a7f37} .bad{background:#fde8e7;color:#b42318}
 @media(max-width:900px){.kpi{grid-column:span 6}.w6{grid-column:span 12}}
</style></head><body>
<header><h1>Hamburg-Twin · Analiza e trafikut</h1>
<div class="sub" id="periudha"></div></header>
<main>
 <div class="card kpi"><span>Matje në databazë</span><b id="k1"></b></div>
 <div class="card kpi"><span>Sensorë aktivë</span><b id="k2"></b></div>
 <div class="card kpi"><span>Plotësia e të dhënave</span><b id="k3"></b></div>
 <div class="card kpi"><span>Pikët e qytetit (ditë pune)</span><b id="k4"></b></div>

 <div class="card w6"><h2>Një ditë tipike: makina</h2>
  <p class="note">Mesatarja e automjeteve në orë për një pikë numërimi, sipas orës së ditës.</p>
  <canvas id="profKfz" height="200"></canvas></div>
 <div class="card w6"><h2>Një ditë tipike: biçikleta</h2>
  <p class="note">Biçikletat kanë pikë më të mprehta: rruga për në punë dhe kthimi.</p>
  <canvas id="profFahrrad" height="200"></canvas></div>

 <div class="card w12"><h2>I gjithë qyteti, orë pas ore</h2>
  <p class="note">Shuma e të gjithë sensorëve. Shiko ritmin e ditëve dhe ndryshimin në fundjavë.</p>
  <canvas id="seria" height="90"></canvas></div>

 <div class="card w6"><h2>10 pikat më të ngarkuara (makina)</h2>
  <p class="note">Mesatarja ditore në ditë të plota, me orën e pikut në ditë pune.</p>
  <table id="top"><thead><tr><th>Pika</th><th></th><th class="n">Automjete / ditë</th><th class="n">Piku</th></tr></thead><tbody></tbody></table></div>
 <div class="card w6"><h2>Cilësia e të dhënave</h2>
  <p class="note">Sensorët me boshllëqe ose pa sinjal. Këtë binjaku duhet ta dijë vetë.</p>
  <table id="cil"><thead><tr><th>Pika</th><th>Lloji</th><th class="n">Plotësia</th><th class="n">Boshllëqe</th><th class="n">Më i gjati</th><th>Statusi</th></tr></thead><tbody></tbody></table></div>
</main>
<script>
const D = __TE_DHENAT__;
const f = n => n.toLocaleString('de-DE');
document.getElementById('periudha').textContent = `Të dhënat: ${D.nga} – ${D.deri} · gjeneruar ${D.gjeneruar} · burimi: Urban Data Platform Hamburg`;
k1.textContent = f(D.matje); k2.textContent = `${D.aktive} / ${D.sensore}`;
k3.textContent = `${D.plotesia.toLocaleString('de-DE')} %`;
k4.textContent = `${String(D.kulmi_mengjes).padStart(2,'0')}:00 · ${String(D.kulmi_mbremje).padStart(2,'0')}:00`;

const orat = [...Array(24).keys()].map(h => String(h).padStart(2,'0'));
function profil(id, lloji, ngjyra){
  const p = D.profili[lloji] || {};
  new Chart(document.getElementById(id), {type:'line', data:{labels:orat, datasets:[
    {label:'Ditë pune', data:p['ditë pune']||[], borderColor:ngjyra, backgroundColor:ngjyra+'22', fill:true, tension:.35, pointRadius:0, borderWidth:2.5},
    {label:'Fundjavë', data:p['fundjavë']||[], borderColor:'#9ca3af', borderDash:[6,4], tension:.35, pointRadius:0, borderWidth:2}]},
    options:{plugins:{legend:{position:'bottom'}}, scales:{y:{beginAtZero:true, title:{display:true,text:'automjete / orë'}}}}});
}
profil('profKfz','Kfz','#d7301f'); profil('profFahrrad','Fahrrad','#2b8cbe');

const ngj = {Kfz:'#d7301f', Fahrrad:'#2b8cbe', Schwerverkehr:'#6a51a3'};
const emra = {Kfz:'Makina', Fahrrad:'Biçikleta', Schwerverkehr:'Kamionë'};
new Chart(seria, {type:'line', data:{datasets:Object.entries(D.seria).map(([l,v]) => ({label:emra[l]||l, data:v,
  borderColor:ngj[l], pointRadius:0, borderWidth:1.6, tension:.2, yAxisID: l==='Kfz'?'y':'y2'}))},
  options:{interaction:{mode:'index',intersect:false}, plugins:{legend:{position:'bottom'}},
    scales:{x:{type:'time', time:{unit:'day', displayFormats:{day:'dd.MM'}}},
            y:{beginAtZero:true, title:{display:true,text:'makina / orë'}},
            y2:{beginAtZero:true, position:'right', grid:{drawOnChartArea:false}, title:{display:true,text:'biçikleta, kamionë'}}}}});

const maxTop = Math.max(...D.top.map(r => r.mesatarja), 1);
document.querySelector('#top tbody').innerHTML = D.top.map(r => `<tr><td>${r.zaehlstelle}</td>
  <td style="width:35%"><div class="bar" style="width:${100*r.mesatarja/maxTop}%"></div></td>
  <td class="n">${f(r.mesatarja)}</td><td class="n">${String(r.ora).padStart(2,'0')}:00</td></tr>`).join('');

document.querySelector('#cil tbody').innerHTML = D.cilesia.length ? D.cilesia.map(r => `<tr><td>${r.zaehlstelle}</td><td>${emra[r.lloji]||r.lloji}</td>
  <td class="n">${r.plotesia.toLocaleString('de-DE')} %</td><td class="n">${r.boshlleqe}</td><td class="n">${r.max_ore} orë</td>
  <td><span class="pill ${r.statusi==='aktiv'?'ok':'bad'}">${r.statusi}</span></td></tr>`).join('')
  : '<tr><td colspan="6">Të gjithë sensorët janë të plotë. 👌</td></tr>';
</script></body></html>
"""


def main() -> None:
    with db.lidhu() as conn:
        conn.execute((RRENJA / "db" / "analiza.sql").read_text(encoding="utf-8"))
        conn.commit()
        d = te_dhenat(conn)
    RAPORTE.mkdir(exist_ok=True)
    html = HTML.replace("__TE_DHENAT__", json.dumps(d, ensure_ascii=False, default=str))
    sot = RAPORTE / f"raporti_{dt.date.today():%Y-%m-%d}.html"
    for path in (sot, RAPORTE / "raporti_fundit.html"):
        path.write_text(html, encoding="utf-8")
    log.info(f"Raporti: {sot} | {d['matje']} matje | plotësia {d['plotesia']} % "
             f"| pikët {d['kulmi_mengjes']}:00 / {d['kulmi_mbremje']}:00 | {len(d['cilesia'])} sensorë me probleme")


if __name__ == "__main__":
    main()
