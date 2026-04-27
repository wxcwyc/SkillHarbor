---
name: write-report
description: Generate a concise Chinese report with clear structure and recommendations.
layer: business
triggers:
  - 分析报告
  - 研究报告
  - 写报告
  - 写一篇
requiresTools:
  - llm
riskLevel: low
entry: scripts/run.js
---

# Write Report

Generate a structured Markdown report in Chinese.

## Include

1. Title
2. Summary
3. Current landscape
4. Key signals
5. Recommendations
6. Next steps
