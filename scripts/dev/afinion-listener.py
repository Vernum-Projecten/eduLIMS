#!/usr/bin/env python3
# SPDX-FileCopyrightText: Ruben Talstra
# SPDX-License-Identifier: Apache-2.0
"""Demo MLLP receiver: prints each HL7 v2 message from the Afinion 2 and answers with an ACK (AA)."""
import socket
import subprocess
import sys
from pathlib import Path
from datetime import datetime

HOST = sys.argv[1] if len(sys.argv) > 1 else "192.168.50.1"
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 2575
VT, FS, CR = b"\x0b", b"\x1c", b"\x0d"
REPO = Path(__file__).resolve().parents[2]
# Raw messages as received, for tests and development; git-ignored, since a real message carries
# the analyser's serial number and the operator ID (pseudonymise before it becomes a fixture).
CAPTURES = REPO / ".captures" / "afinion"


def capture(msg: str) -> Path:
    """Saves the message exactly as received (segments end in CR) and returns its path."""
    CAPTURES.mkdir(parents=True, exist_ok=True)
    msh = next((s for s in msg.split("\r") if s.startswith("MSH")), "").split("|")
    control_id = "".join(c for c in (msh[9] if len(msh) > 9 else "") if c.isalnum()) or "none"
    path = CAPTURES / f"{datetime.now():%Y%m%d-%H%M%S}-{control_id}.hl7"
    path.write_bytes(msg.encode("latin-1", errors="replace"))
    return path


def ingest(msg: str) -> None:
    """Hands the message to `cli.ts afinion ingest`, which stores it as a measurement in eduLIMS."""
    result = subprocess.run(
        ["node", "--env-file-if-exists=.env", "src/server/cli.ts", "afinion", "ingest"],
        cwd=REPO, input=msg, capture_output=True, text=True, timeout=60,
    )
    for line in (result.stdout + result.stderr).splitlines():
        print(f"   eduLIMS: {line}")


def ack_for(msg: str) -> bytes:
    msh = next((s for s in msg.split("\r") if s.startswith("MSH")), "")
    f = msh.split("|")
    get = lambda i: f[i] if len(f) > i else ""
    now = datetime.now().strftime("%Y%m%d%H%M%S")
    # MSH-3/4 <-> MSH-5/6 swapped; MSH-10 control id echoed in MSA-2.
    ack = (
        f"MSH|^~\\&|{get(4)}|{get(5)}|{get(2)}|{get(3)}|{now}||ACK|{now}|P|{get(11) or '2.4'}\r"
        f"MSA|AA|{get(9)}\r"
    )
    return VT + ack.encode() + FS + CR


try:
    srv = socket.create_server((HOST, PORT))
except OSError as error:
    sys.exit(
        f"Cannot listen on {HOST}:{PORT}: {error.strerror}. Is another receiver running "
        f"(lsof -nP -iTCP:{PORT} -sTCP:LISTEN), and does a network port have {HOST}?"
    )

with srv:
    print(f"Listening for MLLP on {HOST}:{PORT} (Ctrl-C to stop)")
    print("A dot is a connection the analyser closed without a message.")
    while True:
        conn, addr = srv.accept()
        got_message = False
        # One connection may fail; keep listening for the next.
        try:
            with conn:
                buf = b""
                while chunk := conn.recv(65536):
                    buf += chunk
                    while VT in buf and FS + CR in buf:
                        start = buf.index(VT) + 1
                        end = buf.index(FS + CR, start)
                        msg = buf[start:end].decode("latin-1")
                        buf = buf[end + 2 :]
                        got_message = True
                        print(f"\n== {datetime.now():%H:%M:%S} message from {addr[0]}:")
                        print(msg.replace("\r", "\n"))
                        conn.sendall(ack_for(msg))
                        print("== ACK sent")
                        print(f"   saved: {capture(msg).relative_to(REPO)}")
                        ingest(msg)
            dropped = None
        except OSError as error:
            dropped = error
        if dropped is not None:
            # NOTE: macOS drops the connection itself when the app lacks the Local Network permission.
            print(f"\n!! connection from {addr[0]} dropped by this Mac: {dropped.strerror}", flush=True)
        elif not got_message:
            print(".", end="", flush=True)
