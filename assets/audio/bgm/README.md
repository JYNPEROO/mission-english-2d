# 背景音乐（BGM）

把每个文件命名为课号：

```
assets/audio/bgm/L01.mp3
assets/audio/bgm/L02.mp3
...
assets/audio/bgm/L12.mp3
```

要求：

- MP3，44.1kHz，128kbps 以上；单曲 60–120 秒，循环无明显接缝。
- 音量已经压到 -18 LUFS 左右；页面默认音量 0.32，可再调。
- 风格：轻环境 / 轻钢琴 / 低节奏 lo-fi；不要人声、不要强鼓点，避免压住对话。
- 没有文件也能跑：点“音乐”会提示无 BGM，不报错、不破版。

替换后不需要改 HTML；页面按 `LESSON_ID` 自动找对应文件。
