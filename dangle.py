import json
import os
from pathlib import Path

STATE_DIR = Path.home() / "Dangle" / "state"


def write_json_atomic(target: Path, payload: dict) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = target.with_suffix(target.suffix + ".tmp")
    with tmp_path.open("w", encoding="utf-8") as handle:
        json.dump(payload, handle, indent=4)
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(tmp_path, target)


def knock_turn(holder: str, note: str = "") -> dict:
    state_file = STATE_DIR / "knock.json"
    current = {"turn": 0, "holder": None, "note": ""}
    if state_file.exists():
        current = json.loads(state_file.read_text(encoding="utf-8"))
    updated = {
        "turn": int(current.get("turn", 0)) + 1,
        "holder": holder,
        "note": note,
    }
    write_json_atomic(state_file, updated)
    return updated


if __name__ == "__main__":
    print(json.dumps(knock_turn("dangle-init", "baseline gate armed"), indent=4))
