# Construit data/ciqual.json à partir de la table Ciqual de l'Anses (licence ouverte Etalab).
# Format compact : {"source": ..., "cols": [...], "foods": [[nom, kcal, glucides, protéines, lipides, sucres, fibres], ...]}
# Valeurs pour 100 g. Lancé par GitHub Actions quand le fichier n'existe pas encore.

import json
import re
import sys
import urllib.request

import pandas as pd

OUT = "data/ciqual.json"
UA = {"User-Agent": "Mozilla/5.0 (RecettesApp/1.0)"}


def get(url, timeout=180):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def candidates():
    # 1. Entrepôt Recherche Data Gouv (version la plus récente)
    try:
        j = json.loads(get("https://entrepot.recherche.data.gouv.fr/api/datasets/:persistentId/?persistentId=doi:10.57745/RDMHWY"))
        files = j["data"]["latestVersion"]["files"]
        xl = [f["dataFile"] for f in files if re.search(r"\.xlsx?$", f["dataFile"]["filename"], re.I)]
        xl.sort(key=lambda d: (("fr" not in d["filename"].lower()), -d.get("filesize", 0)))
        for d in xl:
            print("Candidat entrepôt :", d["filename"])
            yield d["filename"], f"https://entrepot.recherche.data.gouv.fr/api/access/datafile/{d['id']}"
    except Exception as e:
        print("Entrepôt indisponible :", e)
    # 2. data.gouv.fr (Ciqual 2020, Excel FR)
    yield "ciqual2020.xls", "https://www.data.gouv.fr/api/1/datasets/r/bcdb7fec-875c-42aa-ba6e-460adf97aad3"
    # 3. Zenodo (copie Ciqual 2020)
    for rec in ("4770202", "4770600"):
        try:
            j = json.loads(get(f"https://zenodo.org/api/records/{rec}"))
            for f in j.get("files", []):
                if re.search(r"\.xlsx?$", f["key"], re.I):
                    print("Candidat Zenodo :", f["key"])
                    yield f["key"], f["links"]["self"]
        except Exception as e:
            print("Zenodo indisponible :", e)


df = None
for name, url in candidates():
    try:
        raw = get(url)
        ext = ".xlsx" if name.lower().endswith("x") else ".xls"
        path = "/tmp/ciqual" + ext
        open(path, "wb").write(raw)
        print(f"Téléchargé {name} : {len(raw)} octets")
        sheets = pd.read_excel(path, dtype=str, sheet_name=None)
        for sh, d in sheets.items():
            if any("nom" in str(c).lower() and "fr" in str(c).lower() for c in d.columns) and len(d) > 1000:
                df = d
                print("Feuille :", sh, len(d), "lignes")
                break
        if df is not None:
            break
    except Exception as e:
        print(f"Échec {name} : {e}")
if df is None:
    sys.exit("Aucune source Ciqual exploitable")

cols = list(df.columns)
print("Colonnes :", len(cols))


def col(*options, required=True):
    for needles in options:
        for c in cols:
            low = str(c).lower().replace("é", "e")
            if all(n in low for n in needles):
                return c
    if required:
        print("Colonnes disponibles :", cols)
        sys.exit(f"Colonne introuvable : {options}")
    return None


c_name = col(("alim_nom_fr",), ("nom", "fr"))
c_kcal = col(("energie", "kcal", "1169"), ("energie", "kcal"))
c_carbs = col(("glucides", "g/100"), ("glucides",))
c_prot = col(("proteines", "jones"), ("proteines", "6.25"), ("proteines",))
c_fat = col(("lipides", "g/100"), ("lipides",))
c_sugar = col(("sucres", "g/100"), ("sucres",), required=False)
c_fiber = col(("fibres", "g/100"), ("fibres",), required=False)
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
    name = re.sub(r"\s+", " ", str(row[c_name])).strip()
    if not name or name == "nan":
        continue
    vals = [num(row[c]) if c else None for c in (c_kcal, c_carbs, c_prot, c_fat, c_sugar, c_fiber)]
    if vals[0] is None:
        continue
    foods.append([name] + vals)

foods.sort(key=lambda f: f[0])
json.dump(
    {
        "source": "Anses. Table de composition nutritionnelle des aliments Ciqual. Licence ouverte Etalab.",
        "cols": ["nom", "kcal", "glucides", "proteines", "lipides", "sucres", "fibres"],
        "foods": foods,
    },
    open(OUT, "w", encoding="utf-8"),
    ensure_ascii=False,
    separators=(",", ":"),
)
print(f"{len(foods)} aliments écrits dans {OUT}")
