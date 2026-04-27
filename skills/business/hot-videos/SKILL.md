---
name: hot-videos
description: Find recent hot videos and return a short ranked list.
layer: business
triggers:
  - 最火的视频
  - 热门视频
  - 热视频
  - 爆款视频
requiresTools:
  - web
riskLevel: low
entry: scripts/run.js
---

# Hot Videos

Collect recent hot video candidates from available public sources and return a concise list.

## Output

- title
- source
- link
- one-line summary
