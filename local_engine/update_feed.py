"""Read only the private SwingLens release feed, with bounded, authenticated downloads."""
import http.client
import json
import time
from urllib.parse import urlsplit

from release_verify import signed_metadata, version_tuple
from update_slots import META, SIG, APP

API = "api.github.com"
REPO = "skmastan9999-3245/SwingLens"
PREFIX = "/repos/" + REPO + "/releases/"
STORAGE = {"release-assets.githubusercontent.com", "objects.githubusercontent.com"}
SERVICE = "SwingLens release downloads"


class ReleaseHTTPError(OSError):
    def __init__(self, status):
        self.status = int(status)
        super().__init__(f"Release HTTP {self.status}")


def github_get(endpoint, limit, token, binary=False):
    host, target = API, PREFIX + endpoint
    headers = {"User-Agent": "SwingLens-Windows", "Authorization": "Bearer " + token,
               "Accept": "application/octet-stream" if binary else "application/vnd.github+json"}
    deadline = time.monotonic() + 90
    for hop in range(2):
        conn = http.client.HTTPSConnection(host, timeout=15)
        try:
            conn.request("GET", target, headers=headers)
            response = conn.getresponse()
            if response.status == 302 and binary and not hop:
                url = urlsplit(response.getheader("Location") or "")
                if (url.scheme != "https" or url.netloc not in STORAGE or url.fragment
                        or not url.path.startswith("/")):
                    raise ValueError("Unexpected asset redirect")
                host = url.netloc
                target = url.path + ("?" + url.query if url.query else "")
                headers = {"User-Agent": "SwingLens-Windows"}
                continue
            if response.status != 200:
                raise ReleaseHTTPError(response.status)
            if int(response.getheader("Content-Length", "0")) > limit:
                raise ValueError("Response too large")
            out = bytearray()
            while time.monotonic() < deadline:
                part = response.read1(min(65536, limit + 1 - len(out)))
                if not part:
                    return bytes(out)
                out.extend(part)
                if len(out) > limit:
                    raise ValueError("Response over limit")
            raise TimeoutError("Release timeout")
        finally:
            conn.close()
    raise ValueError("Redirect limit")


def download(work, key, floor, token, request=github_get):
    if not token:
        raise ValueError("Release access not configured")
    release = json.loads(request("latest", 512000, token))
    if release.get("draft") is not False or release.get("prerelease") is not False:
        raise ValueError("Expected stable release")
    tag = release["tag_name"]
    if not tag.startswith("runner-v"):
        raise ValueError("Unexpected release tag")
    version = tag.removeprefix("runner-v")
    if version_tuple(version) <= version_tuple(floor):
        return None
    assets = release["assets"]

    def fetch(name, limit):
        asset, = [a for a in assets if a["name"] == name]
        if (type(asset["id"]) is not int or asset["id"] <= 0
                or type(asset["size"]) is not int or not 0 < asset["size"] <= limit):
            raise ValueError("Invalid release asset")
        content = request("assets/" + str(asset["id"]), limit, token, True)
        if len(content) != asset["size"]:
            raise ValueError("Truncated release asset")
        (work / name).write_bytes(content)
        return content

    info = signed_metadata(fetch(META, 65536), fetch(SIG, 64), key)
    if info["version"] != version:
        raise ValueError("Manifest and release disagree")
    fetch(APP, info["size"])
    return version
