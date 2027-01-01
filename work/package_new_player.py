"""将「听彩」高品质智能音乐播放器封装为绿色便携包。"""
import io
import os
import shutil
import struct
import sys
import zipfile
from PIL import Image

ROOT = r'C:\Users\Administrator\WorkBuddy\2026-12-22-08-30-57'
SRC = os.path.join(ROOT, 'new_player')
ELECTRON_DIST = os.path.join(SRC, 'node_modules', 'electron', 'dist')
PNG_DIR = os.path.join(ROOT, 'work', 'tingcai_brand_pack', '各尺寸PNG')
DIST = os.path.join(ROOT, 'dist', 'yunx_new')
APP_DIR = os.path.join(DIST, 'resources', 'app')
ZIP_PATH = os.path.join(ROOT, '听彩_星虹夜色版_v1.2.1.zip')

sys.path.insert(0, os.path.join(ROOT, 'work'))
from icon_patch import pe_layout, walk_entries

FORMATS = ['MP3', 'FLAC', 'WAV', 'APE', 'M4A', 'AAC', 'OGG', 'WMA']


def make_dib_electron(size, target_len):
    """生成 electron.exe 的 32bpp DIB：40字节头 + BGRA XOR + 1字节/像素 AND 遮罩。"""
    im = Image.open(os.path.join(PNG_DIR, 'icon_%d.png' % size)).convert('RGBA')
    if im.size != (size, size):
        im = im.resize((size, size), Image.LANCZOS)
    w, h = im.size
    xor_len = w * h * 4
    and_len = w * h
    assert 40 + xor_len + and_len == target_len, (size, target_len, 40 + xor_len + and_len)
    px = im.load()
    xor = bytearray()
    for y in range(h - 1, -1, -1):
        for x in range(w):
            r, g, b, a = px[x, y]
            xor.extend((b, g, r, a))
    and_mask = bytearray(and_len)
    for y in range(h - 1, -1, -1):
        for x in range(w):
            and_mask[(h - 1 - y) * w + x] = 1 if px[x, y][3] < 128 else 0
    hdr = struct.pack('<IiiHHIIiiII', 40, w, h * 2, 1, 32, 0, xor_len, 0, 0, 0, 0)
    return hdr + bytes(xor) + bytes(and_mask)


def make_png256(target_len):
    raw = open(os.path.join(PNG_DIR, 'icon_256.png'), 'rb').read()
    if len(raw) > target_len:
        im = Image.open(os.path.join(PNG_DIR, 'icon_256.png')).convert('RGBA')
        for colors in (128, 96, 64, 48, 32):
            q = im.quantize(colors=colors, method=Image.Quantize.FASTOCTREE,
                            dither=Image.Dither.FLOYDSTEINBERG)
            buf = io.BytesIO()
            q.save(buf, format='PNG', optimize=True)
            raw = buf.getvalue()
            if len(raw) <= target_len:
                break
    assert len(raw) <= target_len, (len(raw), target_len)
    return raw + b'\x00' * (target_len - len(raw))


def patch_version_info(d, base, r2o):
    """等长替换 VS_VERSION_INFO StringFileInfo 字段。"""
    replacements = {
        'CompanyName': '云谷子',
        'FileDescription': '听彩',
        'InternalName': '听彩.exe',
        'LegalCopyright': 'Copyright (C) 云谷大叔. All rights reserved.',
        'OriginalFilename': '听彩.exe',
        'ProductName': '听彩',
        'FileVersion': '1.2.1.0',
        'ProductVersion': '1.2.1.0',
    }
    count = 0
    for path, _data, de, drva, dsz in walk_entries(d, base, base):
        if not path or path[0] != 16:
            continue
        off = r2o(drva)
        blob = d[off:off + dsz]
        for key, val in replacements.items():
            kb = (key + '\x00').encode('utf-16le')
            p = blob.find(kb)
            if p < 0:
                continue
            # wValueLength (uint16) 位于字段起始前 4 字节，value 按 4 字节对齐
            field_start = p - 4 - (p % 4)
            if field_start < 0 or field_start + 6 > len(blob):
                continue
            wlen, vallen, wtype = struct.unpack_from('<HHH', blob, field_start)
            if wtype != 1 or vallen == 0 or vallen > 200:
                continue
            vstart = p + len(kb)
            vstart += (4 - (vstart % 4)) % 4
            vend = vstart + vallen * 2
            if vend > len(blob):
                continue
            nb = val.encode('utf-16le')
            if len(nb) > vallen * 2:
                continue
            nb = nb + b'\x00' * (vallen * 2 - len(nb))
            d[off + vstart:off + vend] = nb
            count += 1
    return count


def build_exe():
    src = os.path.join(ELECTRON_DIST, 'electron.exe')
    d = bytearray(open(src, 'rb').read())
    base, r2o = pe_layout(d)
    icons = []
    for path, _data, de, drva, dsz in walk_entries(d, base, base):
        if not path or path[0] != 3:
            continue
        off = r2o(drva)
        chunk = bytes(d[off:off + dsz])
        rid = path[-1]
        if chunk.startswith(b'\x89PNG'):
            nd = make_png256(dsz)
            icons.append((rid, 'PNG256', dsz))
        elif chunk[:4] == b'\x28\x00\x00\x00':
            w, h = struct.unpack_from('<ii', chunk, 4)
            size = w
            if h != size * 2 or size not in (16, 32, 48):
                continue
            nd = make_dib_electron(size, dsz)
            icons.append((rid, 'DIB%d' % size, dsz))
        else:
            continue
        assert len(nd) == dsz
        d[off:off + dsz] = nd
    vc = patch_version_info(d, base, r2o)
    out = os.path.join(DIST, '听彩.exe')
    open(out, 'wb').write(bytes(d))
    print('EXE patched: %d icons, %d version fields, %d bytes' % (len(icons), vc, len(d)))


def prepare_app():
    if os.path.exists(DIST):
        shutil.rmtree(DIST)
    os.makedirs(DIST, exist_ok=True)
    # Electron 运行时
    for name in os.listdir(ELECTRON_DIST):
        if name in ('electron.exe', 'LICENSES.chromium.html'):
            continue
        s = os.path.join(ELECTRON_DIST, name)
        t = os.path.join(DIST, name)
        if os.path.isdir(s):
            shutil.copytree(s, t)
        else:
            shutil.copy2(s, t)
    os.makedirs(APP_DIR, exist_ok=True)
    # 应用代码
    for name in ('main.js', 'preload.js', 'package.json', 'file_assoc.vbs', 'src', 'assets', 'icons', 'bin'):
        s = os.path.join(SRC, name)
        t = os.path.join(APP_DIR, name)
        if os.path.isdir(s):
            shutil.copytree(s, t)
        else:
            shutil.copy2(s, t)
    # 仅复制运行依赖（排除 electron 与 @electron）
    nm_dst = os.path.join(APP_DIR, 'node_modules')
    os.makedirs(nm_dst, exist_ok=True)
    for name in os.listdir(os.path.join(SRC, 'node_modules')):
        if name in ('electron', '@electron', '@types'):
            continue
        s = os.path.join(SRC, 'node_modules', name)
        t = os.path.join(nm_dst, name)
        if os.path.isdir(s):
            shutil.copytree(s, t)
        else:
            shutil.copy2(s, t)
    # 8 种格式 ICO 与 .ico 总入口，放在发行目录顶层给资源管理器使用
    shutil.copytree(os.path.join(SRC, 'icons'), os.path.join(DIST, 'icons'))
    build_exe()


def write_assoc_vbs():
    lines = [
        "' 听彩 · 当前用户音频格式关联助手",
        "' 双击 = 关联全部格式；命令行 cscript file_assoc.vbs unset = 取消关联",
        "Option Explicit",
        "On Error Resume Next",
        "Dim fso, sh, appDir, exePath, action, formats, ext, eProg, icoPath, key, k",
        "Set fso = CreateObject(\"Scripting.FileSystemObject\")",
        "Set sh = CreateObject(\"WScript.Shell\")",
        "appDir = fso.GetParentFolderName(WScript.ScriptFullName)",
        "exePath = fso.BuildPath(appDir, \"听彩.exe\")",
        "action = \"set\"",
        "If WScript.Arguments.Count > 0 Then action = LCase(WScript.Arguments(0))",
        "If WScript.Arguments.Count > 2 And Len(WScript.Arguments(2)) > 0 Then exePath = WScript.Arguments(2)",
        "If Not fso.FileExists(exePath) Then",
        "    WScript.Echo \"未找到 听彩.exe\"",
        "    WScript.Quit 1",
        "End If",
        "formats = Array(" + ", ".join('"%s"' % f for f in FORMATS) + ")",
        "For Each ext In formats",
        "    eProg = \"tingcai.\" & LCase(ext)",
        "    key = \"HKCU\\Software\\Classes\\\" & eProg & \"\\\"",
        "    If action = \"unset\" Then",
        "        sh.RegDelete \"HKCU\\Software\\Classes\\.\" & LCase(ext) & \"\\OpenWithProgids\\\" & eProg",
        "        sh.RegDelete \"HKCU\\Software\\Classes\\.\" & LCase(ext) & \"\\OpenWithProgids\\\"",
        "        sh.RegDelete key & \"shell\\open\\command\\\"",
        "        sh.RegDelete key & \"shell\\open\\\"",
        "        sh.RegDelete key & \"DefaultIcon\\\"",
        "        sh.RegDelete key",
        "        sh.RegDelete \"HKCU\\Software\\Classes\\.\" & LCase(ext) & \"\\\"",
        "    Else",
        "        icoPath = fso.BuildPath(appDir, \"icons\\听彩_\" & ext & \".ico\")",
        "        sh.RegWrite key, \"听彩 \" & ext & \" 音频\", \"REG_SZ\"",
        "        sh.RegWrite key & \"DefaultIcon\\\", icoPath & \",0\", \"REG_SZ\"",
        "        sh.RegWrite key & \"shell\\open\\command\\\", \"\"\"\" & exePath & \"\"\" \"\"%1\"\"\", \"REG_SZ\"",
        "        sh.RegWrite \"HKCU\\Software\\Classes\\.\" & LCase(ext) & \"\\\", eProg, \"REG_SZ\"",
        "    End If",
        "Next",
        "If action = \"unset\" Then",
        "    WScript.Echo \"已取消听彩文件关联\"",
        "Else",
        "    WScript.Echo \"已关联 \" & UBound(formats) + 1 & \" 种音频格式\"",
        "End If",
    ]
    txt = '\r\n'.join(lines) + '\r\n'
    open(os.path.join(DIST, 'file_assoc.vbs'), 'wb').write(b'\xff\xfe' + txt.encode('utf-16le'))


def write_readme():
    txt = """听彩 · 高品质本地音乐播放器 v1.2.1（星曜黑）
我听见了旋律的色彩
作者：云谷大叔    发行者：云谷子
================================================

一、启动
双击「听彩.exe」即可运行，无需安装、无需账号、不依赖任何停服服务。
默认隐藏原生菜单栏（File / Edit / View / Window / Help），并去掉 Windows 原生白色标题栏，
顶栏与界面同色且可拖动窗口，按钮区不受影响。
数据保存在 %APPDATA%\\听彩\\tingcai（曲库目录、标签、音效、歌词与封面缓存），
首次启动会自动迁移旧版曲库、标签、歌词与封面缓存；彻底卸载只需删除本文件夹及该数据目录。

二、核心能力
1. 歌词自动关联与同步：播放歌曲时自动读取音频内嵌歌词与本地缓存，缺失时并行检索
   酷狗、开放曲库、网易云音乐与 QQ 音乐，按歌名/歌手/专辑/时长/歌词质量多因子评分，
   自动选出最佳结果并即时同步滚屏、持久化为 .lrc。可在歌词区点「重新匹配歌词」跳过缓存强制重检，
   也可在「搜索」弹窗中手动选择、导入 .lrc 或粘贴歌词，保存后立即同步到歌词面板。
2. 颜色心情 × 频谱光效：为歌曲添加颜色标签后，播放频谱自动切换为对应方案——
   明快「明快跃动」、宁静「静谧柔波」、温暖「暖阳余晖」、忧郁「深蓝雨幕」、
   激昂「炽烈节拍」、空灵「紫雾星尘」；无标签时按皮肤默认光效，打标即时生效。
3. 本地曲库与目录自动分配：顶栏「＋ 添加目录」添加根目录后自动扫描并分配文件夹与歌手；
   侧栏「文件夹」默认折叠，可逐级展开多级子目录与曲目数，支持移除、点击筛选、一键全部收起与
   「刷新」重新扫描（外部新增/删除歌曲后点刷新即可同步目录树与列表）；
   内容区「导入单曲」可追加文件。自动读取标签、时长、封面与编码参数。
4. 全部专辑 / 歌手：卡片展示缩略图与曲目数，点击进入详情并「播放全部」。封面按
   「音频内嵌封面 → 同目录封面图片 → 联网智能关联并缓存」优先级抓取，自动检索网易云音乐 /
   QQ 音乐按标题与歌手相似度排序；点歌词区「重新匹配封面」可强制重新检索当前视图的
   专辑/歌手封面，并提示新增 / 更新 / 未匹配数量。
5. 原版黑胶歌词区与展开面板：真实黑胶唱片、银色唱针与圆形主 Logo 徽章；播放时唱片
   与中心徽章同步匀速旋转、唱针自动落针，暂停时定格并抬针；歌词随播放进度自动高亮
   平滑滚屏。点击歌词区左侧「‹」可展开平铺主界面，再点「›」或按 Esc 收起。
6. 播放模式：列表循环 / 单曲循环 / 顺序播放 / 随机播放，自动记忆。
7. 品质检测：扫描编码格式、采样率、位深、码率，并对无损曲目做 16k–20kHz 高频截止
   频谱分析，列出「疑似假无损」清单，支持筛选、播放与打开所在目录，结果自动缓存。
8. 31 段均衡器 + 23 个平铺音效：每个音效独立线稿图示，无下拉轴，含均衡预设与前置增益。
9. 音乐标签与折叠收纳：侧栏「颜色心情」「音乐类型」默认折叠，点击分组标题展开；
   心情单选、类型多选/自定义，支持筛选与批量打标。音效中心、标签管理、
   文件关联、CPU 独占、检查更新以及作者/版本号统一收进顶栏「⚙ 更多设置」，侧栏不再保留「工具」分组。
10. 星曜黑单套品牌 UI：深黑微紫底色与柔和渐变层次、彩虹手写标语「我听见了旋律的色彩」、
    彩虹顶栏细线与高亮歌词；无颜色标签时频谱呈彩虹律动，打标后切换为对应心情方案。
    侧栏分隔条、内容区、列表与弹窗统一采用同一套黑色质感，不再提供多皮肤切换。
11. 音频格式关联：顶栏「⚙ 更多设置 → 文件关联」可一键关联 / 取消 MP3/FLAC/WAV/APE/
    M4A/AAC/OGG/WMA 共 8 种格式并启用专属星虹图标（仅写当前用户注册表）；也可双击
    file_assoc.vbs 关联，命令行运行 cscript file_assoc.vbs unset 取消关联。
12. 治愈系短句：顶栏「⚙ 更多设置」底部显示作者「云谷大叔」与版本号，顶栏随机缓慢轮换
    治愈系短句；主界面与歌词区不再出现浮动文案，保持画面干净。
13. DTS 与非常规编码兼容：自动识别伪装成 PCM WAV 头的 DTS 6.1 等压缩码流，首次播放时
    通过内置解码组件转为立体声 PCM 并缓存到 %APPDATA%\\听彩\\tingcai\\transcode，避免杂音；
    解码组件按需解压到 %APPDATA%\\听彩\\tingcai\\bin，不改动原始音频文件。
14. GitHub 更新：顶栏「⚙ 更多设置 → 检查更新」连接 GitHub Releases，可查看版本说明并
    一键下载、替换重启；也可直接打开 GitHub 发布页手动下载。
15. CUE 整轨分曲：自动识别目录中的 .cue 文件（兼容 UTF-8 / GBK 编码），按 INDEX 时间
    展开为独立曲目列表，播放、进度拖动与歌词同步均按单曲时间段进行，不再只显示整轨文件。
16. CUE 单曲独立选择：每首分曲独立播放、高亮、上一首/下一首、最近播放与标签/歌词；
    行首复选框可单独勾选任意分曲用于「批量打标」（表头可全选），未勾选时仍作用于全部列表。
17. 多级文件夹树：侧栏「文件夹」与「全部歌曲」同级高亮，支持逐级展开至少 5 层目录，
    点击目录行即可展开/收起，「全部收起」一键收纳；侧栏默认加宽并可拖动右侧分隔条调整宽度（双击复原）。
18. CPU 独占（低延迟播放）：复刻酷狗 HiFi 的 CPU 独占，顶栏「⚙ 更多设置」勾选「CPU 独占」后，
    将播放进程设为高优先级、独占除 CPU0 外的核心亲和，并禁止后台降频节流，减少高负载下爆音/卡顿；
    关闭即恢复默认，设置自动记忆。播放 / 上一首 / 下一首按钮同步加大并增加立体质感，
    中央播放键采用星虹主 Logo 圆形徽章，切歌按钮改为统一线稿图标。

三、技术说明
本版为完全重写的 Electron 33 + Web Audio 架构，不再依赖原酷狗内核与任何在线服务账号。
歌词与封面联网检索为可选增强能力，离线播放、标签、音效、歌词导入与同步均可完整使用。
本版已彻底移除第三方大模型接口与相关配置入口，专注本地曲库的播放、分曲、标签与封面体验。
窗口标题固定为「听彩 · 我听见了旋律的色彩」，不会被歌曲元数据改写。
版本记录与迭代历史见 GitHub 仓库 CHANGELOG.md。
"""
    open(os.path.join(DIST, '使用说明.txt'), 'wb').write(txt.encode('utf-8'))


def make_zip():
    with zipfile.ZipFile(ZIP_PATH, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for root, dirs, files in os.walk(DIST):
            dirs.sort()
            files.sort()
            for f in files:
                p = os.path.join(root, f)
                rel = '听彩/' + os.path.relpath(p, DIST).replace('\\', '/')
                z.write(p, rel)
    with zipfile.ZipFile(ZIP_PATH) as z:
        bad = z.testzip()
        assert bad is None, bad
        n = len(z.namelist())
    print('ZIP OK:', ZIP_PATH, n, 'files', os.path.getsize(ZIP_PATH), 'bytes')


if __name__ == '__main__':
    prepare_app()
    write_assoc_vbs()
    write_readme()
    make_zip()
