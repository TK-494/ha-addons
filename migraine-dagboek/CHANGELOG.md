# Changelog

## 0.1.0 — 2026-12-23
- First release: the Migrainedagboek page with its own storage in Home Assistant, one diary per user.
- Same layout, risk score, trigger analysis and Apple Health import as the claude.ai page. **Vraag Claude** (estimating triggers and calories) is left out.
- New: download the diary as a file and put it back, with a preview.
- New: optional log entrance for Claude, off by default.
- Fixed compared to the claude.ai page:
  - Tomorrow's risk no longer counts "weinig gegeten" or "< 1,5 l water" while today is still going on.
  - Your own frequent tags show as buttons right away, not only after switching type.
  - A page left open past midnight moves on to the new day.
  - A pill taken after midnight shows how long after the attack it was.
  - A typed tag that also exists as a button is stored once.
  - "biertje", "wijntje", "walnoten" and "hazelnoten" are recognised.
  - The page no longer runs off the screen on a phone.
