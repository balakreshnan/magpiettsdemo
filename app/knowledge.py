from __future__ import annotations

import io
import math
import re
import threading
import uuid
from dataclasses import dataclass
from pathlib import Path

from docx import Document
from pypdf import PdfReader


SUPPORTED_EXTENSIONS = {".txt", ".md", ".pdf", ".docx", ".csv", ".json"}


def extract_text(filename: str, data: bytes) -> str:
    suffix = Path(filename).suffix.lower()
    if suffix not in SUPPORTED_EXTENSIONS:
        raise ValueError("Use TXT, MD, PDF, DOCX, CSV, or JSON files.")

    if suffix == ".pdf":
        reader = PdfReader(io.BytesIO(data))
        return "\n".join(page.extract_text() or "" for page in reader.pages)
    if suffix == ".docx":
        document = Document(io.BytesIO(data))
        return "\n".join(paragraph.text for paragraph in document.paragraphs)

    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("latin-1")


def chunk_text(text: str, *, target_chars: int = 900, overlap_chars: int = 120) -> list[str]:
    normalized = re.sub(r"[ \t]+", " ", text)
    normalized = re.sub(r"\n{3,}", "\n\n", normalized).strip()
    if not normalized:
        return []

    paragraphs = [part.strip() for part in normalized.split("\n\n") if part.strip()]
    chunks: list[str] = []
    current = ""
    for paragraph in paragraphs:
        candidates = re.split(r"(?<=[.!?。！？])\s+", paragraph)
        for sentence in candidates:
            sentence = sentence.strip()
            if not sentence:
                continue
            if current and len(current) + len(sentence) + 1 > target_chars:
                chunks.append(current)
                tail = current[-overlap_chars:]
                current = f"{tail} {sentence}".strip()
            else:
                current = f"{current} {sentence}".strip()
    if current:
        chunks.append(current)
    return chunks


def _tokens(text: str) -> set[str]:
    lowered = text.casefold()
    words = set(re.findall(r"[\w'-]{2,}", lowered, flags=re.UNICODE))
    compact = re.sub(r"\s+", "", lowered)
    grams = {compact[index : index + 3] for index in range(max(0, len(compact) - 2))}
    return words | grams


@dataclass(frozen=True, slots=True)
class KnowledgeFile:
    id: str
    name: str
    chunks: tuple[str, ...]


class KnowledgeStore:
    def __init__(self) -> None:
        self._files: dict[str, KnowledgeFile] = {}
        self._lock = threading.RLock()

    def add(self, name: str, text: str) -> KnowledgeFile:
        chunks = tuple(chunk_text(text))
        if not chunks:
            raise ValueError("The file did not contain readable text.")
        item = KnowledgeFile(id=uuid.uuid4().hex, name=name, chunks=chunks)
        with self._lock:
            self._files[item.id] = item
        return item

    def remove(self, file_id: str) -> bool:
        with self._lock:
            return self._files.pop(file_id, None) is not None

    def retrieve(self, query: str, file_ids: list[str], *, limit: int = 5) -> list[tuple[str, str]]:
        query_tokens = _tokens(query)
        if not query_tokens:
            return []

        with self._lock:
            files = [self._files[file_id] for file_id in file_ids if file_id in self._files]

        scored: list[tuple[float, str, str]] = []
        for item in files:
            for chunk in item.chunks:
                chunk_tokens = _tokens(chunk)
                overlap = query_tokens & chunk_tokens
                if not overlap:
                    continue
                score = len(overlap) / math.sqrt(max(1, len(chunk_tokens)))
                scored.append((score, item.name, chunk))
        scored.sort(key=lambda row: row[0], reverse=True)
        return [(name, chunk) for _, name, chunk in scored[:limit]]

    def has_any(self, file_ids: list[str]) -> bool:
        with self._lock:
            return any(file_id in self._files for file_id in file_ids)


knowledge_store = KnowledgeStore()

