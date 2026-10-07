"""Generate local CA and hostname-valid TLS certificates for Volarithm."""
from datetime import datetime, timezone
from pathlib import Path
import os
import shutil
import subprocess
import sys
import socket

WEB_DIR = Path(__file__).resolve().parent
HOSTS = [
    value.strip()
    for value in os.environ.get(
        "VOLARITHM_HOSTS",
        "10.0.0.148,10.0.0.147",
    ).split(",")
    if value.strip()
]
if not HOSTS:
    HOSTS = ["10.0.0.148"]
PRIMARY_HOST = HOSTS[0]

CA_CERT_FILE = WEB_DIR / "cert.pem"
CA_KEY_FILE = WEB_DIR / "key.pem"
SERVER_CERT_FILE = WEB_DIR / "server-cert.pem"
SERVER_KEY_FILE = WEB_DIR / "server-key.pem"
CSR_FILE = WEB_DIR / "server-cert.csr"


def _find_openssl() -> str:
    found = shutil.which("openssl")
    if found:
        return found
    candidates = (
        Path(r"C:\Program Files\Git\mingw64\bin\openssl.exe"),
        Path(r"C:\Program Files\Git\usr\bin\openssl.exe"),
    )
    for candidate in candidates:
        if candidate.exists():
            return str(candidate)
    raise RuntimeError("OpenSSL was not found. Install Git for Windows or OpenSSL.")


def _run(openssl: str, *args: str) -> None:
    result = subprocess.run(
        [openssl, *args],
        cwd=WEB_DIR,
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or result.stdout.strip())


def _days_until_ca_expiry(openssl: str) -> int:
    result = subprocess.run(
        [openssl, "x509", "-in", str(CA_CERT_FILE), "-noout", "-enddate"],
        cwd=WEB_DIR,
        capture_output=True,
        text=True,
        check=True,
    )
    expiry = datetime.strptime(
        result.stdout.strip().removeprefix("notAfter="),
        "%b %d %H:%M:%S %Y %Z",
    ).replace(tzinfo=timezone.utc)
    return max(1, (expiry - datetime.now(timezone.utc)).days)


def main() -> None:
    openssl = _find_openssl()
    created_ca = not (CA_CERT_FILE.exists() and CA_KEY_FILE.exists())
    if created_ca:
        _run(
            openssl,
            "req", "-x509", "-newkey", "rsa:3072",
            "-keyout", str(CA_KEY_FILE),
            "-out", str(CA_CERT_FILE),
            "-days", "3650",
            "-nodes",
            "-sha256",
            "-subj", "/C=US/O=Volarithm/OU=Local Development/CN=Volarithm Local CA",
            "-addext", "basicConstraints=critical,CA:TRUE",
            "-addext", "keyUsage=critical,keyCertSign,cRLSign",
        )

    san_hosts = ",".join(f"IP:{host}" for host in HOSTS)
    san = f"subjectAltName={san_hosts},IP:127.0.0.1,DNS:localhost"
    _run(
        openssl,
        "req", "-new", "-newkey", "rsa:2048", "-nodes",
        "-keyout", str(SERVER_KEY_FILE),
        "-out", str(CSR_FILE),
        "-subj", f"/CN={PRIMARY_HOST}/O=Volarithm/OU=Local Server",
        "-addext", san,
        "-addext", "basicConstraints=critical,CA:FALSE",
        "-addext", "keyUsage=critical,digitalSignature,keyEncipherment",
        "-addext", "extendedKeyUsage=serverAuth",
    )
    validity_days = min(825, _days_until_ca_expiry(openssl))
    _run(
        openssl,
        "x509", "-req",
        "-in", str(CSR_FILE),
        "-CA", str(CA_CERT_FILE),
        "-CAkey", str(CA_KEY_FILE),
        "-set_serial", "0x2026072601",
        "-out", str(SERVER_CERT_FILE),
        "-days", str(validity_days),
        "-sha256",
        "-copy_extensions", "copy",
    )
    CSR_FILE.unlink(missing_ok=True)
    print(
        f"Generated {SERVER_CERT_FILE.name} for "
        f"{', '.join(HOSTS)}, 127.0.0.1, and localhost."
    )
    if created_ca:
        print(
            f"Trust {CA_CERT_FILE.name} in the current user's Trusted Root "
            "Certification Authorities store before opening the HTTPS site."
        )


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        CSR_FILE.unlink(missing_ok=True)
        print(f"SSL certificate generation failed: {exc}", file=sys.stderr)
        sys.exit(1)
