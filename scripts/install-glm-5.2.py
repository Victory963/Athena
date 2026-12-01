"""Download zai-org/GLM-5.2 as Unsloth 1-bit GGUF onto this machine.

About 217 GB. Athena never runs this by itself; it is here for an owner who
decides to keep the weights locally. The files go to `.cache/glm-5.2/gguf`
inside this repository, which is ignored by git.
"""

from pathlib import Path

from huggingface_hub import snapshot_download

target = Path(__file__).resolve().parent.parent / ".cache" / "glm-5.2" / "gguf"
snapshot_download(
    repo_id="unsloth/GLM-5.2-GGUF",
    allow_patterns=["UD-IQ1_S/*"],
    local_dir=str(target),
)
print(f"GLM-5.2 UD-IQ1_S download complete: {target}")
