# 生成 FakeFinger 图标（纯 Python 标准库，无第三方依赖）
# 用法：python tools/make_icons.py
import math, os, struct, zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "icons")
os.makedirs(OUT, exist_ok=True)


def lerp(a, b, t):
    return a + (b - a) * t


def write_png(path, w, h, rgba):
    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        c += struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        return c

    raw = bytearray()
    stride = w * 4
    for y in range(h):
        raw.append(0)
        raw.extend(rgba[y * stride:(y + 1) * stride])
    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 9))
    png += chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def render(size):
    buf = bytearray(size * size * 4)
    r = size / 2.0
    corner = size * 0.24
    # fingerprint 弧线：一组嵌套的「拱形」纹路（0.06π ~ 0.94π 的上半椭圆弧）
    PI = math.pi
    arcs = []
    for k in range(5):
        rx = 0.35 - 0.066 * k
        ry = 0.40 - 0.072 * k
        arcs.append((0.50, 0.72, rx, ry, -0.94 * PI, -0.06 * PI))
    for y in range(size):
        for x in range(size):
            i = (y * size + x) * 4
            # 圆角矩形裁剪
            dx = max(corner - x, 0) + max(x - (size - corner), 0)
            dy = max(corner - y, 0) + max(y - (size - corner), 0)
            inside = (dx * dx + dy * dy) <= corner * corner
            if not inside:
                continue
            # 背景渐变（靛蓝 -> 紫色）
            tx = x / (size - 1)
            ty = y / (size - 1)
            t = min(1.0, max(0.0, 0.35 * tx + 0.65 * ty))
            R = int(lerp(59, 124, t))
            G = int(lerp(91, 58, t))
            B = int(lerp(246, 237, t))
            alpha = 255

            # 指纹纹路（抗锯齿：到椭圆弧的距离）
            u = (x + 0.5) / size
            v = (y + 0.5) / size
            line_w = max(1.15 / size, 0.021)
            min_d = 1e9
            for (cx, cy, rx, ry, a0, a1) in arcs:
                # 用椭圆近似参数：角度 & 归一化半径
                ex = (u - cx) / rx
                ey = (v - cy) / ry
                ang = math.atan2(ey, ex)
                if ang < a0 or ang > a1:
                    # 检查端点距离，保证弧线末端圆润
                    for aa in (a0, a1):
                        px = cx + rx * math.cos(aa)
                        py = cy + ry * math.sin(aa)
                        d = math.hypot((u - px) / rx, (v - py) / ry) * rx
                        if d < min_d:
                            min_d = d
                    continue
                d = abs(math.hypot(ex, ey) - 1.0) * min(rx, ry)
                if d < min_d:
                    min_d = d
            if min_d < line_w:
                k = max(0.0, min(1.0, (line_w - min_d) / (line_w * 0.45)))
                R = int(lerp(R, 255, k))
                G = int(lerp(G, 255, k))
                B = int(lerp(B, 255, k))
            buf[i] = R
            buf[i + 1] = G
            buf[i + 2] = B
            buf[i + 3] = alpha
    return buf


for s in (16, 32, 48, 128):
    write_png(os.path.join(OUT, f"icon{s}.png"), s, s, render(s))
    print("icon", s)