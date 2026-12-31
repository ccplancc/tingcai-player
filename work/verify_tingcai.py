"""听彩 v1.0.0 端到端验证（CDP）。"""
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
from cdp import CDP

c = CDP()
out = {}


def ev(expr, await_promise=False):
    return c.eval(expr, await_promise=await_promise)


for _ in range(40):
    n = ev('window.YunxApp ? window.YunxApp.songs().length : 0')
    if n:
        break
    time.sleep(0.3)
out['songs'] = n

# 品牌与默认隐藏菜单栏
out['brand'] = ev("""(() => ({
  title: document.title,
  brand: document.querySelector('.brand-title') && document.querySelector('.brand-title').textContent,
  slogan: document.querySelector('.logo') && document.querySelector('.logo').getAttribute('title'),
  menuVisible: [...document.querySelectorAll('body > *')].some(e => /File|Edit|View|Window|Help/.test(e.textContent) && e.getBoundingClientRect().height < 30)
}))()""")

# 折叠分组（颜色心情 / 音乐类型 / 工具）
out['folds_initial'] = ev("""(() => ({
  mood: document.getElementById('moodNav').classList.contains('folded'),
  genre: document.getElementById('genreNav').classList.contains('folded'),
  tool: document.getElementById('toolNav').classList.contains('folded'),
  toolItems: [...document.querySelectorAll('#toolNav .side-item')].map(x => x.textContent.trim())
}))()""")
ev("document.getElementById('toolGroup').click()")
out['folds_tool_open'] = ev("document.getElementById('toolNav').classList.contains('folded')")
ev("document.getElementById('toolGroup').click()")

# 颜色标签联动频谱方案
song = ev('(() => { const s = window.YunxApp.songs()[0]; return {path:s.path, songName:s.songName, singerName:s.singerName}; })()')
out['spectrum_schemes'] = ev('Object.keys(window.YunxSpectrum.schemes)')
out['mood_default'] = ev('window.YunxSpectrum.moodName()')
ev("window.YunxTags.set(window.YunxApp.songs()[0], 'passion', [])")
out['mood_after_tag'] = ev('window.YunxSpectrum.moodName()')
ev("window.YunxTags.set(window.YunxApp.songs()[0], 'mystic', [])")
out['mood_mystic'] = ev('window.YunxSpectrum.moodName()')
# 播放并采样频谱颜色
ev("window.YunxApp.playSong(window.YunxApp.songs()[0])")
time.sleep(1.5)
out['spectrum_lit'] = ev("""(() => {
  const cv = document.getElementById('spectrumCanvas'), g = cv.getContext('2d');
  const d = g.getImageData(0, 0, cv.width, cv.height).data;
  let lit = 0, maxR = 0, maxB = 0;
  for (let i = 0; i < d.length; i += 4) { if (d[i+3] > 8) lit++; if (d[i] > maxR) maxR = d[i]; if (d[i+2] > maxB) maxB = d[i+2]; }
  return { lit, maxR, maxB, playing: !window.YunxAudio.engine.el.paused };
})()""")
c.screenshot(os.path.join(os.path.dirname(__file__), 'shot_tingcai_mystic.png'))
ev("window.YunxTags.set(window.YunxApp.songs()[0], '', [])")
out['mood_cleared'] = ev('window.YunxSpectrum.moodName()')

# AI 歌词自动关联
out['auto_lyrics'] = ev("window.yunx.lyricsAutoMatch(window.YunxApp.songs()[0], null)", await_promise=True)
out['lyric_lines'] = ev("window.YunxLyrics.state.lines.length")
out['lyric_first'] = ev("(window.YunxLyrics.state.lines[0]||{}).text")
c.screenshot(os.path.join(os.path.dirname(__file__), 'shot_tingcai_lyrics.png'))

# 歌词展开 + 频谱
ev("document.getElementById('btnLrcExpand').click()")
time.sleep(0.4)
out['expanded'] = ev("""(() => { const p=document.getElementById('lyricPanel'), m=document.querySelector('.main');
  return [Math.round(p.getBoundingClientRect().width), Math.round(m.getBoundingClientRect().width)]; })()""")
c.screenshot(os.path.join(os.path.dirname(__file__), 'shot_tingcai_expanded.png'))

# AI 设置弹窗
ev("document.getElementById('btnLyricSearch').click()")
ev("document.getElementById('lmAiCfg').click()")
out['ai_config_fields'] = ev("['aiBase','aiModel','aiKey'].map(id=>!!document.getElementById(id))")
ev("document.getElementById('aiBack').click()")
out['search_buttons'] = ev("['lmAuto','lmAiCfg','lmDo','lmSave'].map(id=>!!document.getElementById(id))")
ev("document.getElementById('lmCancel').click()")

print(json.dumps(out, ensure_ascii=False, indent=2))
