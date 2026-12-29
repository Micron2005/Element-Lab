/**
 * Modules for programs that use a network or Bluetooth, written for this app in Python. They offer what MicroPython's own ones of
 * the same names do, as those are described in its documentation. Those marked "own" are on every board with a radio already.
 */
export const REQUESTS = `
import socket
class Response:
    def __init__(self, raw):
        self.raw = raw
        self.encoding = "utf-8"
        self._kept = None
        self.status_code = 0
        self.reason = b""
        self.headers = {}
    def close(self):
        if self.raw:
            self.raw.close()
            self.raw = None
        self._kept = None
    @property
    def content(self):
        if self._kept is None:
            try:
                self._kept = self._read()
            finally:
                self.raw.close()
                self.raw = None
        return self._kept
    def _read(self):
        if self.headers.get("transfer-encoding", "").lower() != "chunked":
            size = self.headers.get("content-length")
            return self.raw.read(int(size)) if size else self.raw.read()
        out = b""
        while True:
            size = int(self.raw.readline().strip() or b"0", 16)
            if not size:
                return out
            out += self.raw.read(size)
            self.raw.readline()
    @property
    def text(self):
        return str(self.content, self.encoding)
    def json(self):
        import json
        return json.loads(self.content)
def request(method, url, data=None, json=None, headers=None, stream=None, auth=None, timeout=None, parse_headers=True):
    headers = dict(headers) if headers else {}
    if auth is not None:
        import binascii
        headers["Authorization"] = "Basic " + str(binascii.b2a_base64(auth[0] + ":" + auth[1])[:-1], "ascii")
    for turn in range(6):
        try:
            proto, dummy, host, path = url.split("/", 3)
        except ValueError:
            proto, dummy, host = url.split("/", 2)
            path = ""
        if proto == "http:":
            port = 80
        elif proto == "https:":
            port = 443
        else:
            raise ValueError("Unsupported protocol: " + proto)
        if ":" in host:
            host, port = host.split(":", 1)
            port = int(port)
        ai = socket.getaddrinfo(host, port, 0, socket.SOCK_STREAM)[0]
        s = socket.socket(ai[0], socket.SOCK_STREAM, ai[2])
        if timeout is not None:
            s.settimeout(timeout)
        try:
            s.connect(ai[-1])
            if proto == "https:":
                import ssl
                s = ssl.wrap_socket(s, server_hostname=host)
            s.write(b"%s /%s HTTP/1.0\\r\\n" % (method, path))
            if "Host" not in headers:
                s.write(b"Host: %s\\r\\n" % host)
            if json is not None:
                import json as _json
                data = _json.dumps(json)
                headers["Content-Type"] = "application/json"
                json = None
            if data:
                if isinstance(data, str):
                    data = data.encode()
                headers["Content-Length"] = len(data)
            for name in headers:
                s.write(b"%s: %s\\r\\n" % (name, headers[name]))
            s.write(b"Connection: close\\r\\n\\r\\n")
            if data:
                s.write(data)
            line = s.readline().split(None, 2)
            if len(line) < 2:
                raise ValueError("HTTP error: BadStatusLine:\\n%s" % line)
            out = Response(s)
            out.status_code = int(line[1])
            out.reason = line[2].rstrip() if len(line) > 2 else ""
            to = None
            while True:
                line = s.readline()
                if not line or line == b"\\r\\n":
                    break
                name, value = str(line, "utf-8").split(":", 1)
                value = value.strip()
                if name.lower() == "location":
                    to = value
                out.headers[name.lower()] = value
                if name.lower() != name:
                    out.headers[name] = value
        except OSError:
            s.close()
            raise
        if to is None or out.status_code not in (301, 302, 303, 307, 308):
            return out
        s.close()
        if "://" not in to:
            to = proto + "//" + host + to
        url = to
        headers.pop("Host", None)
        if out.status_code == 303 or (out.status_code in (301, 302) and method == "POST"):
            method, data = "GET", None
    raise ValueError("Too many redirects")
def head(url, **kw):
    return request("HEAD", url, **kw)
def get(url, **kw):
    return request("GET", url, **kw)
def post(url, **kw):
    return request("POST", url, **kw)
def put(url, **kw):
    return request("PUT", url, **kw)
def patch(url, **kw):
    return request("PATCH", url, **kw)
def delete(url, **kw):
    return request("DELETE", url, **kw)
`;

export const NTPTIME = `
from time import gmtime
import socket
import struct
host = "pool.ntp.org"
timeout = 1
def time():
    ask = bytearray(48)
    ask[0] = 0x1B
    to = socket.getaddrinfo(host, 123)[0][-1]
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.settimeout(timeout)
        s.sendto(ask, to)
        got = s.recv(48)
    finally:
        s.close()
    seconds = struct.unpack("!I", got[40:44])[0]
    return seconds - (3155673600 if gmtime(0)[0] == 2000 else 2208988800)
def settime():
    import machine
    now = gmtime(time())
    machine.RTC().datetime((now[0], now[1], now[2], now[6] + 1, now[3], now[4], now[5], 0))
`;

export const MQTT = `
import socket
import struct
class MQTTException(Exception):
    pass
class MQTTClient:
    def __init__(self, client_id, server, port=0, user=None, password=None, keepalive=0, ssl=None):
        if port == 0:
            port = 8883 if ssl else 1883
        self.client_id = client_id
        self.server = server
        self.port = port
        self.ssl = ssl
        self.user = user
        self.pswd = password
        self.keepalive = keepalive
        self.sock = None
        self.pid = 0
        self.cb = None
        self.lw_topic = None
        self.lw_msg = None
        self.lw_qos = 0
        self.lw_retain = False
    def _text(self, s):
        if isinstance(s, str):
            s = s.encode()
        return struct.pack("!H", len(s)) + s
    def _send(self, first, body):
        size = len(body)
        head = bytearray([first])
        while True:
            head.append((size & 0x7F) | (0x80 if size > 0x7F else 0))
            size >>= 7
            if not size:
                break
        self.sock.write(bytes(head) + body)
    def _size(self):
        n = shift = 0
        while True:
            b = self.sock.read(1)[0]
            n |= (b & 0x7F) << shift
            if not b & 0x80:
                return n
            shift += 7
    def set_callback(self, f):
        self.cb = f
    def set_last_will(self, topic, msg, retain=False, qos=0):
        self.lw_topic = topic
        self.lw_msg = msg
        self.lw_qos = qos
        self.lw_retain = retain
    def connect(self, clean_session=True, timeout=None):
        self.sock = socket.socket()
        self.sock.settimeout(timeout)
        self.sock.connect(socket.getaddrinfo(self.server, self.port)[0][-1])
        flags = 2 if clean_session else 0
        body = self._text(self.client_id)
        if self.lw_topic:
            flags |= 4 | self.lw_qos << 3 | self.lw_retain << 5
            body += self._text(self.lw_topic) + self._text(self.lw_msg)
        if self.user is not None:
            flags |= 0xC0
            body += self._text(self.user) + self._text(self.pswd)
        self._send(0x10, b"\\0\\x04MQTT\\x04" + bytes([flags]) + struct.pack("!H", self.keepalive) + body)
        got = self.sock.read(4)
        if len(got) < 4 or got[0] != 0x20 or got[1] != 2:
            raise OSError(-1)
        if got[3] != 0:
            raise MQTTException(got[3])
        return got[2] & 1
    def disconnect(self):
        self.sock.write(b"\\xe0\\0")
        self.sock.close()
    def ping(self):
        self.sock.write(b"\\xc0\\0")
    def publish(self, topic, msg, retain=False, qos=0):
        body = self._text(topic)
        if isinstance(msg, str):
            msg = msg.encode()
        if qos:
            self.pid += 1
            body += struct.pack("!H", self.pid)
        self._send(0x30 | qos << 1 | int(retain), body + msg)
        if qos == 1:
            while self.wait_msg() != 0x40:
                pass
    def subscribe(self, topic, qos=0):
        self.pid += 1
        self._send(0x82, struct.pack("!H", self.pid) + self._text(topic) + bytes([qos]))
        while True:
            if self.wait_msg() == 0x90:
                return
    def wait_msg(self):
        got = self.sock.read(1)
        self.sock.setblocking(True)
        if got is None:
            return None
        if got == b"":
            raise OSError(-1)
        kind = got[0]
        if kind == 0xD0:
            self.sock.read(1)
            return None
        size = self._size()
        if kind & 0xF0 != 0x30:
            got = self.sock.read(size)
            if kind == 0x90 and got[2] == 0x80:
                raise MQTTException(0x80)
            return kind
        n = struct.unpack("!H", self.sock.read(2))[0]
        topic = self.sock.read(n)
        size -= n + 2
        if kind & 6:
            pid = self.sock.read(2)
            size -= 2
        msg = self.sock.read(size)
        self.cb(topic, msg)
        if kind & 6 == 2:
            self.sock.write(b"\\x40\\x02" + pid)
        return kind
    def check_msg(self):
        self.sock.setblocking(False)
        return self.wait_msg()
`;

export const ROBUST = `
import time
from umqtt import simple
class MQTTClient(simple.MQTTClient):
    DELAY = 2
    DEBUG = False
    def reconnect(self):
        while True:
            try:
                return super().connect(False)
            except OSError:
                time.sleep(self.DELAY)
    def publish(self, topic, msg, retain=False, qos=0):
        while True:
            try:
                return super().publish(topic, msg, retain, qos)
            except OSError:
                self.reconnect()
    def wait_msg(self):
        while True:
            try:
                return super().wait_msg()
            except OSError:
                self.reconnect()
`;

export const AIOESPNOW = `
import asyncio
import espnow
class AIOESPNow:
    def __init__(self):
        self._e = espnow.ESPNow()
    def __getattr__(self, name):
        return getattr(self._e, name)
    async def arecv(self):
        while not self._e.any():
            await asyncio.sleep_ms(1)
        return self._e.recv(0)
    airecv = arecv
    async def asend(self, mac, msg=None, sync=None):
        return self._e.send(mac) if msg is None else self._e.send(mac, msg)
    def __aiter__(self):
        return self
    async def __anext__(self):
        return await self.arecv()
`;

/** Added to asyncio on boards that have a network. */
export const STREAMS = `
from _net import readable as _readable
class Stream:
    def __init__(self, s, info={}):
        self.s = s
        self.e = info
        self.out = b""
    def get_extra_info(self, name):
        return self.e[name]
    async def __aenter__(self):
        return self
    async def __aexit__(self, kind, error, trace):
        await self.wait_closed()
    def close(self):
        pass
    async def wait_closed(self):
        self.s.close()
    async def _ready(self):
        while not _readable(self.s):
            await sleep_ms(2)
    def _get(self, n):
        if hasattr(self.s, "recv"):
            return self.s.recv(n)
        return self.s.read(n if hasattr(self.s, "any") else 1)
    async def read(self, n=-1):
        out = b""
        while True:
            await self._ready()
            got = self._get(n if n >= 0 else 512)
            if n >= 0:
                return got
            if not got:
                return out
            out += got
    async def readinto(self, buf):
        await self._ready()
        got = self._get(len(buf))
        buf[:len(got)] = got
        return len(got)
    async def readexactly(self, n):
        out = b""
        while len(out) < n:
            await self._ready()
            got = self._get(n - len(out))
            if not got:
                raise EOFError
            out += got
        return out
    async def readline(self):
        out = None
        while True:
            await self._ready()
            got = self.s.readline()
            if got is None:
                continue
            out = got if out is None else out + got
            if not got or out[-1] in (10, "\\n"):
                return out
    def write(self, buf):
        self.out += buf
    async def drain(self):
        out = self.out
        self.out = b""
        if out:
            self.s.write(out)
        await sleep_ms(0)
StreamReader = Stream
StreamWriter = Stream
async def open_connection(host, port, ssl=None, server_hostname=None):
    import socket
    s = socket.socket()
    s.connect(socket.getaddrinfo(host, port)[0][-1])
    s.setblocking(False)
    out = Stream(s)
    return out, out
class Server:
    async def __aenter__(self):
        return self
    async def __aexit__(self, kind, error, trace):
        self.close()
        await self.wait_closed()
    def close(self):
        self.task.cancel()
    async def wait_closed(self):
        try:
            await self.task
        except CancelledError:
            pass
    async def _serve(self, s, cb):
        try:
            while True:
                while not _readable(s):
                    await sleep_ms(2)
                try:
                    one, at = s.accept()
                except OSError:
                    continue
                one.setblocking(False)
                talk = Stream(one, {"peername": at})
                create_task(cb(talk, talk))
        finally:
            s.close()
async def start_server(cb, host, port, backlog=5, ssl=None):
    import socket
    s = socket.socket()
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind(socket.getaddrinfo(host, port)[0][-1])
    s.listen(backlog)
    s.setblocking(False)
    out = Server()
    out.task = create_task(out._serve(s, cb))
    return out
`;

export const AIOBLE = `
import asyncio
import bluetooth
import time
_B = bluetooth.BLE()
class GattError(Exception):
    def __init__(self, status):
        self._status = status
class DeviceDisconnectedError(Exception):
    pass
_links = {}
_chars = {}
_scan = [None]
_came = []
_waiting = [None]
def _until(ms):
    return None if ms is None else time.ticks_add(time.ticks_ms(), ms)
def _late(end):
    return end is not None and time.ticks_diff(end, time.ticks_ms()) <= 0
def _irq(event, data):
    if event == 1:
        _came.append((data[0], data[1], bytes(data[2])))
    elif event == 7:
        if _waiting[0]:
            _waiting[0]._joined(data[0])
    elif event == 2 or event == 8:
        link = _links.pop(data[0], None)
        if link:
            link._conn_handle = None
        elif event == 8 and _waiting[0]:
            _waiting[0]._failed = True
    elif event == 3:
        char = _chars.get(data[1])
        if char:
            char._note(_links.get(data[0]))
    elif event == 5 and _scan[0]:
        _scan[0]._add(data[0], bytes(data[1]), data[2], data[3], bytes(data[4]))
    elif event == 6 and _scan[0]:
        _scan[0]._over = True
    elif event == 9 or event == 11 or event == 13:
        link = _links.get(data[0])
        if link:
            link._found.append(tuple(data[1:3]) + (data[3],) if event == 9 else tuple(data[1:-1]) + (bluetooth.UUID(data[-1]),))
    elif event in (10, 12, 14):
        link = _links.get(data[0])
        if link:
            link._done = True
    elif event == 15:
        link = _links.get(data[0])
        if link:
            link._data = bytes(data[2])
    elif event in (16, 17):
        link = _links.get(data[0])
        if link:
            link._status = data[2]
            link._done = True
    elif event in (18, 19):
        link = _links.get(data[0])
        if link:
            link._heard.setdefault((event, data[1]), []).append(bytes(data[2]))
    elif event == 20:
        link = _links.get(data[0])
        if link:
            link._status = data[2]
            link._done = True
    elif event == 21:
        link = _links.get(data[0])
        if link:
            link.mtu = data[1]
            link._done = True
_B.irq(_irq)
def ensure_active():
    if not _B.active():
        _B.active(True)
def config(*a, **kw):
    ensure_active()
    return _B.config(*a, **kw)
def stop():
    _B.active(False)
class Device:
    def __init__(self, addr_type, addr):
        self.addr_type = addr_type
        self.addr = addr if isinstance(addr, bytes) else bytes(int(x, 16) for x in addr.split(":"))
        self._connection = None
        self._failed = False
    def __eq__(self, other):
        return self.addr_type == other.addr_type and self.addr == other.addr
    def __hash__(self):
        return hash((self.addr_type, self.addr))
    def addr_hex(self):
        return ":".join("%02x" % b for b in self.addr)
    def __str__(self):
        return "Device({}, {})".format("ADDR_PUBLIC" if self.addr_type == 0 else "ADDR_RANDOM", self.addr_hex())
    def _joined(self, handle):
        self._connection = DeviceConnection(self, handle)
    async def connect(self, timeout_ms=10000, scan_duration_ms=None, min_conn_interval_us=None, max_conn_interval_us=None):
        if self._connection and self._connection.is_connected():
            return self._connection
        ensure_active()
        self._connection = None
        self._failed = False
        _waiting[0] = self
        _B.gap_connect(self.addr_type, self.addr, timeout_ms)
        try:
            while not self._connection:
                if self._failed:
                    raise asyncio.TimeoutError
                await asyncio.sleep_ms(5)
        finally:
            _waiting[0] = None
        return self._connection
class DeviceConnection:
    def __init__(self, device, handle):
        self.device = device
        self._conn_handle = handle
        self.mtu = None
        self._found = []
        self._done = False
        self._status = 0
        self._data = b""
        self._heard = {}
        _links[handle] = self
    async def __aenter__(self):
        return self
    async def __aexit__(self, kind, error, trace):
        await self.disconnect()
    def is_connected(self):
        return self._conn_handle is not None
    def timeout(self, ms):
        return DeviceTimeout()
    async def disconnected(self, timeout_ms=None, disconnect=False):
        if disconnect and self._conn_handle is not None:
            _B.gap_disconnect(self._conn_handle)
        end = _until(timeout_ms)
        while self._conn_handle is not None:
            if _late(end):
                raise asyncio.TimeoutError
            await asyncio.sleep_ms(10)
    async def disconnect(self, timeout_ms=2000):
        await self.disconnected(timeout_ms, True)
    async def _wait(self, timeout_ms=None):
        end = _until(timeout_ms)
        while not self._done:
            if self._conn_handle is None:
                raise DeviceDisconnectedError
            if _late(end):
                raise asyncio.TimeoutError
            await asyncio.sleep_ms(2)
    async def _ask(self, f, *args, timeout_ms=None):
        if self._conn_handle is None:
            raise DeviceDisconnectedError
        self._done = False
        self._found = []
        self._status = 0
        f(self._conn_handle, *args)
        await self._wait(timeout_ms)
        return self._found
    async def exchange_mtu(self, mtu=None, timeout_ms=1000):
        if mtu:
            _B.config(mtu=mtu)
        await self._ask(_B.gattc_exchange_mtu, timeout_ms=timeout_ms)
        return self.mtu
    async def service(self, uuid, timeout_ms=2000):
        found = None
        async for one in self.services(uuid, timeout_ms):
            if not found and one.uuid == uuid:
                found = one
        return found
    def services(self, uuid=None, timeout_ms=2000):
        async def ask():
            found = await self._ask(_B.gattc_discover_services, *(() if uuid is None else (uuid,)), timeout_ms=timeout_ms)
            return [ClientService(self, one[0], one[1], bluetooth.UUID(one[2])) for one in found]
        return _Each(ask)
class DeviceTimeout:
    def __enter__(self):
        return self
    def __exit__(self, kind, error, trace):
        pass
class _Each:
    def __init__(self, ask):
        self._ask = ask
        self._list = None
    def __aiter__(self):
        return self
    async def __anext__(self):
        if self._list is None:
            self._list = await self._ask()
        if not self._list:
            raise StopAsyncIteration
        return self._list.pop(0)
class ClientService:
    def __init__(self, connection, start, end, uuid):
        self.connection = connection
        self._start = start
        self._end = end
        self.uuid = uuid
    def __str__(self):
        return "Service: {} {} {}".format(self._start, self._end, self.uuid)
    async def characteristic(self, uuid, timeout_ms=2000):
        found = None
        async for one in self.characteristics(uuid, timeout_ms):
            if not found and one.uuid == uuid:
                found = one
        return found
    def characteristics(self, uuid=None, timeout_ms=2000):
        async def ask():
            found = await self.connection._ask(_B.gattc_discover_characteristics, self._start, self._end, *(() if uuid is None else (uuid,)), timeout_ms=timeout_ms)
            return [ClientCharacteristic(self, one[0], one[1], one[2], one[3]) for one in found]
        return _Each(ask)
class ClientCharacteristic:
    def __init__(self, service, end, value, properties, uuid):
        self.service = service
        self.connection = service.connection
        self._end = end
        self._value_handle = value
        self.properties = properties
        self.uuid = uuid
    def __str__(self):
        return "Characteristic: {} {} {}".format(self._value_handle, self.properties, self.uuid)
    async def read(self, timeout_ms=1000):
        link = self.connection
        await link._ask(_B.gattc_read, self._value_handle, timeout_ms=timeout_ms)
        if link._status:
            raise GattError(link._status)
        return link._data
    async def write(self, data, response=None, timeout_ms=1000):
        link = self.connection
        if link._conn_handle is None:
            raise DeviceDisconnectedError
        if response is None:
            response = bool(self.properties & 8) and not self.properties & 4
        if not response:
            _B.gattc_write(link._conn_handle, self._value_handle, data, 0)
            return
        await link._ask(_B.gattc_write, self._value_handle, data, 1, timeout_ms=timeout_ms)
        if link._status:
            raise GattError(link._status)
    async def subscribe(self, notify=True, indicate=False):
        link = self.connection
        found = await link._ask(_B.gattc_discover_descriptors, self._value_handle, max(self._end, self._value_handle + 1), timeout_ms=2000)
        for one in found:
            if one[1] == bluetooth.UUID(0x2902):
                await link._ask(_B.gattc_write, one[0], bytes([notify * 1 + indicate * 2, 0]), 1, timeout_ms=1000)
                return
        raise ValueError("CCCD not found")
    async def _next(self, event, timeout_ms):
        end = _until(timeout_ms)
        link = self.connection
        while True:
            got = link._heard.get((event, self._value_handle))
            if got:
                return got.pop(0)
            if link._conn_handle is None:
                raise DeviceDisconnectedError
            if _late(end):
                raise asyncio.TimeoutError
            await asyncio.sleep_ms(2)
    async def notified(self, timeout_ms=None):
        return await self._next(18, timeout_ms)
    async def indicated(self, timeout_ms=None):
        return await self._next(19, timeout_ms)
class Service:
    def __init__(self, uuid):
        self.uuid = uuid
        self.characteristics = []
class Characteristic:
    def __init__(self, service, uuid, read=False, write=False, write_no_response=False, notify=False, indicate=False, initial=None, capture=False):
        service.characteristics.append(self)
        self.uuid = uuid
        self.descriptors = []
        self.flags = read * 2 | write_no_response * 4 | write * 8 | notify * 16 | indicate * 32
        self._value_handle = None
        self._initial = initial
        self._capture = capture
        self._written = []
    def _note(self, link):
        if self._capture:
            self._written.append((link, _B.gatts_read(self._value_handle)))
        else:
            self._written = [link]
    def _register(self, handle):
        self._value_handle = handle
        _chars[handle] = self
        if self._initial is not None:
            self.write(self._initial)
    def read(self):
        if self._value_handle is None:
            return self._initial or b""
        return _B.gatts_read(self._value_handle)
    def write(self, data, send_update=False):
        if self._value_handle is None:
            self._initial = data
        else:
            _B.gatts_write(self._value_handle, data, send_update)
    async def written(self, timeout_ms=None):
        end = _until(timeout_ms)
        while not self._written:
            if _late(end):
                raise asyncio.TimeoutError
            await asyncio.sleep_ms(2)
        return self._written.pop(0)
    def notify(self, connection, data=None):
        if not self.flags & 16:
            raise ValueError("Not supported")
        _B.gatts_notify(connection._conn_handle, self._value_handle, data)
    async def indicate(self, connection, data=None, timeout_ms=1000):
        if not self.flags & 32:
            raise ValueError("Not supported")
        await connection._ask(_B.gatts_indicate, self._value_handle, data, timeout_ms=timeout_ms)
        if connection._status:
            raise GattError(connection._status)
class BufferedCharacteristic(Characteristic):
    def __init__(self, *args, max_len=20, append=False, **kw):
        super().__init__(*args, **kw)
        self._most = max_len
        self._append = append
    def _register(self, handle):
        super()._register(handle)
        _B.gatts_set_buffer(handle, self._most, self._append)
class Descriptor(Characteristic):
    def __init__(self, characteristic, uuid, read=False, write=False, initial=None):
        characteristic.descriptors.append(self)
        self.uuid = uuid
        self.flags = read * 2 | write * 8
        self._value_handle = None
        self._initial = initial
        self._capture = False
        self._written = []
def register_services(*services):
    ensure_active()
    _chars.clear()
    handles = _B.gatts_register_services(tuple((one.uuid, tuple((c.uuid, c.flags, tuple((d.uuid, d.flags) for d in c.descriptors)) if c.descriptors else (c.uuid, c.flags) for c in one.characteristics)) for one in services))
    for one, list_ in zip(services, handles):
        k = 0
        for c in one.characteristics:
            c._register(list_[k])
            k += 1
            for d in c.descriptors:
                d._register(list_[k])
                k += 1
def _field(kind, value):
    return bytes([len(value) + 1, kind]) + value
async def advertise(interval_us, adv_data=None, resp_data=None, connectable=True, limited_disc=False, br_edr=False, name=None, services=None, appearance=0, manufacturer=None, timeout_ms=None):
    ensure_active()
    if not adv_data and not resp_data:
        parts = [_field(1, bytes([(1 if limited_disc else 2) + (0x18 if br_edr else 4)]))]
        for one in services or ():
            b = bytes(one)
            parts.append(_field({2: 3, 4: 5, 16: 7}[len(b)], b))
        if name:
            parts.append(_field(9, name.encode()))
        if appearance:
            parts.append(_field(0x19, bytes([appearance & 255, appearance >> 8])))
        if manufacturer:
            parts.append(_field(0xFF, bytes([manufacturer[0] & 255, manufacturer[0] >> 8]) + manufacturer[1]))
        adv_data = resp_data = b""
        for one in parts:
            if len(adv_data) + len(one) <= 31:
                adv_data += one
            elif len(resp_data) + len(one) <= 31:
                resp_data += one
            else:
                raise ValueError("Advertising payload too long")
    _came.clear()
    _B.gap_advertise(interval_us, adv_data=adv_data, resp_data=resp_data, connectable=connectable)
    end = _until(timeout_ms)
    try:
        while not _came:
            if _late(end):
                raise asyncio.TimeoutError
            await asyncio.sleep_ms(5)
    finally:
        _B.gap_advertise(None)
    handle, kind, addr = _came.pop(0)
    device = Device(kind, addr)
    device._joined(handle)
    return device._connection
class ScanResult:
    def __init__(self, device):
        self.device = device
        self.adv_data = b""
        self.resp_data = b""
        self.rssi = None
        self.connectable = False
    def __str__(self):
        return "Scan result: {} {}".format(self.device, self.rssi)
    def _fields(self, *kinds):
        for data in (self.adv_data, self.resp_data):
            i = 0
            while i + 1 < len(data) and data[i]:
                if data[i + 1] in kinds:
                    yield data[i + 1], data[i + 2:i + 1 + data[i]]
                i += 1 + data[i]
    def name(self):
        for kind, data in self._fields(9, 8):
            return str(data, "utf-8")
        return None
    def services(self):
        for kind, data in self._fields(2, 3, 4, 5, 6, 7):
            step = 2 if kind < 4 else 4 if kind < 6 else 16
            for i in range(0, len(data), step):
                b = data[i:i + step]
                yield bluetooth.UUID(b[0] | b[1] << 8 if step == 2 else b)
    def manufacturer(self, filter=None):
        for kind, data in self._fields(0xFF):
            number = data[0] | data[1] << 8
            if filter is None or filter == number:
                yield number, data[2:]
class scan:
    def __init__(self, duration_ms, interval_us=None, window_us=None, active=False):
        self._ms = duration_ms
        self._how = (interval_us or 1280000, window_us or 11250, active)
        self._new = []
        self._seen = {}
        self._over = False
    def _add(self, kind, addr, how, rssi, data):
        one = self._seen.get((kind, addr))
        if not one:
            one = self._seen[(kind, addr)] = ScanResult(Device(kind, addr))
        fresh = one.rssi is None
        one.rssi = rssi
        if how == 4:
            fresh = fresh or one.resp_data != data
            one.resp_data = data
        else:
            fresh = fresh or one.adv_data != data
            one.adv_data = data
            one.connectable = how < 2
        if fresh and one not in self._new:
            self._new.append(one)
    async def __aenter__(self):
        ensure_active()
        _scan[0] = self
        _B.gap_scan(self._ms, *self._how)
        return self
    async def __aexit__(self, kind, error, trace):
        await self.cancel()
    def __aiter__(self):
        return self
    async def __anext__(self):
        while not self._new:
            if self._over:
                raise StopAsyncIteration
            await asyncio.sleep_ms(5)
        return self._new.pop(0)
    async def cancel(self):
        if not self._over:
            _B.gap_scan(None)
            while not self._over:
                await asyncio.sleep_ms(1)
        _scan[0] = None
ADDR_PUBLIC = 0
ADDR_RANDOM = 1
`;
