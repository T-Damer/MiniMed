"""Choose representative source statements for each КР using the local inference runtime.
Run on the compiler's candidate pack, then compile again to apply the saved choices.
The model can select numbered evidence only. Its own prose never enters the pack.
"""

import json
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path("apps/app/public/content/kr-briefings")
DRAFTS = Path("data/intermediate/kr-brief-drafts")
SELECTION = Path("data/intermediate/kr-brief-selections")
STAGES = {
    "definition": "Определение",
    "etiology": "Причины",
    "classification": "Классификация",
    "epidemiology": "Эпидемиология",
    "diagnostics": "Диагноз",
    "treatment": "Лечение",
    "rehabilitation": "Контроль",
    "timing": "Сроки",
}


def select(title: str, options: dict[str, list[dict[str, str]]]) -> dict[str, int]:
    lines = [
        f"КР «{title}». Для каждого раздела выбери номер главного, клинически конкретного тезиса для краткого обзора. Предпочитай критерии диагноза и первую линию лечения. Верни JSON-массив номеров по порядку разделов."
    ]
    groups = []
    for stage, candidates in options.items():
        if len(candidates) < 2:
            continue
        groups.append(stage)
        lines.append(
            STAGES[stage]
            + ": "
            + " | ".join(f"{i + 1}. {x['text'][:98]}" for i, x in enumerate(candidates))
        )
    if not groups:
        return {}
    body = json.dumps(
        {
            "model": "capri-reflex",
            "temperature": 0,
            "max_tokens": 48,
            "messages": [{"role": "user", "content": "\n".join(lines)}],
            "response_format": {
                "type": "json_schema",
                "json_schema": {
                    "name": "indices",
                    "schema": {
                        "type": "array",
                        "items": {"type": "integer", "minimum": 1, "maximum": 3},
                        "minItems": len(groups),
                        "maxItems": len(groups),
                    },
                },
            },
        }
    ).encode()
    request = Request(
        "http://127.0.0.1:8655/v1/chat/completions",
        data=body,
        headers={"Content-Type": "application/json"},
    )
    with urlopen(request, timeout=120) as response:
        result = json.load(response)
    indices = json.loads(result["choices"][0]["message"]["content"])
    if len(groups) != len(indices):
        raise ValueError("invalid number of selections")
    return {
        stage: index - 1
        for stage, index in zip(groups, indices, strict=True)
        if 1 <= index <= len(options[stage])
    }


def main() -> None:
    SELECTION.mkdir(exist_ok=True, parents=True)
    for file in sorted(ROOT.glob("*.json")):
        brief = json.loads(file.read_bytes())
        output = SELECTION / file.name
        if (DRAFTS / file.name).exists():
            continue
        if (
            output.exists()
            and json.loads(output.read_bytes())["sourceSha256"] == brief["sourceSha256"]
        ):
            continue
        options: dict[str, list[dict[str, str]]] = {}
        for section in brief["schemeSections"]:
            for point in section.get("points", []):
                group = options.setdefault(section["stage"], [])
                group.append(
                    dict(point, sectionId=section["sectionId"], stage=section["stage"])
                )
        # Offer a small selection of intact, readable statements. Keep source order on ties.
        for stage, points in options.items():
            points.sort(
                key=lambda p: (
                    p["text"].endswith(":"),
                    len(p["text"]) > 480,
                    len(p["text"]) < 45,
                )
            )
            options[stage] = points[:3]
        selected = select(brief["title"], options)
        points = [values[selected.get(stage, 0)] for stage, values in options.items()]
        data = {
            "officialId": brief["officialId"],
            "sourceSha256": brief["sourceSha256"],
            "stages": points,
        }
        temp = output.with_suffix(".tmp")
        temp.write_text(json.dumps(data, ensure_ascii=False))
        temp.replace(output)
    print("Completed", len(list(SELECTION.glob("*.json"))))


if __name__ == "__main__":
    main()
