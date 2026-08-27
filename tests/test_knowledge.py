from app.knowledge import KnowledgeStore, chunk_text


def test_chunk_text_splits_long_material() -> None:
    text = "\n\n".join([f"Section {index}. " + ("Useful detail. " * 80) for index in range(4)])
    chunks = chunk_text(text, target_chars=300, overlap_chars=30)
    assert len(chunks) > 4
    assert all(chunk.strip() for chunk in chunks)


def test_retrieval_prefers_relevant_chunk() -> None:
    store = KnowledgeStore()
    item = store.add(
        "policy.txt",
        "The support team works on weekdays.\n\nThe return window is thirty days after delivery.",
    )
    matches = store.retrieve("How long is the return window?", [item.id], limit=1)
    assert matches
    assert "thirty days" in matches[0][1]


def test_missing_ids_are_not_grounded() -> None:
    store = KnowledgeStore()
    assert not store.has_any(["missing"])

