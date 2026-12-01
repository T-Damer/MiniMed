#!/usr/bin/env python3
"""Local unlimited VLM OCR repair & validation pipeline using GLM-OCR GGUF via llama-server.

Runs under a strict <4 GiB RAM budget alongside Inkling 2 Mini on Apple Silicon Metal:
  - Model: ggml-org/GLM-OCR-GGUF (GLM-OCR-Q8_0.gguf + mmproj-GLM-OCR-Q8_0.gguf, ~1.37 GiB)
  - Server: /opt/homebrew/bin/llama-server on 127.0.0.1:18085 (-ngl 99 -c 8192 -np 1)
  - Input:  Flagged docs from data/build/drug-properties-inkling/flaws.jsonl (or --only DOC_ID)
  - Output:
      data/intermediate/grls-vlm-ocr/<doc_id>.md     (repaired Markdown with preserved provenance)
      data/build/grls-vlm-ocr/results.jsonl          (per-doc validation metrics & prunable verdict)
      data/build/grls-vlm-ocr/progress.json          (live stats)

Usage:
  uv run --project tools/ingest python scripts/vlm-ocr-repair.py --only drug.rf.b5dbf48a0868c67ff2be.instruction
  uv run --project tools/ingest python scripts/vlm-ocr-repair.py --from-flaws --limit 50
  uv run --project tools/ingest python scripts/vlm-ocr-repair.py --from-flaws --watch
"""

from __future__ import annotations

import argparse
import base64
import concurrent.futures
import json
import os
import re
import signal
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

import pymupdf

REPO = Path(__file__).resolve().parent.parent
GLOBAL_MODELS_DIR = Path(os.environ.get("GLOBAL_MODELS_DIR") or (Path.home() / "Models"))
DEFAULT_MODEL = GLOBAL_MODELS_DIR / "Qwen/Qwen3-VL-4B-Instruct-GGUF/Qwen3VL-4B-Instruct-Q4_K_M.gguf"
DEFAULT_MMPROJ = (
    GLOBAL_MODELS_DIR / "Qwen/Qwen3-VL-4B-Instruct-GGUF/mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf"
)
DEFAULT_FLAWS = REPO / "data/build/drug-properties-inkling/flaws.jsonl"
DEFAULT_LEXICON = REPO / "data/build/grls-ocr-lexicon.json"
DEFAULT_OUT_MD = REPO / "data/intermediate/grls-vlm-ocr"
DEFAULT_OUT_BUILD = REPO / "data/build/grls-vlm-ocr"
DEFAULT_LLAMA_SERVER = Path("/opt/homebrew/bin/llama-server")
DEFAULT_VISION_SWIFT = REPO / "scripts/apple_vision_ocr.swift"
DEFAULT_VISION_BIN = DEFAULT_OUT_BUILD / "apple-vision-ocr"
DEFAULT_OCR_PROMPT = (
    "Транскрибируй ВСЮ страницу официальной медицинской инструкции в чистый Markdown дословно, "
    "без сокращений, без комментариев и без пересказа. "
    "Сохраняй все заголовки (##), списки, числа, единицы измерения (мг, мкг, мл, МЕ, %, ч, сут), "
    "коды АТХ (латиница+цифры, например B01AD01) и регистрационные номера точно как в документе. "
    "Все таблицы оформляй как Markdown-таблицы (| col1 | col2 |). "
    "Не смешивай латиницу и кириллицу внутри одного слова. "
    "Выводи ТОЛЬКО текст страницы."
)

WORD_RE = re.compile(r"[A-Za-zА-Яа-яЁё]{3,}")
CYR_RE = re.compile(r"[А-Яа-яЁё]")
LAT_RE = re.compile(r"[A-Za-z]")
MIXED_SCRIPT_RE = re.compile(
    r"\b(?:[А-Яа-яЁё]+[A-Za-z]|[A-Za-z]+[А-Яа-яЁё])[A-Za-zА-Яа-яЁё0-9]*\b"
)
WEIRD_CASE_RE = re.compile(r"\b[а-яё]{2,}[А-ЯЁ][а-яё]+\b")
# Confusable ATC/unit OCR artifacts like BO1ADO1, B01A001, мли МЕ, JICP
GARBLED_UNIT_RE = re.compile(
    r"\b(?:мли|мип|мкr|мr|мn|МЕД|JICP|JCP|BO\d|CO\d|NO\d|JO\d|LO\d)\b"
)
LAT_TO_CYR = str.maketrans(
    {
        "a": "а",
        "b": "б",
        "c": "с",
        "d": "д",
        "e": "е",
        "f": "ф",
        "g": "г",
        "h": "х",
        "i": "и",
        "k": "к",
        "l": "л",
        "m": "м",
        "n": "н",
        "o": "о",
        "p": "р",
        "r": "р",
        "s": "с",
        "t": "т",
        "u": "у",
        "v": "в",
        "x": "х",
        "y": "у",
        "z": "з",
        "A": "А",
        "B": "Б",
        "C": "С",
        "D": "Д",
        "E": "Е",
        "F": "Ф",
        "G": "Г",
        "H": "Х",
        "I": "И",
        "K": "К",
        "L": "Л",
        "M": "М",
        "N": "Н",
        "O": "О",
        "P": "Р",
        "R": "Р",
        "S": "С",
        "T": "Т",
        "U": "У",
        "V": "В",
        "X": "Х",
        "Y": "У",
        "Z": "З",
    }
)
DOSING_NUM_RE = re.compile(
    r"\b\d+(?:[.,]\d+)?\s*(?:мг|г|мкг|мл|л|МЕ|ЕД|%|ч|час|мин|сут|дн|нед|мес|лет|кг|м²|м2|таб|капс|амп|фл)\b",
    re.IGNORECASE,
)
HYPHEN_BREAK_RE = re.compile(r"[А-Яа-яЁёA-Za-z]{2,}-\n[а-яёa-z]{2,}")


def parse_frontmatter(md_text: str) -> tuple[str, dict[str, Any], str]:
    """Split YAML frontmatter raw block, lightweight key extraction, and body."""
    if not md_text.startswith("---\n"):
        return "", {}, md_text
    end = md_text.find("\n---\n", 4)
    if end == -1:
        return "", {}, md_text
    raw_fm = md_text[4:end]
    body = md_text[end + 5 :]
    meta: dict[str, Any] = {}
    for key in (
        "id",
        "title",
        "short_title",
        "source_file",
        "source_checksum",
        "source_type",
    ):
        m = re.search(rf"^{key}:\s*(.+)$", raw_fm, re.MULTILINE)
        if m:
            meta[key] = m.group(1).strip().strip("'\"")
    for key in (
        "officialSourceUrl",
        "pdfSha256",
        "sourcePath",
        "sourceClass",
        "registrationNumber",
        "tradeName",
        "inn",
        "textExtractionMode",
    ):
        m = re.search(rf"^\s+{key}:\s*(.+)$", raw_fm, re.MULTILINE)
        if m:
            meta[key] = m.group(1).strip().strip("'\"")
    return raw_fm, meta, body


def resolve_raw_pdf(source_path: Path, meta: dict[str, Any]) -> Path | None:
    """Resolve the raw PDF file corresponding to a prepared Markdown document."""
    sf = meta.get("source_file") or meta.get("sourcePath") or ""
    if not sf or not sf.lower().endswith(".pdf"):
        return None
    candidates: list[Path] = []
    sp_str = str(source_path)
    if (
        "eaeu-sister-instructions" in sp_str
        or meta.get("sourceClass") == "eaeu-sister-register"
    ):
        candidates.append(REPO / "data/raw/eaeu-sister-registers" / sf)
    if "manufacturer-instructions" in sp_str:
        candidates.append(REPO / "data/raw/manufacturer-instructions" / sf)
    if "vaccine-instructions" in sp_str:
        candidates.append(REPO / "data/raw/vaccine-instructions-2026" / sf)
    candidates.extend(
        [
            REPO / "data/raw/grls-instructions-active" / sf,
            REPO / "data/raw/eaeu-sister-registers" / sf,
            REPO / "data/raw/manufacturer-instructions" / sf,
            REPO / "data/raw/vaccine-instructions-2026" / sf,
        ]
    )
    for cand in candidates:
        if cand.is_file():
            return cand
    return None


def get_rss_mib(pid: int) -> float:
    try:
        out = subprocess.check_output(
            ["ps", "-o", "rss=", "-p", str(pid)], text=True
        ).strip()
        return int(out) / 1024.0 if out else 0.0
    except (subprocess.SubprocessError, ValueError, OSError):
        return 0.0


class GlmOcrServer:
    def __init__(
        self,
        binary: Path,
        model: Path,
        mmproj: Path,
        port: int,
        ctx_size: int = 6144,
        max_rss_mib: int = 3950,
    ) -> None:
        self.binary = binary
        self.model = model
        self.mmproj = mmproj
        self.port = port
        self.ctx_size = ctx_size
        self.max_rss_mib = max_rss_mib
        self.proc: subprocess.Popen[bytes] | None = None
        self.base_url = f"http://127.0.0.1:{port}"

    def start(self) -> None:
        if not self.binary.is_file():
            raise FileNotFoundError(f"llama-server not found at {self.binary}")
        if not self.model.is_file() or not self.mmproj.is_file():
            raise FileNotFoundError(
                f"VLM OCR model or mmproj missing: {self.model}, {self.mmproj}"
            )
        log_path = DEFAULT_OUT_BUILD / "llama-ocr-server.log"
        log_path.parent.mkdir(parents=True, exist_ok=True)
        cmd = [
            str(self.binary),
            "-m",
            str(self.model),
            "--mmproj",
            str(self.mmproj),
            "-c",
            str(self.ctx_size),
            "-ngl",
            "99",
            "-np",
            "1",
            "-fa",
            "on",
            "-ctk",
            "q4_0",
            "-ctv",
            "q4_0",
            "--cache-ram",
            "0",
            "--temp",
            "0",
            "--host",
            "127.0.0.1",
            "--port",
            str(self.port),
            "-t",
            "4",
        ]
        with log_path.open("ab") as log_fh:
            self.proc = subprocess.Popen(cmd, stdout=log_fh, stderr=log_fh)
        deadline = time.monotonic() + 90.0
        while time.monotonic() < deadline:
            if self.proc.poll() is not None:
                raise RuntimeError(
                    f"llama-server exited early with code {self.proc.returncode}; see {log_path}"
                )
            try:
                with urllib.request.urlopen(f"{self.base_url}/health", timeout=2) as r:
                    if r.status == 200:
                        rss = get_rss_mib(self.proc.pid)
                        print(
                            f"[glm-ocr] server ready on :{self.port} (pid={self.proc.pid}, rss={rss:.0f} MiB)",
                            flush=True,
                        )
                        return
            except (urllib.error.URLError, TimeoutError, OSError):
                time.sleep(0.5)
        raise TimeoutError(
            f"llama-server did not become healthy within 90s; see {log_path}"
        )

    def check_rss(self) -> float:
        if not self.proc or self.proc.poll() is not None:
            return 0.0
        rss = get_rss_mib(self.proc.pid)
        if rss > self.max_rss_mib:
            print(
                f"[glm-ocr] RSS {rss:.0f} MiB > limit {self.max_rss_mib} MiB -> restarting server",
                flush=True,
            )
            self.stop()
            self.start()
            return get_rss_mib(self.proc.pid) if self.proc else 0.0
        return rss

    def stop(self) -> None:
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        self.proc = None

    def ocr_image_png(
        self,
        png_bytes: bytes,
        prompt: str = DEFAULT_OCR_PROMPT,
        max_tokens: int = 3200,
        timeout_s: float = 240.0,
    ) -> tuple[str, str, int, int]:
        b64 = base64.b64encode(png_bytes).decode("ascii")
        payload = {
            "model": "qwen3-vl-4b",
            "temperature": 0.0,
            "top_p": 1.0,
            "repeat_penalty": 1.03,
            "max_tokens": max_tokens,
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "image_url",
                            "image_url": {"url": f"data:image/png;base64,{b64}"},
                        },
                        {"type": "text", "text": prompt},
                    ],
                }
            ],
        }
        req = urllib.request.Request(
            f"{self.base_url}/v1/chat/completions",
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=timeout_s) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        choice = data["choices"][0]
        content = str(choice["message"].get("content") or "").strip()
        # Strip outer ```markdown ... ``` fences if the VLM wrapped the page
        if content.startswith("```"):
            content = re.sub(r"^```(?:markdown|md)?\s*\n?", "", content)
            content = re.sub(r"\n?```\s*$", "", content)
        finish_reason = str(choice.get("finish_reason") or "")
        tokens = int(data.get("usage", {}).get("completion_tokens") or 0)
        return content.strip(), finish_reason, tokens, 0


def ensure_apple_vision_binary(
    swift_src: Path = DEFAULT_VISION_SWIFT, binary: Path = DEFAULT_VISION_BIN
) -> Path:
    binary.parent.mkdir(parents=True, exist_ok=True)
    if (
        not binary.is_file()
        or (swift_src.is_file() and swift_src.stat().st_mtime > binary.stat().st_mtime)
    ):
        subprocess.run(
            [
                "swiftc",
                "-O",
                str(swift_src),
                "-o",
                str(binary),
                "-framework",
                "Vision",
                "-framework",
                "ImageIO",
                "-framework",
                "CoreGraphics",
            ],
            check=True,
        )
    return binary


class AppleVisionWorker:
    """Persistent macOS Vision (VNRecognizeTextRequest) OCR worker running on ANE."""

    def __init__(self, binary: Path) -> None:
        self.binary = binary
        self.proc: subprocess.Popen[str] | None = None

    def start(self) -> None:
        if self.proc and self.proc.poll() is None:
            return
        self.proc = subprocess.Popen(
            [str(self.binary)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
            bufsize=1,
        )

    def check_rss(self) -> float:
        if not self.proc or self.proc.poll() is not None:
            return 0.0
        return get_rss_mib(self.proc.pid)

    def stop(self) -> None:
        if self.proc and self.proc.poll() is None:
            if self.proc.stdin:
                try:
                    self.proc.stdin.close()
                except OSError:
                    pass
            self.proc.terminate()
            try:
                self.proc.wait(timeout=3)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        self.proc = None

    def ocr_image_png(
        self,
        png_bytes: bytes,
        prompt: str = DEFAULT_OCR_PROMPT,
        max_tokens: int = 3200,
        timeout_s: float = 60.0,
    ) -> tuple[str, str, int, int]:
        del prompt, max_tokens, timeout_s
        if not self.proc or self.proc.poll() is not None:
            self.start()
        assert self.proc is not None and self.proc.stdin and self.proc.stdout
        payload = json.dumps({"png_b64": base64.b64encode(png_bytes).decode("ascii")})
        self.proc.stdin.write(payload + "\n")
        self.proc.stdin.flush()
        raw = self.proc.stdout.readline()
        if not raw:
            self.stop()
            raise RuntimeError("apple-vision-ocr worker exited unexpectedly")
        res = json.loads(raw)
        if res.get("error"):
            raise RuntimeError(str(res["error"]))
        text = str(res.get("text") or "").strip()
        # Normalize common macOS Vision Russian stamp glyphs before lexicon healing
        text = text.replace("Nº", "№").replace("(PГ-RU)", "(РГ-RU)").replace("(PГ-", "(РГ-")
        table_rows = int(res.get("table_rows") or 0)
        return text, "stop", 0, table_rows


class OpenRouterOcrWorker:
    """OpenRouter Vision OCR worker (e.g. mistralai/mistral-small-3.2-24b-instruct at ~$0.30/1k pages)."""

    def __init__(self, api_key: str, model: str) -> None:
        self.api_key = api_key
        self.model = model
        self.total_cost_usd = 0.0
        self._lock = threading.Lock()

    def start(self) -> None:
        pass

    def check_rss(self) -> float:
        return get_rss_mib(os.getpid())

    def stop(self) -> None:
        pass

    def ocr_image_png(
        self,
        png_bytes: bytes,
        prompt: str = DEFAULT_OCR_PROMPT,
        max_tokens: int = 3200,
        timeout_s: float = 90.0,
    ) -> tuple[str, str, int, int]:
        b64 = base64.b64encode(png_bytes).decode("ascii")
        payload = {
            "model": self.model,
            "temperature": 0.0,
            "max_tokens": max_tokens,
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        {
                            "type": "image_url",
                            "image_url": {"url": f"data:image/png;base64,{b64}"},
                        },
                    ],
                }
            ],
        }
        last_err: Exception | None = None
        for attempt in range(3):
            try:
                req = urllib.request.Request(
                    "https://openrouter.ai/api/v1/chat/completions",
                    data=json.dumps(payload).encode("utf-8"),
                    headers={
                        "Authorization": f"Bearer {self.api_key}",
                        "Content-Type": "application/json",
                    },
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=timeout_s) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                choice = data["choices"][0]
                content = str(choice["message"].get("content") or "").strip()
                if content.startswith("```"):
                    content = re.sub(r"^```(?:markdown|md)?\s*\n?", "", content)
                    content = re.sub(r"\n?```\s*$", "", content)
                finish_reason = str(choice.get("finish_reason") or "")
                usage = data.get("usage") or {}
                tokens = int(usage.get("completion_tokens") or 0)
                cost = float(usage.get("cost") or 0.0)
                if cost > 0:
                    with self._lock:
                        self.total_cost_usd += cost
                return content.strip(), finish_reason, tokens, 0
            except (urllib.error.URLError, TimeoutError, OSError, KeyError, json.JSONDecodeError) as exc:
                last_err = exc
                time.sleep(2.0 * (attempt + 1))
        raise RuntimeError(f"OpenRouter OCR failed after 3 attempts: {last_err}")


def render_pdf_page_png(
    page: pymupdf.Page, dpi: int = 180, max_edge: int = 1800
) -> bytes:
    scale = dpi / 72.0
    rect = page.rect
    longest = max(rect.width, rect.height) * scale
    if longest > max_edge:
        scale = max_edge / max(rect.width, rect.height)
    pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
    return pix.tobytes("png")


def detect_repetition_loop(text: str) -> bool:
    """Detect degenerate VLM repetition loops on a page."""
    lines = [ln.strip() for ln in text.splitlines() if len(ln.strip()) >= 12]
    if len(lines) < 8:
        return False
    counts: dict[str, int] = {}
    for ln in lines:
        counts[ln] = counts.get(ln, 0) + 1
        if counts[ln] >= 6:
            return True
    # Also check repeated tail n-grams
    tail = text[-400:]
    return bool(len(tail) == 400 and tail[:40] and tail.count(tail[:40]) >= 5)


def load_lexicon(path: Path) -> tuple[set[str], set[str]]:
    if not path.is_file():
        return set(), set()
    raw = json.loads(path.read_text(encoding="utf-8"))
    cyr = set(raw.get("cyrillic") or [])
    lat = set(raw.get("latin") or [])
    return cyr, lat


def score_text_quality(
    text: str, cyr_lex: set[str], lat_lex: set[str]
) -> dict[str, Any]:
    clean = re.sub(r"<!--.*?-->", " ", text, flags=re.DOTALL)
    clean = re.sub(r"```.*?```", " ", clean, flags=re.DOTALL)
    words = WORD_RE.findall(clean)
    unknown = 0
    checked = 0
    for w in words:
        wl = w.lower()
        if CYR_RE.search(w) and not LAT_RE.search(w) and cyr_lex:
            checked += 1
            if wl not in cyr_lex and wl.replace("ё", "е") not in cyr_lex:
                unknown += 1
        elif LAT_RE.search(w) and not CYR_RE.search(w) and lat_lex:
            checked += 1
            if wl not in lat_lex:
                unknown += 1
    mixed = MIXED_SCRIPT_RE.findall(clean)
    weird_case = WEIRD_CASE_RE.findall(clean)
    garbled_units = GARBLED_UNIT_RE.findall(clean)
    dosing_nums = DOSING_NUM_RE.findall(clean)
    hyphen_breaks = HYPHEN_BREAK_RE.findall(clean)
    return {
        "words": len(words),
        "unknown_ratio": round(unknown / checked, 4) if checked else 0.0,
        "mixed_script_count": len(mixed),
        "mixed_script_sample": mixed[:8],
        "weird_case_count": len(weird_case),
        "weird_case_sample": weird_case[:8],
        "garbled_unit_count": len(garbled_units),
        "garbled_unit_sample": garbled_units[:8],
        "hyphen_break_count": len(hyphen_breaks),
        "hyphen_break_sample": [h.replace("\n", "\\n") for h in hyphen_breaks[:8]],
        "dosing_token_count": len(dosing_nums),
        "has_html_or_md_table": ("<table" in text.lower()) or ("\n| " in text),
    }


def heal_mixed_script_tokens(
    text: str, cyr_lex: set[str], old_text: str
) -> tuple[str, list[dict[str, str]]]:
    """Deterministically heal Qwen BPE Latin-in-Cyrillic subwords when verified by lexicon or baseline."""
    baseline_cyr = {
        w.lower()
        for w in WORD_RE.findall(old_text)
        if CYR_RE.search(w) and not LAT_RE.search(w)
    }
    healed: list[dict[str, str]] = []

    def _replace(match: re.Match[str]) -> str:
        tok = match.group(0)
        # Only attempt healing tokens that are predominantly Cyrillic (at least 2 Cyrillic chars)
        if len(CYR_RE.findall(tok)) < 2:
            return tok
        cand = tok.translate(LAT_TO_CYR)
        cand_l = cand.lower()
        if (
            cand_l in cyr_lex
            or cand_l.replace("ё", "е") in cyr_lex
            or cand_l in baseline_cyr
        ):
            healed.append({"from": tok, "to": cand})
            return cand
        return tok

    return MIXED_SCRIPT_RE.sub(_replace, text), healed


def validate_ocr_result(
    pages_out: list[dict[str, Any]],
    new_text: str,
    old_text: str,
    cyr_lex: set[str],
    lat_lex: set[str],
    healed_tokens: list[dict[str, str]],
) -> dict[str, Any]:
    """5-gate deterministic validator deciding repair acceptance & PDF-prunable eligibility."""
    new_q = score_text_quality(new_text, cyr_lex, lat_lex)
    old_q = score_text_quality(old_text, cyr_lex, lat_lex)

    empty_pages = [p["page"] for p in pages_out if len(p["text"].strip()) < 25]
    truncated_pages = [p["page"] for p in pages_out if p["finish_reason"] == "length"]
    loop_pages = [p["page"] for p in pages_out if p["repetition_loop"]]

    word_ratio = (
        round(new_q["words"] / max(1, old_q["words"]), 3) if old_q["words"] > 0 else 1.0
    )

    # Gate checks
    g1_complete = (
        len(empty_pages) == 0 and len(truncated_pages) == 0 and len(loop_pages) == 0
    )
    short_clean_table = (
        new_q["words"] < 150
        and new_q["has_html_or_md_table"]
        and new_q["unknown_ratio"] <= 0.12
        and new_q["mixed_script_count"] == 0
        and new_q["weird_case_count"] == 0
        and new_q["garbled_unit_count"] == 0
    )
    g2_hygiene = short_clean_table or (
        new_q["unknown_ratio"] <= 0.065
        and new_q["mixed_script_count"] <= 2
        and new_q["weird_case_count"] <= 2
        and new_q["garbled_unit_count"] == 0
    )
    g3_parity = (
        0.72 <= word_ratio <= 1.50 if old_q["words"] >= 100 else new_q["words"] >= 50
    )
    g4_improved = (
        new_q["unknown_ratio"] <= old_q["unknown_ratio"] + 0.005
        and new_q["mixed_script_count"] <= old_q["mixed_script_count"]
        and new_q["weird_case_count"] <= old_q["weird_case_count"]
        and new_q["garbled_unit_count"] <= old_q["garbled_unit_count"]
    )
    # Stricter bar before marking a raw PDF eligible for pruning (still needs Inkling v3 0-flaw confirmation)
    pdf_prunable_candidate = (
        g1_complete
        and g3_parity
        and (
            new_q["unknown_ratio"] <= 0.055
            or new_q["unknown_ratio"] < old_q["unknown_ratio"]
        )
        and new_q["mixed_script_count"] == 0
        and new_q["weird_case_count"] == 0
        and new_q["garbled_unit_count"] == 0
        and new_q["dosing_token_count"]
        >= max(0, int(old_q["dosing_token_count"] * 0.85))
    )

    reasons: list[str] = []
    if empty_pages:
        reasons.append(f"empty_pages:{empty_pages}")
    if truncated_pages:
        reasons.append(f"truncated_pages:{truncated_pages}")
    if loop_pages:
        reasons.append(f"loop_pages:{loop_pages}")
    if not g2_hygiene:
        reasons.append(
            f"hygiene(unk={new_q['unknown_ratio']},mix={new_q['mixed_script_count']},case={new_q['weird_case_count']},unit={new_q['garbled_unit_count']})"
        )
    if not g3_parity:
        reasons.append(f"word_ratio:{word_ratio}")
    if not g4_improved:
        reasons.append("not_better_than_baseline")

    accepted = g1_complete and g3_parity and (g2_hygiene or g4_improved)
    return {
        "accepted": accepted,
        "pdf_prunable_candidate": pdf_prunable_candidate,
        "healed_mixed_tokens": healed_tokens[:20],
        "healed_mixed_count": len(healed_tokens),
        "gates": {
            "complete": g1_complete,
            "hygiene": g2_hygiene,
            "parity": g3_parity,
            "improved": g4_improved,
        },
        "reasons": reasons,
        "word_ratio": word_ratio,
        "new": new_q,
        "old": old_q,
        "empty_pages": empty_pages,
        "truncated_pages": truncated_pages,
        "loop_pages": loop_pages,
    }


def is_scanned_source(src_path: Path) -> bool:
    """Return True if the prepared Markdown came from a scanned PDF (not digital text or HTML)."""
    try:
        head = src_path.read_text(encoding="utf-8")[:3200]
    except OSError:
        return False
    if ".pdf" not in head.lower():
        return False
    m = re.search(r"^\s+textExtractionMode:\s*(\S+)", head, re.MULTILINE)
    if m:
        return m.group(1).strip().strip("'\"") != "pdf_text_layer"
    return True


def collect_targets(
    flaws_path: Path,
    only_ids: set[str],
    done_ids: set[str],
    include_digital: bool = False,
) -> list[dict[str, Any]]:
    seen: set[str] = set()
    targets: list[dict[str, Any]] = []
    if flaws_path.is_file():
        with flaws_path.open(encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                rec = json.loads(line)
                doc_id = str(rec.get("doc_id") or "")
                if not doc_id or doc_id in seen or doc_id in done_ids:
                    continue
                if only_ids and doc_id not in only_ids:
                    continue
                flaws = rec.get("flaws") or []
                kinds = {f.get("kind") for f in flaws if isinstance(f, dict)}
                # Prioritize OCR-garbled or broken-table documents unless explicitly requested via --only
                if not only_ids and not (
                    kinds & {"ocr_garbled", "broken_table", "missing_dosing"}
                ):
                    continue
                src_rel = str(rec.get("source_path") or "")
                src_path = (
                    (REPO / src_rel) if not os.path.isabs(src_rel) else Path(src_rel)
                )
                if (
                    not only_ids
                    and not include_digital
                    and src_path.is_file()
                    and not is_scanned_source(src_path)
                ):
                    continue
                seen.add(doc_id)
                targets.append(rec)
    # If --only requested an id not in flaws.jsonl, search intermediate dirs
    for missing in sorted(only_ids - seen - done_ids):
        for folder in (
            REPO / "data/intermediate/grls-render-repair",
            REPO / "data/intermediate/grls-ocr-cleaned",
            REPO / "data/intermediate/grls-full-final",
            REPO / "data/intermediate/eaeu-sister-instructions/prepared-pdf",
        ):
            cand = folder / f"{missing}.md"
            if cand.is_file():
                targets.append(
                    {
                        "doc_id": missing,
                        "source_path": str(cand.relative_to(REPO)),
                        "flaws": [],
                    }
                )
                break
    # Sort targets: Tier 1 ocr_garbled first, then Tier 1 broken_table, then Tier 2/3
    def _priority(rec: dict[str, Any]) -> tuple[int, int]:
        tier = int(rec.get("tier") or 9)
        kinds = {
            f.get("kind") for f in (rec.get("flaws") or []) if isinstance(f, dict)
        }
        kind_rank = 0 if "ocr_garbled" in kinds else (1 if "broken_table" in kinds else 2)
        return (tier, kind_rank)

    targets.sort(key=_priority)
    return targets


def process_document(
    server: GlmOcrServer | AppleVisionWorker | OpenRouterOcrWorker,
    rec: dict[str, Any],
    cyr_lex: set[str],
    lat_lex: set[str],
    out_md_dir: Path,
    dpi: int,
    backend: str = "apple-vision",
    model_name: str = "",
) -> dict[str, Any]:
    doc_id = str(rec["doc_id"])
    src_rel = str(rec["source_path"])
    src_path = (REPO / src_rel) if not os.path.isabs(src_rel) else Path(src_rel)
    if not src_path.is_file():
        return {"doc_id": doc_id, "status": "missing_md", "source_path": src_rel}

    old_md = src_path.read_text(encoding="utf-8")
    raw_fm, meta, old_body = parse_frontmatter(old_md)
    pdf_path = resolve_raw_pdf(src_path, meta)
    if not pdf_path:
        return {"doc_id": doc_id, "status": "missing_pdf", "source_path": src_rel}

    doc = pymupdf.open(pdf_path)
    page_count = len(doc)
    pages_out: list[dict[str, Any]] = []
    table_pages: list[dict[str, Any]] = []
    t0 = time.monotonic()
    for idx in range(page_count):
        page = doc[idx]
        png = render_pdf_page_png(
            page,
            dpi=dpi,
            max_edge=2400 if backend == "apple-vision" else 1800,
        )
        tp = time.monotonic()
        text, finish_reason, tokens, table_rows = server.ocr_image_png(png)
        loop = detect_repetition_loop(text)
        # Retry once at slightly lower DPI if loop or truncated (llama backend)
        if loop or finish_reason == "length":
            png_retry = render_pdf_page_png(page, dpi=max(130, dpi - 35), max_edge=1400)
            text2, finish_reason2, tokens2, table_rows2 = server.ocr_image_png(png_retry)
            if not detect_repetition_loop(text2) and len(text2) > 40:
                text, finish_reason, tokens, table_rows, loop = (
                    text2,
                    finish_reason2,
                    tokens2,
                    table_rows2,
                    False,
                )
        if table_rows >= 4:
            table_pages.append({"page": idx + 1, "table_rows": table_rows})
        pages_out.append(
            {
                "page": idx + 1,
                "chars": len(text),
                "tokens": tokens,
                "table_rows": table_rows,
                "finish_reason": finish_reason,
                "repetition_loop": loop,
                "sec": round(time.monotonic() - tp, 2),
                "text": text,
            }
        )
    doc.close()
    wall_s = round(time.monotonic() - t0, 2)
    rss_mib = round(server.check_rss(), 1)

    raw_combined = "\n\n".join(
        f"<!-- page {p['page']} -->\n{p['text']}" for p in pages_out
    )
    combined_body, healed_tokens = heal_mixed_script_tokens(
        raw_combined, cyr_lex, old_body
    )
    validation = validate_ocr_result(
        pages_out, combined_body, old_body, cyr_lex, lat_lex, healed_tokens
    )

    out_md_path = out_md_dir / f"{doc_id}.md"
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    ocr_tag = (
        f"ocr_repair_status: unverified\n"
        f"ocr_repair_backend: {backend}\n"
        f"ocr_repair_model: {model_name or backend}\n"
        f"ocr_repair_generated_at: {now_iso}\n"
        f"ocr_repair_needs_review: true\n"
        f"ocr_repair_hyphen_breaks: {validation['new']['hyphen_break_count']}"
    )
    if raw_fm:
        cleaned_fm = re.sub(r"^ocr_repair_[a-z_]+:.*\n?", "", raw_fm, flags=re.MULTILINE).rstrip()
        header = f"---\n{cleaned_fm}\n{ocr_tag}\n---\n\n"
    else:
        header = f"---\n{ocr_tag}\n---\n\n"
    if validation["accepted"]:
        out_md_dir.mkdir(parents=True, exist_ok=True)
        out_md_path.write_text(f"{header}{combined_body}\n", encoding="utf-8")
    else:
        rej_dir = DEFAULT_OUT_BUILD / "rejected"
        rej_dir.mkdir(parents=True, exist_ok=True)
        (rej_dir / f"{doc_id}.md").write_text(
            f"{header}{combined_body}\n", encoding="utf-8"
        )

    return {
        "doc_id": doc_id,
        "backend": backend,
        "model": model_name or backend,
        "review_status": "unverified",
        "needs_review": True,
        "tier": rec.get("tier"),
        "trade_name": meta.get("tradeName") or rec.get("trade_name") or "",
        "inn": meta.get("inn") or rec.get("inn") or "",
        "source_path": src_rel,
        "pdf_path": str(pdf_path.relative_to(REPO)),
        "pdf_bytes": pdf_path.stat().st_size,
        "pdf_sha256": meta.get("pdfSha256") or meta.get("source_checksum") or "",
        "official_source_url": meta.get("officialSourceUrl") or "",
        "status": "repaired" if validation["accepted"] else "rejected",
        "pages": page_count,
        "table_pages": table_pages,
        "wall_s": wall_s,
        "sec_per_page": round(wall_s / max(1, page_count), 2),
        "rss_mib": rss_mib,
        "out_md": str(out_md_path.relative_to(REPO))
        if validation["accepted"]
        else None,
        "validation": validation,
        "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--backend",
        choices=("apple-vision", "llama", "openrouter"),
        default="openrouter",
    )
    parser.add_argument(
        "--openrouter-model",
        default="mistralai/mistral-small-3.2-24b-instruct",
    )
    parser.add_argument("--openrouter-key-file", type=Path, default=None)
    parser.add_argument("--workers", type=int, default=0)
    parser.add_argument("--retry-rejected", action="store_true")
    parser.add_argument("--model", type=Path, default=DEFAULT_MODEL)
    parser.add_argument("--mmproj", type=Path, default=DEFAULT_MMPROJ)
    parser.add_argument("--server-bin", type=Path, default=DEFAULT_LLAMA_SERVER)
    parser.add_argument("--port", type=int, default=18085)
    parser.add_argument("--max-rss-mib", type=int, default=3800)
    parser.add_argument("--dpi", type=int, default=200)
    parser.add_argument("--flaws", type=Path, default=DEFAULT_FLAWS)
    parser.add_argument("--lexicon", type=Path, default=DEFAULT_LEXICON)
    parser.add_argument("--out-md", type=Path, default=DEFAULT_OUT_MD)
    parser.add_argument("--out-build", type=Path, default=DEFAULT_OUT_BUILD)
    parser.add_argument("--only", nargs="*", default=[])
    parser.add_argument("--from-flaws", action="store_true")
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument(
        "--watch",
        action="store_true",
        help="Keep polling flaws.jsonl as Inkling flags new docs",
    )
    parser.add_argument(
        "--include-digital",
        action="store_true",
        help="Also OCR digital pdf_text_layer PDFs (default: scanned ocr PDFs only)",
    )
    args = parser.parse_args()

    workers = args.workers or (
        8 if args.backend == "openrouter" else (3 if args.backend == "apple-vision" else 1)
    )
    if args.backend == "llama":
        workers = 1

    args.out_build.mkdir(parents=True, exist_ok=True)
    results_path = args.out_build / "results.jsonl"
    table_pages_path = args.out_build / "table-pages.jsonl"
    progress_path = args.out_build / "progress.json"
    stop_file = args.out_build / "STOP"

    done_ids: set[str] = set()
    if results_path.is_file() and not args.only:
        latest_status: dict[str, str] = {}
        for line in results_path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                try:
                    row = json.loads(line)
                    latest_status[str(row["doc_id"])] = str(row.get("status") or "")
                except (json.JSONDecodeError, KeyError) as exc:
                    print(
                        f"[vlm-ocr] skipping malformed results line: {exc}",
                        file=sys.stderr,
                    )
        for doc_id, status in latest_status.items():
            if status == "repaired" or (not args.retry_rejected):
                done_ids.add(doc_id)

    cyr_lex, lat_lex = load_lexicon(args.lexicon)
    print(
        f"[vlm-ocr] backend={args.backend} workers={workers} dpi={args.dpi} "
        f"| lexicon: {len(cyr_lex)} cyr, {len(lat_lex)} lat | already_done={len(done_ids)} "
        f"| retry_rejected={args.retry_rejected} | scanned_only={not args.include_digital}",
        flush=True,
    )

    vision_bin = (
        ensure_apple_vision_binary() if args.backend == "apple-vision" else None
    )
    openrouter_worker: OpenRouterOcrWorker | None = None
    if args.backend == "openrouter":
        api_key = os.environ.get("OPENROUTER_API_KEY", "").strip()
        if not api_key and args.openrouter_key_file and args.openrouter_key_file.is_file():
            api_key = args.openrouter_key_file.read_text(encoding="utf-8").strip()
        if not api_key:
            raise RuntimeError(
                "OPENROUTER_API_KEY or --openrouter-key-file is required for --backend openrouter"
            )
        openrouter_worker = OpenRouterOcrWorker(api_key, args.openrouter_model)
    llama_server: GlmOcrServer | None = None
    vision_workers: list[AppleVisionWorker] = []
    worker_local = threading.local()
    worker_list_lock = threading.Lock()
    stop_event = threading.Event()

    def get_worker() -> GlmOcrServer | AppleVisionWorker | OpenRouterOcrWorker:
        if args.backend == "llama":
            assert llama_server is not None
            return llama_server
        if args.backend == "openrouter":
            assert openrouter_worker is not None
            return openrouter_worker
        w = getattr(worker_local, "vision_worker", None)
        if w is None:
            assert vision_bin is not None
            w = AppleVisionWorker(vision_bin)
            w.start()
            worker_local.vision_worker = w
            with worker_list_lock:
                vision_workers.append(w)
        return w

    def stop_all() -> None:
        stop_event.set()
        if llama_server is not None:
            llama_server.stop()
        with worker_list_lock:
            for w in vision_workers:
                w.stop()
            vision_workers.clear()

    def _handle_sig(_sig: int, _frame: Any) -> None:
        stop_all()
        sys.exit(0)

    signal.signal(signal.SIGINT, _handle_sig)
    signal.signal(signal.SIGTERM, _handle_sig)

    if args.backend == "llama":
        llama_server = GlmOcrServer(
            binary=args.server_bin,
            model=args.model,
            mmproj=args.mmproj,
            port=args.port,
            max_rss_mib=args.max_rss_mib,
        )
        llama_server.start()

    state_lock = threading.Lock()
    processed = repaired = rejected = prunable_bytes = table_page_count = 0

    def record_result(res: dict[str, Any]) -> None:
        nonlocal processed, repaired, rejected, prunable_bytes, table_page_count
        with state_lock:
            with results_path.open("a", encoding="utf-8") as out_fh:
                out_fh.write(json.dumps(res, ensure_ascii=False) + "\n")
            if res.get("table_pages"):
                with table_pages_path.open("a", encoding="utf-8") as tbl_fh:
                    for tp in res["table_pages"]:
                        tbl_fh.write(
                            json.dumps(
                                {
                                    "doc_id": res["doc_id"],
                                    "tier": res.get("tier"),
                                    "pdf_path": res.get("pdf_path"),
                                    "page": tp["page"],
                                    "table_rows": tp["table_rows"],
                                },
                                ensure_ascii=False,
                            )
                            + "\n"
                        )
                        table_page_count += 1
            done_ids.add(res["doc_id"])
            processed += 1
            if res.get("status") == "repaired":
                repaired += 1
                if res.get("validation", {}).get("pdf_prunable_candidate"):
                    prunable_bytes += int(res.get("pdf_bytes") or 0)
            elif res.get("status") == "rejected":
                rejected += 1
            v = res.get("validation", {})
            new_q = v.get("new", {})
            old_q = v.get("old", {})
            print(
                f"[{args.backend}] #{processed} T{res.get('tier', '?')} {res['doc_id']} "
                f"({res.get('trade_name', '')}) status={res['status']} pages={res.get('pages', 0)} "
                f"tbl_p={len(res.get('table_pages') or [])} {res.get('wall_s', 0)}s "
                f"({res.get('sec_per_page', 0)}s/p) rss={res.get('rss_mib', 0)}MiB "
                f"unk:{old_q.get('unknown_ratio')}->{new_q.get('unknown_ratio')} "
                f"mix:{old_q.get('mixed_script_count')}->{new_q.get('mixed_script_count')} "
                f"prunable={v.get('pdf_prunable_candidate')}",
                flush=True,
            )
            progress_path.write_text(
                json.dumps(
                    {
                        "backend": args.backend,
                        "model": args.openrouter_model if args.backend == "openrouter" else args.backend,
                        "workers": workers,
                        "processed": processed,
                        "repaired": repaired,
                        "rejected": rejected,
                        "total_done": len(done_ids),
                        "cost_usd": round(openrouter_worker.total_cost_usd, 4) if openrouter_worker else 0.0,
                        "table_pages_flagged": table_page_count,
                        "prunable_pdf_mib": round(prunable_bytes / 1024**2, 1),
                        "last_doc": res["doc_id"],
                        "rss_mib": res.get("rss_mib", 0),
                        "updated_at": time.strftime(
                            "%Y-%m-%dT%H:%M:%SZ", time.gmtime()
                        ),
                    },
                    indent=2,
                    ensure_ascii=False,
                )
                + "\n",
                encoding="utf-8",
            )

    try:
        while not stop_event.is_set():
            if stop_file.exists():
                print("[vlm-ocr] STOP file detected, exiting cleanly.", flush=True)
                break
            targets = collect_targets(
                args.flaws,
                set(args.only),
                done_ids,
                include_digital=args.include_digital,
            )
            if args.limit:
                remaining_budget = max(0, args.limit - processed)
                targets = targets[:remaining_budget]
            if not targets:
                if args.watch and not args.only:
                    time.sleep(30)
                    continue
                break

            model_name = (
                args.openrouter_model if args.backend == "openrouter" else args.backend
            )
            if workers == 1:
                for rec in targets:
                    if stop_file.exists() or stop_event.is_set():
                        break
                    res = process_document(
                        get_worker(),
                        rec,
                        cyr_lex,
                        lat_lex,
                        args.out_md,
                        dpi=args.dpi,
                        backend=args.backend,
                        model_name=model_name,
                    )
                    record_result(res)
            else:
                def _run_one(rec: dict[str, Any], _model: str = model_name) -> None:
                    if stop_file.exists() or stop_event.is_set():
                        return
                    res = process_document(
                        get_worker(),
                        rec,
                        cyr_lex,
                        lat_lex,
                        args.out_md,
                        dpi=args.dpi,
                        backend=args.backend,
                        model_name=_model,
                    )
                    record_result(res)

                with concurrent.futures.ThreadPoolExecutor(
                    max_workers=workers
                ) as pool:
                    futures: list[concurrent.futures.Future[None]] = []
                    for rec in targets:
                        if stop_file.exists() or stop_event.is_set():
                            break
                        futures.append(pool.submit(_run_one, rec))
                    for fut in concurrent.futures.as_completed(futures):
                        fut.result()

            if args.limit and processed >= args.limit:
                break
            if not args.watch or args.only:
                break
            time.sleep(30)
    finally:
        stop_all()


if __name__ == "__main__":
    main()
