# usage: limiter.py live.wav  -- how far the limiter bends the signal: residual of post against a scaled copy of pre
import sys, numpy as np
a = np.frombuffer(open(sys.argv[1], 'rb').read()[44:], dtype='<f4').reshape(-1, 4); sr = 48000
pre, post = a[:, 0], a[:, 2]
seg = slice(sr * 3, sr * 13)
lag = max(range(0, 600), key=lambda l: np.dot(pre[seg.start:seg.stop - 600], post[seg.start + l:seg.stop - 600 + l]))
w = sr // 2; r = []
for s in range(sr * 2, len(a) - w - 700, w):
    x = pre[s:s + w]; y = post[s + lag:s + lag + w]
    g = np.dot(x, y) / np.dot(x, x); r.append(np.sqrt(((y - g * x) ** 2).mean()) / np.sqrt((y ** 2).mean()))
r = np.array(r) * 100
print(f'pre peak {abs(pre).max():.2f} post peak {abs(post).max():.2f} | distortion vs linear: median {np.median(r):.1f}%  p90 {np.percentile(r, 90):.1f}%  max {r.max():.1f}%')
