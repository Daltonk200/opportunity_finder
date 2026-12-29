"""Write the country table for the dashboard: python -m collector.export_countries"""
import json
from pathlib import Path

from .countries import countries

OUT = Path(__file__).resolve().parent.parent / "web" / "src" / "lib" / "countries.json"

if __name__ == "__main__":
    data = [{"code": c.code, "name": c.name, "groups": sorted(c.groups)}
            for c in sorted(countries().values(), key=lambda c: c.name)]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {len(data)} countries to {OUT}")
