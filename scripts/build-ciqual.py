# Construit data/ciqual.json à partir de la table Ciqual de l'Anses (licence ouverte Etalab).
# Format compact : {"source": ..., "cols": [...], "foods": [[nom, kcal, glucides, protéines, lipides, sucres, fibres], ...]}
# Valeurs pour 100 g. Lancé par GitHub Actions quand le fichier n'existe pas encore.

import json
import re
import sys
import urllib.request

import pandas as pd

URL = "https://www.data.gouv.fr/api/1/datasets/r/bcdb7fec-875c-42aa-ba6e-460adf97aad3"  # Table Ciqual 2020, Excel, FR
OUT = "data/ciqual.json"

req = urllib.request.Request(URL, headers={"User-Agent": "RecettesApp/1.0"})
with urllib.request.urlopen(req, timeout=120) as r:
    raw = r.read()
open("/tmp/ciqual.xls", "wb").write(raw)
print(f"Téléchargé : {len(raw)} octets")

df = pd.read_excel("/tmp/ciqual.xls", dtype=str)
cols = list(df.columns)
print("Colonnes :", len(cols))


def col(*needles, exclude=()):
    for c in cols:
        low = c.lower()
        if all(n in low for n in needles) and not any(e in low for e in exclude):
            return c
    sys.exit(f"Colonne introuvable : {needles}")


c_name = col("alim_nom_fr")
c_kcal = col("energie", "kcal", "1169")
c_carbs = col("glucides", "g/100")
c_prot = col("protéines", "jones")
c_fat = col("lipides", "g/100")
c_sugar = col("sucres", "g/100")
c_fiber = col("fibres", "g/100")
print("Utilisées :", c_name, "|", c_kcal, "|", c_carbs, "|", c_prot, "|", c_fat, "|", c_sugar, "|", c_fiber)


def num(v):
    if v is None or (isinstance(v, float) and pd.isna(v)):
        return None
    s = str(v).strip().replace(",", ".")
    if s in ("", "-", "nan"):
        return None
    if s.lower() == "traces":
        return 0
    m = re.search(r"\d+(?:\.\d+)?", s)
    if not m:
        return None
    x = float(m.group())
    if s.startswith("<"):
        x = x / 2
    return round(x, 2)


foods = []
for _, row in df.iterrows():
    name = str(row[c_name]).strip()
    if not name or name == "nan":
        continue
    vals = [num(row[c]) for c in (c_kcal, c_carbs, c_prot, c_fat, c_sugar, c_fiber)]
    if vals[0] is None:
        continue
    foods.append([name] + vals)

foods.sort(key=lambda f: f[0])
json.dump(
    {
        "source": "Anses. Table de composition nutritionnelle des aliments Ciqual 2020. Licence ouverte Etalab.",
        "cols": ["nom", "kcal", "glucides", "proteines", "lipides", "sucres", "fibres"],
        "foods": foods,
    },
    open(OUT, "w", encoding="utf-8"),
    ensure_ascii=False,
    separators=(",", ":"),
)
print(f"{len(foods)} aliments écrits dans {OUT}")
