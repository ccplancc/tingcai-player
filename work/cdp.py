"""Minimal CDP client over raw RFC6455 WebSocket (no external deps)."""
import base64
import json
import os
import socket
import struct
import sys
import urllib.request


def get_target(port=9222):
    with urllib.request.urlopen('http://127.0.0.1:%d/json/list' % port, timeout=5) as r:
        for t in json.loads(r.read().decode('utf8')):
            if t.get('type') == 'page':
                return t
    raise RuntimeError('no page target')


class CDP:
    def __init__(self, port=9222):
        t = get_target(port)
        ws = t['webSocketDebuggerUrl']
        # ws://127.0.0.1:9222/devtools/page/xxx
        rest = ws.split('://', 1)[1]
        hostport, path = rest.split('/', 1)
        host, port_s = hostport.split(':')
        self.sock = socket.create_connection((host, int(port_s)), timeout=20)
        key = base64.b64encode(os.urandom(16)).decode('ascii')
        req = ('GET /%s HTTP/1.1\r\n'
               'Host: %s\r\n'
               'Upgrade: websocket\r\n'
               'Connection: Upgrade\r\n'
               'Sec-WebSocket-Key: %s\r\n'
               'Sec-WebSocket-Version: 13\r\n\r\n') % (path, hostport, key)
        self.sock.sendall(req.encode('ascii'))
        buf = b''
        while b'\r\n\r\n' not in buf:
            buf += self.sock.recv(4096)
        self.buf = buf.split(b'\r\n\r\n', 1)[1]
        self.seq = 0

    def _recv_exact(self, n):
        while len(self.buf) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise EOFError('socket closed')
            self.buf += chunk
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def _send(self, obj):
        payload = json.dumps(obj, ensure_ascii=False).encode('utf8')
        mask = os.urandom(4)
        n = len(payload)
        if n < 126:
            hdr = bytes([0x81, 0x80 | n])
        elif n < 65536:
            hdr = bytes([0x81, 0x80 | 126]) + struct.pack('!H', n)
        else:
            hdr = bytes([0x81, 0x80 | 127]) + struct.pack('!Q', n)
        masked = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
        self.sock.sendall(hdr + mask + masked)

    def _read(self):
        while True:
            b1, b2 = self._recv_exact(2)
            opcode = b1 & 0x0f
            length = b2 & 0x7f
            if length == 126:
                length = struct.unpack('!H', self._recv_exact(2))[0]
            elif length == 127:
                length = struct.unpack('!Q', self._recv_exact(8))[0]
            if b2 & 0x80:
                mask = self._recv_exact(4)
                data = bytes(b ^ mask[i % 4] for i, b in enumerate(self._recv_exact(length)))
            else:
                data = self._recv_exact(length)
            if opcode == 0x8:
                raise EOFError('ws close')
            if opcode == 0x9:
                continue
            if opcode in (0x1, 0x2):
                return json.loads(data.decode('utf8'))

    def call(self, method, params=None):
        self.seq += 1
        sid = self.seq
        self._send({'id': sid, 'method': method, 'params': params or {}})
        while True:
            msg = self._read()
            if msg.get('id') == sid:
                if 'error' in msg:
                    raise RuntimeError('%s: %s' % (method, msg['error']))
                return msg.get('result', {})

    def eval(self, expr, await_promise=False):
        r = self.call('Runtime.evaluate', {
            'expression': expr,
            'returnByValue': True,
            'awaitPromise': await_promise,
            'userGesture': True
        })
        if 'exceptionDetails' in r:
            raise RuntimeError(json.dumps(r['exceptionDetails'], ensure_ascii=False))
        return r.get('result', {}).get('value')

    def screenshot(self, path):
        r = self.call('Page.captureScreenshot', {'format': 'png'})
        with open(path, 'wb') as f:
            f.write(base64.b64decode(r['data']))


if __name__ == '__main__':
    c = CDP()
    if len(sys.argv) > 1 and sys.argv[1] == 'shot':
        c.screenshot(sys.argv[2])
        print('saved', sys.argv[2])
    else:
        print(json.dumps(c.eval(sys.argv[1] if len(sys.argv) > 1 else 'document.title'), ensure_ascii=False))
