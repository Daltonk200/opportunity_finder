"""Opens the AI keys members added. They are locked in the browser with the public half of a key pair;
only this program, which holds READER_PRIVATE_KEY, can open them.

    python -m collector.vault        # once: creates the pair in .env and web/.env.local
"""
from __future__ import annotations

import base64
import os
from pathlib import Path

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

ROOT = Path(__file__).resolve().parent.parent
PRIVATE, PUBLIC = "READER_PRIVATE_KEY", "NEXT_PUBLIC_READER_KEY"


def _oaep(owner: str, provider: str) -> padding.OAEP:
    # The label ties a locked key to one person and provider: moved to another row, it does not open.
    return padding.OAEP(padding.MGF1(hashes.SHA256()), hashes.SHA256(), f"{owner}:{provider}".encode())


def new_pair() -> tuple[str, str]:
    key = rsa.generate_private_key(public_exponent=65537, key_size=3072)
    private = key.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    public = key.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
    return base64.b64encode(private).decode(), base64.b64encode(public).decode()


def seal(public: str, owner: str, provider: str, secret: str) -> str:
    """What the browser does (web/src/lib/seal.ts); here for the tests."""
    key = serialization.load_der_public_key(base64.b64decode(public))
    return base64.b64encode(key.encrypt(secret.encode(), _oaep(owner, provider))).decode()


def unseal(sealed: str, owner: str, provider: str, private: str | None = None) -> str:
    """Raises ValueError when this reader cannot open it."""
    raw = private or os.getenv(PRIVATE) or ""
    if not raw:
        raise ValueError("no reader key")
    key = serialization.load_der_private_key(base64.b64decode(raw), None)
    return key.decrypt(base64.b64decode(sealed), _oaep(owner, provider)).decode()


def _value(path: Path, name: str) -> str:
    for line in path.read_text().splitlines() if path.exists() else []:
        if line.startswith(f"{name}="):
            return line.split("=", 1)[1].strip()
    return ""


def _put(path: Path, name: str, value: str, comment: str) -> None:
    text = path.read_text() if path.exists() else ""
    if text and not text.endswith("\n"):
        text += "\n"
    lines = [ln for ln in text.splitlines() if not ln.startswith(f"{name}=")]
    path.write_text("\n".join([*lines, f"# {comment}", f"{name}={value}"]) + "\n")
    path.chmod(0o600)


def main() -> None:
    env, web = ROOT / ".env", ROOT / "web" / ".env.local"
    if _value(env, PRIVATE):
        # Never replace it: every key locked with it would be lost. Only repair the public half.
        key = serialization.load_der_private_key(base64.b64decode(_value(env, PRIVATE)), None)
        public = base64.b64encode(key.public_key().public_bytes(
            serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)).decode()
        if _value(web, PUBLIC) != public:
            _put(web, PUBLIC, public, "Locks members' AI keys in the browser (public, safe to share)")
        print("The key pair already exists; nothing was replaced.")
        return
    private, public = new_pair()
    _put(env, PRIVATE, private, "Opens members' AI keys. Secret: never share it, and keep a copy (without it their keys must be added again)")
    _put(web, PUBLIC, public, "Locks members' AI keys in the browser (public, safe to share)")
    print("Created: private half in .env, public half in web/.env.local")


if __name__ == "__main__":
    main()
