import re
import sys


def repair(text: str) -> str:
    out_lines = []
    for line in text.splitlines():
        if re.search(r"[\u3400-\u9fff]", line):
            try:
                candidate = line.encode("gbk", errors="ignore").decode("utf-8", errors="ignore")
                if candidate:
                    line = candidate
            except Exception:
                pass
        out_lines.append(line)
    return "\n".join(out_lines) + "\n"


if __name__ == "__main__":
    path = sys.argv[1]
    raw = open(path, encoding="utf-8").read()
    fixed = repair(raw)
    open(path, "w", encoding="utf-8").write(fixed)
