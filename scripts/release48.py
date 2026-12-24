"""Merge the reviewed production 4.8 tables into the pinned StarRailRes base.
Only the offline importer needs Python + xxhash. Never convert 64-bit text IDs to floats.
"""
import json
import re
import sys
import urllib.request
from pathlib import Path
import xxhash

ROOT = Path(__file__).resolve().parents[1]
REV = "dde48a7383175f4f12782d145f57c3054d3a5c93"
SOURCE = "https://raw.githubusercontent.com/DimbreathBot/TurnBasedGameData/" + REV
ART = {
    "1514": {
        "portrait": "https://i.gachabase.net/4PY26xzy2Ir3ADbZjxsfJcvP427y9rUk_52FbLDRzyA/q:50/f:webp/plain/hsr/assets/b6630831011ddc01b175aff98a3c4f48.png",
        "icon": "https://i.gachabase.net/_CjBMrzbfD6kmJiM21JXvqNysi3EBUZrPUhlta44bsg/q:50/f:webp/plain/hsr/assets/ac8b25ec99a6790fbe48a1282a3e7bdd.png"
    },
    "1515": {
        "portrait": "https://i.gachabase.net/J71hBplpPgvSx-B4vO2UOUTAHSqYQfIVsYuLDkjbAqE/q:50/f:webp/plain/hsr/assets/5ebb24c5af224b6ca2828c1eb2f7844b.png",
        "icon": "https://i.gachabase.net/9zir9DH0vM5PPPl85wdZUvePYGfBXF_WNIyvnIl5EjI/q:50/f:webp/plain/hsr/assets/b2e25a3498ff343cfe11749bb1250f97.png"
    },
    "23066": {
        "icon": "https://i.gachabase.net/yZT6ToMXo8_5WVL33zHH1kqqMCYXEcpTrGshtln5R6s/q:50/f:webp/plain/hsr/assets/00cf320c30a8caf7368e1d11537553c5.png"
    },
    "23067": {
        "icon": "https://i.gachabase.net/qoapA32ujQqaUay7V2dar_zcRvjn5ZDCSIAMOHsFPlQ/q:50/f:webp/plain/hsr/assets/b348811621b9d0005c6254790055fabb.png"
    }
}
CACHE = ROOT / "artifacts/test-results/raw48"
CACHE.mkdir(parents=True, exist_ok=True)


def load(name):
    file = CACHE / (name + ".json")
    if not file.exists():
        folder = "TextMap" if name.startswith("TextMap") else "ExcelOutput"
        with urllib.request.urlopen(f"{SOURCE}/{folder}/{file.name}", timeout=180) as response:
            raw = response.read()
        json.loads(raw)
        file.write_bytes(raw)
    return json.loads(file.read_bytes())


ru = load("TextMapRU_0") | load("TextMapRU_1") | load("TextMapMainRU")


def text(key):
    if not key:
        return ""
    num = key["Hash"] if isinstance(key, dict) else xxhash.xxh64_intdigest(key.encode())
    return re.sub("<[^>]+>", "", ru.get(str(num), "")).replace("\\n", "\n")


def params(row):
    return [p.get("Value", 0) for p in row["ParamList"]]


def props(rows):
    return [dict(type=p["PropertyType"], value=p["Value"].get("Value", 0)) for p in rows]


def items(rows):
    return [dict(id=str(p["ItemID"]), num=p["ItemNum"]) for p in rows]


def stats(row, character):
    result = {}
    for key, name in [("hp", "HP"), ("atk", "Attack"), ("def", "Defence")]:
        base = name + "Base" if character else "Base" + name
        step = name + "Add" if character else base + "Add"
        result[key] = dict(base=row[base]["Value"], step=row[step]["Value"])
    if character:
        for key, name in [("spd", "SpeedBase"), ("taunt", "BaseAggro"),
                          ("crit_rate", "CriticalChance"), ("crit_dmg", "CriticalDamage")]:
            result[key] = dict(base=row[name]["Value"], step=0)
    return result


def group(rows, key, value):
    return sorted((row for row in rows if row[key] == value),
                  key=lambda p: p.get("Level", p.get("Promotion", 0)))


def format_rank(template, values):
    def replace(m):
        v = values[int(m[1]) - 1] * (100 if m[2] else 1)
        return f"{v:g}".replace(".", ",") + m[2]
    return re.sub(r"#(\d+)\[[if]\d*\](%?)", replace, template)


def character(cid, english):
    suffix = "LD" if cid in (1514, 1515) else ""
    cfg = group(load("AvatarConfig"+suffix), "AvatarID", cid)[0]
    skills = load("AvatarSkillConfig"+suffix)
    points = group(load("AvatarSkillTreeConfig"+suffix), "AvatarID", cid)
    ranks = load("AvatarRankConfig"+suffix)
    art = ART.get(str(cid), {})
    icon = art.get("icon", f"icon/character/{cid}.png")
    ids = list(dict.fromkeys(x["PointID"] for x in points))
    put("characters", cid, name=text(cfg["AvatarName"]), tag=cfg["AvatarVOTag"], rarity=5,
        path=cfg["AvatarBaseType"], element=cfg["DamageType"], max_sp=cfg["SPNeed"]["Value"],
        ranks=list(map(str, cfg["RankIDList"])), skills=list(map(str, cfg["SkillList"])),
        skill_trees=list(map(str, ids)), icon=icon, preview=art.get("portrait",f"image/character_preview/{cid}.png"),
        portrait=art.get("portrait",f"image/character_portrait/{cid}.png"))
    patch.setdefault("english_names", {})[str(cid)] = english
    put("character_promotions", cid, values=[stats(x, True) for x in
        group(load("AvatarPromotionConfig"+suffix), "AvatarID", cid)])
    for sid in cfg["SkillList"]:
        rows = group(skills, "SkillID", sid)
        s = rows[0]
        put("character_skills", sid, name=text(s["SkillName"]), max_level=len(rows),
            element=cfg["DamageType"], type=s.get("SkillCategory", "MazeNormal"),
            type_text=text(s.get("SkillTypeDesc")), effect=s.get("SkillEffect", ""),
            effect_text=text(s.get("SkillTag")), simple_desc=text(s.get("SimpleSkillDesc")),
            desc=text(s.get("SkillDesc")), params=list(map(params, rows)), icon=icon,
            energy=s.get("SPBase", {}).get("Value", 0), sp=s.get("BPAdd", {}).get("Value", 0),
            toughness=[a.get("Value", 0)/3 for a in s["ShowStanceList"]])
    for pid in ids:
        rows = group(points, "PointID", pid)
        p = rows[0]
        put("character_skill_trees", pid, name=text(p["PointName"]), max_level=len(rows),
            desc=text(p["PointDesc"]), params=list(map(params, rows)), anchor=p["AnchorType"],
            pre_points=list(map(str, p["PrePoint"])),
            level_up_skills=[dict(id=str(sid), num=1) for sid in p["LevelUpSkillID"]],
            levels=[dict(promotion=x.get("AvatarPromotionLimit",0), level=x.get("AvatarLevelLimit",0),
                         properties=props(x["StatusAddList"]), materials=items(x["MaterialList"])) for x in rows],
            icon=icon)
    for rid in cfg["RankIDList"]:
        r = group(ranks, "RankID", rid)[0]
        values = [p.get("Value", 0) for p in r["Param"]]
        desc = text(r["Desc"])
        if rid == 151102:
            series = patch["character_skills"]["151129"]
            desc = desc.split("#{")[0] + format_rank(series["desc"], series["params"][1])
        put("character_ranks", rid, name=text(r["Name"]), rank=r["Rank"], params=values,
            desc=format_rank(desc, values), materials=items(r["UnlockCost"]), icon=icon,
            level_up_skills=[dict(id=k, num=v) for k,v in r["SkillAddLevelList"].items()])


def cone(cid):
    c = group(load("EquipmentConfig"), "EquipmentID", cid)[0]
    item = group(load("ItemConfigEquipment"), "ID", cid)[0]
    art = ART[str(cid)]["icon"]
    put("light_cones", cid, name=text(c["EquipmentName"]), rarity=5, path=c["AvatarBaseType"],
        desc=text(item["ItemBGDesc"]), icon=art, portrait=art, preview=art)
    rows = group(load("EquipmentSkillConfig"), "SkillID", cid)
    put("light_cone_ranks", cid, skill=text(rows[0]["SkillName"]), desc=text(rows[0]["SkillDesc"]),
        params=list(map(params, rows)), properties=[props(x["AbilityProperty"]) for x in rows])
    put("light_cone_promotions", cid, values=[stats(x, False) for x in
        group(load("EquipmentPromotionConfig"), "EquipmentID", cid)])


patch = {}


def put(table, key, **values):
    patch.setdefault(table, {})[str(key)] = dict(id=str(key), **values)


destination = Path(sys.argv[1]) if len(sys.argv)>1 else ROOT / "data/game-data.js"
marker = "// Production supplement 4.8"
base = destination.read_text(encoding="utf-8").split(marker)[0].rstrip()
original = json.loads(base.split("window.HSR_DATA = ",1)[1].removesuffix(";"))
if original["meta"]["revision"] != "dbe8cdfcfb0bf657b9fe1cf92d5537f118ccb487" or original["meta"]["equipment_revision"] != "03907e798b46f9eb109a1f882055cdf49ce3d374":
    raise ValueError("Review release delta for this new base before applying 4.8")
for cid, name in [(1511,"Aeon Aha"), (1514,"Ellen"), (1515,"Astra Yao")]:
    character(cid, name)
for cid in (23066, 23067):
    cone(cid)
for name, field, table in [("AvatarConfig","AvatarID","characters"), ("EquipmentConfig","EquipmentID","light_cones")]:
    raw = load(name) + (load(name+"LD") if name=="AvatarConfig" else [])
    if set(original[table]) | set(patch[table]) != {str(x[field]) for x in raw}:
        raise ValueError(f"Unexpected {table} delta")
    merged = original[table] | patch[table]
    for row in raw:
        card = merged[str(row[field])]
        if card["path"] != row["AvatarBaseType"]:
            raise ValueError(f"Path changed for {row[field]}")
        if table == "characters" and card["max_sp"] != row.get("SPNeed", {}).get("Value"):
            raise ValueError(f"Energy cost changed for {row[field]}")

# Check the retained StarRailRes values as well as additions. Base tables round
# coefficients and stats, so reject differences larger than their precision.
for kind, prefix, field in [("Avatar", "character", "AvatarID"), ("Equipment", "light_cone", "EquipmentID")]:
    promotions = prefix + "_promotions"
    levels = original[promotions] | patch[promotions]
    skill_table = "character_skills" if kind == "Avatar" else "light_cone_ranks"
    skills = original[skill_table] | patch[skill_table]
    for suffix in (("", "LD") if kind == "Avatar" else ("",)):
        for row in load(kind + "PromotionConfig" + suffix):
            key = str(row[field])
            values = levels[key]["values"]
            index = row.get("Promotion", 0)
            level = values[index] if isinstance(values, list) else values[str(index)]
            for stat, production in stats(row, kind == "Avatar").items():
                if stat in ("hp", "atk", "def") and any(
                        abs(level[stat][k] - v) > .001 for k, v in production.items()):
                    raise ValueError(f"Review {key} promotion {index} {stat}")
        for row in load(kind + "SkillConfig" + suffix):
            key = str(row["SkillID"])
            if key not in skills or not row["ParamList"]:
                continue
            catalog = skills[key]["params"][row["Level"]-1]
            if any(abs(x-y) > .0001 for x,y in zip(catalog, params(row), strict=True)):
                raise ValueError(f"Review {key} level {row['Level']}")
# Set 135 has item records, but no bonuses or released effects in this build.
pending = [x for x in load("RelicSetConfig") if str(x["SetID"]) not in original["relic_sets"]]
effects = group(load("RelicSetSkillConfig"), "SetID", 135)
if [x["SetID"] for x in pending] != [135] or len(effects)!=2 or any(
        x["PropertyList"] or x["AbilityName"] or x["AbilityParamList"] or text(x["SkillDesc"]) for x in effects):
    raise ValueError("Review relic changes before publishing")
pieces = {str(x["ID"]): x for x in load("RelicConfig") if x["Rarity"] == "CombatPowerRelicRarity5"}
if set(pieces) != set(original["relics"]) | {"61351","61352","61353","61354"}:
    raise ValueError("Unexpected 5-star relic IDs")
for key, item in original["relics"].items():
    row = pieces[key]
    for field, attr in [("SetID","set_id"), ("Type","type"), ("MaxLevel","max_level"),
                        ("MainAffixGroup","main_affix_id"), ("SubAffixGroup","sub_affix_id")]:
        if str(row[field]) != str(item[attr]):
            raise ValueError(f"Relic {key} changed: {field}")
for row in load("RelicSetSkillConfig"):
    if row["SetID"] == 135:
        continue
    values = [dict(type=p["FODBMMCKAEN"], value=p["MNDFOPKBHKP"]["Value"]) for p in row["PropertyList"]]
    if values != original["relic_sets"][str(row["SetID"])]["properties"][row["RequireNum"]//2-1]:
        raise ValueError(f"Review set bonus {row['SetID']}")
# Retain the production precision even when the previous source rounded substats.
for kind in ("Main", "Sub"):
    table = "relic_" + kind.lower() + "_affixes"
    groups = original[table]
    seen = set()
    for row in load("Relic"+kind+"AffixConfig"):
        key, aid = str(row["GroupID"]), str(row["AffixID"])
        if key not in groups:
            continue
        seen.add((key,aid))
        affix = groups[key]["affixes"][aid]
        if affix["property"] != row["Property"] or affix.get("step_num") != row.get("StepNum"):
            raise ValueError(f"Review {table} {key}/{aid}")
        affix.update(base=row["BaseValue"]["Value"], step=row["LevelAdd" if kind=="Main" else "StepValue"]["Value"])
    if seen != {(key, aid) for key,g in groups.items() for aid in g["affixes"]}:
        raise ValueError(f"Incomplete {table}")
    patch[table] = groups
patch["meta"] = dict(game_version="4.8", release_revision=REV, release_source=SOURCE,
                     release_build="OSPRODWin4.8.0_D17736805_A17718909_L17718909")
output = base + "\n" + marker + " · scripts/release48.py\n"
for table, values in patch.items():
    output += f"Object.assign(window.HSR_DATA.{table}," + json.dumps(values, ensure_ascii=False, separators=(",",":")) + ");\n"
temporary = destination.with_suffix(".release.tmp")
temporary.write_text(output, encoding="utf-8", newline="\n")
temporary.replace(destination)
