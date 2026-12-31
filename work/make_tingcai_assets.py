"""根据「听彩_品牌标识包」生成应用素材与 8 种音频格式 ICO。"""
import io
import struct
import os
import shutil
from PIL import Image, ImageDraw, ImageFont

ROOT = r'C:\Users\Administrator\WorkBuddy\2026-12-22-08-30-57'
PACK = os.path.join(ROOT, 'work', 'tingcai_brand_pack')
PNG = os.path.join(PACK, '各尺寸PNG')
APP = os.path.join(ROOT, 'new_player', 'assets')
ICONS = os.path.join(ROOT, 'new_player', 'icons')
FORMATS = ['MP3', 'FLAC', 'WAV', 'APE', 'M4A', 'AAC', 'OGG', 'WMA']
FONT = r'C:\Windows\Fonts\msyhbd.ttc'


def rounded(im, radius):
    mask = Image.new('L', im.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, im.width - 1, im.height - 1), radius=radius, fill=255)
    out = im.copy()
    out.putalpha(mask)
    return out


def make_slogan():
    im = Image.open(os.path.join(PACK, 'slogan手写渐变_透明底.png')).convert('RGBA')
    h = 40
    w = round(im.width * h / im.height)
    im = im.resize((w, h), Image.LANCZOS)
    im.save(os.path.join(APP, 'logo.png'))
    print('logo.png', im.size)


def make_vinyl_cloud():
    """黑胶中心彩虹光环（与品牌彩虹呼应）。"""
    s = 128
    im = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    colors = [(255, 96, 109), (255, 178, 76), (255, 226, 102), (92, 214, 150),
              (78, 198, 236), (118, 132, 245), (186, 116, 240)]
    for i, c in enumerate(colors):
        pad = 26 + i * 4
        a = 155 - i * 10
        d.arc((pad, pad, s - pad, s - pad), start=185, end=355, fill=c + (a,), width=5)
    # 中心柔光
    glow = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for r in range(42, 0, -2):
        t = 1 - r / 42
        gd.ellipse((s / 2 - r, s / 2 - r, s / 2 + r, s / 2 + r),
                   fill=(150, 190, 255, int(38 * t)))
    im = Image.alpha_composite(glow, im)
    im.save(os.path.join(APP, 'lrc_cloud.png'))
    print('lrc_cloud.png', im.size)


def make_format_icon(fmt, size):
    """深紫星夜文档卡 + 内嵌听彩图标 + 彩虹胶囊格式标签。"""
    im = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    s = size
    fold = int(s * 0.22)
    left, top, right, bot = int(s * 0.16), int(s * 0.06), int(s * 0.84), int(s * 0.94)
    # 文档轮廓（右上折角）
    pts = [(left, top), (right - fold, top), (right, top + fold), (right, bot), (left, bot)]
    d.polygon(pts, fill=(28, 23, 52, 255), outline=(142, 126, 214, 255))
    d.line(pts + [pts[0]], fill=(142, 126, 214, 255), width=max(1, s // 128))
    d.polygon([(right - fold, top), (right - fold, top + fold), (right, top + fold)], fill=(58, 48, 104, 255))
    # 内嵌应用图标
    ico = Image.open(os.path.join(PACK, '各尺寸PNG', 'icon_%d.png' % (128 if size >= 128 else (64 if size >= 64 else 32)))).convert('RGBA')
    iw = int(s * 0.46)
    ico = ico.resize((iw, iw), Image.LANCZOS)
    ix = (s - iw) // 2
    iy = int(s * 0.20)
    im.alpha_composite(ico, (ix, iy))
    # 底部彩虹胶囊标签
    py0, py1 = int(s * 0.69), int(s * 0.87)
    px0, px1 = int(s * 0.22), int(s * 0.78)
    d.rounded_rectangle((px0, py0, px1, py1), radius=int(s * 0.06),
                        fill=(46, 37, 86, 255), outline=(168, 148, 238, 255), width=max(1, s // 128))
    if size >= 32:
        fs = max(9, int(s * (0.105 if len(fmt) <= 3 else 0.085)))
        f = ImageFont.truetype(FONT, fs)
        bb = d.textbbox((0, 0), fmt, font=f)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        d.text(((s - tw) / 2 - bb[0], (py0 + py1 - th) / 2 - bb[1]), fmt, font=f, fill=(245, 243, 255, 255))
    return im


def main():
    os.makedirs(APP, exist_ok=True)
    os.makedirs(ICONS, exist_ok=True)
    shutil.copyfile(os.path.join(PACK, '各尺寸PNG', 'icon_32.png'), os.path.join(APP, 'app_32.png'))
    shutil.copyfile(os.path.join(PACK, '应用图标_ICO', '听彩_应用图标.ico'), os.path.join(ICONS, 'app.ico'))
    make_slogan()
    make_vinyl_cloud()
    sizes = [16, 24, 32, 48, 64, 128]
    for fmt in FORMATS:
        chunks = []
        for sz in sizes:
            buf = io.BytesIO()
            make_format_icon(fmt, sz).save(buf, format='PNG', optimize=True)
            chunks.append(buf.getvalue())
        # 手工组装多尺寸 PNG 压缩 ICO（Windows Vista+ / Electron 均支持）
        hdr = struct.pack('<HHH', 0, 1, len(chunks))
        off = 6 + 16 * len(chunks)
        entries = []
        for sz, data in zip(sizes, chunks):
            entries.append(struct.pack('<BBBBHHII', sz % 256, sz % 256, 0, 0, 1, 32, len(data), off))
            off += len(data)
        path = os.path.join(ICONS, '听彩_' + fmt + '.ico')
        with open(path, 'wb') as f:
            f.write(hdr + b''.join(entries) + b''.join(chunks))
    print('format icons:', len(FORMATS))


if __name__ == '__main__':
    main()
