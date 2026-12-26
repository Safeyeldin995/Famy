#!/usr/bin/env python3
"""Exit 0 when a simulator screenshot looks blank (one flat colour), else 1. Exit 2 on read errors."""
import struct
import sys
import zlib


def _blank(pixels: list[bytes], min_samples: int = 16) -> bool:
    if len(pixels) < min_samples:
        return False
    return len(set(pixels)) < 2


def main() -> int:
    path = sys.argv[1]
    try:
        with open(path, "rb") as f:
            if f.read(8) != b"\x89PNG\r\n\x1a\n":
                return 2
            idat = b""
            width = height = None
            color_type = None
            while True:
                header = f.read(8)
                if len(header) < 8:
                    break
                length = struct.unpack(">I", header[:4])[0]
                ctype = header[4:8]
                data = f.read(length)
                f.read(4)
                if ctype == b"IHDR":
                    width, height = struct.unpack(">II", data[:8])
                    color_type = data[9]
                elif ctype == b"IDAT":
                    idat += data
                elif ctype == b"IEND":
                    break
        if not width or not height or not idat or color_type not in (2, 6):
            return 2
        bpp = 3 if color_type == 2 else 4
        raw = zlib.decompress(idat)
        stride = 1 + width * bpp
        pixels: list[bytes] = []
        offset = 0
        for row in range(height):
            if offset >= len(raw):
                break
            offset += 1  # filter byte
            row_data = raw[offset : offset + width * bpp]
            offset += width * bpp
            step = bpp * 4
            for j in range(0, len(row_data), step):
                pixels.append(bytes(row_data[j : j + 3]))
            if len(pixels) >= 256:
                break
        return 0 if _blank(pixels) else 1
    except (OSError, zlib.error, struct.error):
        return 2


if __name__ == "__main__":
    sys.exit(main())