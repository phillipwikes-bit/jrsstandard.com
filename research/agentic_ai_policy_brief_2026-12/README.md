# Who Said the Agent Could Do That? (policy brief, December 2026)

Consumer-protection policy brief applying the five JRS review conditions to records of actions taken by AI agents on consumers' behalf. Prepared 2 December 2026 for Laura MacCleery (consumer and AI policy advocate) to use and adapt in her own work.

**Status:** policy discussion draft. Not published on jrsstandard.com. The `research/` directory is excluded from deployment by `.vercelignore`.

**Claims discipline:** the SEC study is cited only as "accepted for publication in SocioEconomic Challenges (Vol. 10, Issue 4, 2026)". The brief states that JRS has not been tested on agent records. The Maria example is fictional. No compliance or legal-duty claims.

**Reuse grant (owner decision, 2026-12-02):** the brief's text may be quoted, copied, adapted or republished under another person's name, with source credit. The JRS review method and name are not licensed.

## Files
- `Who_Said_the_Agent_Could_Do_That_JRS_Policy_Brief.pdf`: the 5-page typeset brief
- `Who_Said_the_Agent_Could_Do_That_JRS_Policy_Brief.docx`: editable Word version
- `graphics/`: permission ladder, Maria dispute timeline, five questions and asks, company checklist (PNG, 2x)
- `brief.html` + `render.js`: source for the PDF and graphics. Rebuild with `node render.js` (Playwright Chromium)
- `brief_word_source.txt` + `build_word.py`: source for the Word file. Rebuild with `python3 -I build_word.py brief_word_source.txt out.docx`
