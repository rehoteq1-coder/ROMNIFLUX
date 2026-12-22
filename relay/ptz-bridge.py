#!/usr/bin/env python3
# ROMNIFLUX PTZ bridge: runs on the studio laptop and carries the camera
# desk's commands from the studio to any VISCA-over-IP PTZ camera on the
# church network (Canon CR-N, PTZOptics, AVer, Lumens and friends).
# Plain Python 3, no extra installs needed. Listens on port 8091.
import json
import socket
import struct
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BRIDGE_PORT = 8091
lock = threading.Lock()
conns = {}   # "host:port" -> open camera socket
seqs = {}    # "host:port" -> last VISCA-over-IP sequence number used


def frame(payload, seqnum):
    # VISCA over IP header: type 0x01 0x00 (command), 2-byte payload length,
    # 4-byte sequence number, then the VISCA payload itself.
    return struct.pack('>BBH', 0x01, 0x00, len(payload)) + struct.pack('>I', seqnum) + payload


def send_visca(key, payload):
    with lock:
        c = conns.get(key)
        if c is None:
            host, port = key.rsplit(':', 1)
            c = socket.create_connection((host, int(port)), timeout=3)
            c.settimeout(0.6)
            conns[key] = c
            seqs[key] = 0
        seqs[key] = (seqs.get(key, 0) + 1) % 4294967296
        c.sendall(frame(payload, seqs[key]))
        got = bytearray()
        try:
            while True:
                head = c.recv(8)
                if not head or len(head) < 8:
                    got.extend(head)
                    break
                n = (head[2] << 8) | head[3]
                got.extend(head)
                if n:
                    body = b''
                    while len(body) < n:
                        chunk = c.recv(n - len(body))
                        if not chunk:
                            break
                        body += chunk
                    got.extend(body)
                # pan/tilt and zoom get an ACK, then a completion packet;
                # give the second one a short window, then stop waiting
                c.settimeout(0.25)
        except socket.timeout:
            pass
        except OSError as e:
            conns.pop(key, None)
            raise RuntimeError('camera link dropped: %s' % e)
        c.settimeout(0.6)
        return bytes(got).hex()


def drop(key):
    with lock:
        c = conns.pop(key, None)
        if c:
            try:
                c.close()
            except OSError:
                pass


class Handler(BaseHTTPRequestHandler):
    def _reply(self, code=200, body=b''):
        self.send_response(code)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Access-Control-Allow-Private-Network', 'true')
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        return body

    def do_OPTIONS(self):
        self._reply(204)

    def do_GET(self):
        if self.path.startswith('/health'):
            self._reply(200, json.dumps({'ok': True, 'bridge': 'romniflux-ptz'}).encode())
            return
        self._reply(404, b'{}')

    def do_POST(self):
        if not self.path.startswith('/ptz'):
            self._reply(404, b'{}')
            return
        req = {}
        try:
            n = int(self.headers.get('Content-Length', 0) or 0)
            req = json.loads(self.rfile.read(n) or b'{}')
            cam = str(req.get('cam', '')).strip()
            cmd = str(req.get('cmd', '')).strip()
            if not cam or not cmd:
                self._reply(400, json.dumps({'ok': False, 'error': 'missing cam or cmd'}).encode())
                return
            reply = send_visca(cam, bytes.fromhex(cmd))
            self._reply(200, json.dumps({'ok': True, 'reply': reply}).encode())
        except Exception as e:
            try:
                drop(str(req.get('cam', '')))
            except Exception:
                pass
            self._reply(200, json.dumps({'ok': False, 'error': str(e)}).encode())

    def log_message(self, *a):
        pass


if __name__ == '__main__':
    print('ROMNIFLUX PTZ bridge listening on port %d. Leave this window open while you use the camera desk.' % BRIDGE_PORT)
    ThreadingHTTPServer(('0.0.0.0', BRIDGE_PORT), Handler).serve_forever()
