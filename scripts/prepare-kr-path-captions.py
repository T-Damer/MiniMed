"""Select verbatim topic spans for clinical map labels. Optional offline authoring pass."""

import gzip
import hashlib
import json
import re
from pathlib import Path
from urllib.request import Request, urlopen

PACK = Path("apps/app/public/content/kr-briefings.json.gz")
OUTPUT = Path("scripts/kr-path-topic-spans.json")
GENERIC = {
    "Лечение",
    "Диагностика",
    "Профилактика",
    "Реабилитация",
    "Сроки контроля",
    "Классификационные признаки",
    "Классификация",
    "Прием",
    "Приём",
    "Консультации",
}
PROMPT = """Ты выбираешь название темы для указателя в медицинском документе. Для каждого фрагмента скопируй ДОСЛОВНО одну непрерывную короткую именную группу из него (1–6 слов). Выбери самый конкретный предмет: название исследования, вмешательства, вещества, осложнения или классификации. Сохрани написание и падеж. Не выноси дозы, числа, отрицания, рекомендации, инструкции или глаголы. Не выбирай только «пациенты», «метод», «лечение», «классификация» или название раздела. Если конкретного предмета нет, верни пустую строку. Ответ — JSON-массив строк в исходном порядке."""
UNSUITABLE = re.compile(
    r"биотеррор|биооруж|вирулентност|культивирован|посев|культур[аыуе] возбуд|штамм|инокуляц|генетическ.{0,8} модификац|питательн.{0,8} сред|выращиван|аэрозол|инфицирован.{0,12} животн",
    re.IGNORECASE,
)
INVALID = re.compile(
    r"\d|[<>#*.,;:!?…]|(?:^|\s)(?:пациент\w*|больн\w*|при|во?|на|до|по|без|не|нет|отсутств\w*|показан\w*|котор\w*|рекоменд\w*|проводить|применять|назначить|следует|нужно|необходимо|или)(?:$|\s)|(?:^|\s)\w+(?:ется|ются|алось|ался|лись|ирует|ировать|овать)(?:$|\s)|(?:\s|^)(?:и|с|из|к|для|от|как|после)$",
    re.IGNORECASE,
)
IGNORE = {
    "первой линии",
    "комментарии",
    "пациента",
    "указанных лиц",
    "следующие группы",
    "применение",
    "выбор метода",
    "терапия",
    "ремиссии",
    "заболевание",
    "взрослых",
    "показания",
    "лечение",
    "классификация",
    "диагностика",
    "группы",
    "мероприятия",
    "заболевания",
}


def key(quote):
    return hashlib.sha256(quote.encode()).hexdigest()[:24]


def candidates():
    briefings = json.loads(gzip.decompress(PACK.read_bytes()))["briefings"]
    result = {}
    for brief in briefings:
        for item in [
            p for s in brief["schemeSections"] for p in s.get("points", [])
        ] + brief["treatmentLines"]:
            quote = item.get("mapQuote") or item.get("quote", "")
            if item.get("mapCaption", "").removeprefix("Ограничения · ") not in GENERIC:
                continue
            if quote and not UNSUITABLE.search(quote):
                result[key(quote)] = quote
    return result


def suggest(quotes):
    # The model only nominates a subject. The compiler uses exact offsets into the complete quote.
    lines = "\n".join(f"{i + 1}. {q[:750]}" for i, q in enumerate(quotes))
    body = {
        "model": "capri-reflex",
        "temperature": 0,
        "max_tokens": 900,
        "messages": [
            {"role": "system", "content": PROMPT},
            {"role": "user", "content": lines},
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {
                "name": "subjects",
                "schema": {
                    "type": "array",
                    "minItems": len(quotes),
                    "maxItems": len(quotes),
                    "items": {"type": "string"},
                },
            },
        },
    }
    req = Request(
        "http://127.0.0.1:8655/v1/chat/completions",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json"},
    )
    with urlopen(req, timeout=120) as response:
        values = json.load(response)
    try:
        answers = json.loads(values["choices"][0]["message"]["content"])
        if len(answers) == len(quotes) and all(isinstance(a, str) for a in answers):
            return answers
    except json.JSONDecodeError:
        pass
    if len(quotes) == 1:
        raise ValueError("Local model returned an invalid topic list")
    pivot = len(quotes) // 2
    return suggest(quotes[:pivot]) + suggest(quotes[pivot:])


def locate(quote, suggestion):
    title = suggestion.strip().strip("«»")
    if (
        not 4 <= len(title) <= 74
        or len(title.split()) > 7
        or INVALID.search(title)
        or title.casefold() in IGNORE
    ):
        return None
    if (
        title.islower()
        and len(title.split()) == 1
        and re.search(
            r"(?:ическ\w*|ого|ему|ому|ую|ых|ими|ыми|ную|ные)$", title, re.IGNORECASE
        )
    ):
        return None
    match = re.search(r"(?<!\w)" + re.escape(title) + r"(?!\w)", quote, re.IGNORECASE)
    return [match.start(), match.end()] if match else None


def main():
    rows = candidates()
    spans = json.loads(OUTPUT.read_bytes()) if OUTPUT.exists() else {}
    progress = Path("data/intermediate/kr-path-captions/completed-spans.json")
    progress.parent.mkdir(parents=True, exist_ok=True)
    done = set(json.loads(progress.read_bytes())) if progress.exists() else set()
    remaining = [(k, v) for k, v in rows.items() if k not in done and k not in spans]
    print("Topics to select:", len(remaining), flush=True)
    while remaining:
        size = 1
        while (
            size < min(12, len(remaining))
            and sum(min(750, len(q)) for _, q in remaining[: size + 1]) <= 2500
        ):
            size += 1
        batch, remaining = remaining[:size], remaining[size:]
        answers = suggest([q for _, q in batch])
        for (k, q), answer in zip(batch, answers, strict=True):
            span = locate(q, answer)
            if span:
                spans[k] = span
            done.add(k)
        OUTPUT.with_suffix(".tmp").write_text(
            "{\n"
            + ",\n".join(f'  "{k}": {json.dumps(v)}' for k, v in sorted(spans.items()))
            + "\n}\n"
        )
        OUTPUT.with_suffix(".tmp").replace(OUTPUT)
        progress.write_text(json.dumps(sorted(done)))
        print(len(done), len(spans), len(remaining), flush=True)


if __name__ == "__main__":
    main()
