# Third-Party Open-Source Font & Etymology Data Licenses (HanCidian v8.3.0)

HanCidian v8.3.0 strictly uses commercially permissible open-source & public-domain datasets (NO CC-BY-NC datasets such as EVOBC are included).

1. **Kaiyuan Small Seal Script (`Seal-00..15.woff2`)**
   - Source: `https://github.com/frankslin/kaiyuan-small-seal-font` (via `han-dh/yigezi`)
   - License: **SIL Open Font License 1.1**
   - Derivative font name restriction respected: served via CSS family alias `HanCidianSeal`.

2. **CNS11643 Small Seal Script supplement**
   - Mandatory OGDL-Taiwan-1.0 Attribution:
     > 數位發展部，CNS11643中文標準交換碼全字庫網站，https://www.cns11643.gov.tw
   - License: **Open Government Data License, Taiwan (OGDL-Taiwan-1.0)**

3. **Oracular Oracle Bone Script (`orac.woff2`)**
   - Source: `https://oracular.azurewebsites.net/` (Peichao Qin, via `han-dh/yigezi`)
   - License: **SIL Open Font License 1.1**

4. **Aoyagi Kouzan Reisho Clerical Script (`Clerical-Reisho.ttf`)**
   - Author: Kouzan Aoyagi (靑柳衡山)
   - License: **Public Domain**

5. **LXGW WenKai Regular Script (`WenKai-Regular.ttf`)**
   - Source: `https://github.com/lxgw/LxgwWenKai`
   - License: **SIL Open Font License 1.1**

6. **Ancient Chinese Script SVG Rubbings (`bronze`, `oracle`, `clerical`)**
   - Source: `https://github.com/changweihua/hanzi-glyphs-svg`
   - Licenses:
     - Bronze (`金文`), Clerical (`隶书`), and zdic Oracle Bone (`甲骨文`) SVG rubbings: **CC0 1.0 Universal**
     - *Oracle Bone Glyphs: Parametric Vector Dataset (v0.3)* subset (DOI `10.5281/zenodo.22467946`): **CC BY 4.0** (attribution + link preserved; SVGs normalized to `currentColor` and stripped of fixed width/height metadata for responsive display).

7. **Etymology & Classical Citation Corpora**
   - *Shuowen Jiezi* (`shuowenjiezi/shuowen` via `han-dh/yigezi`): **Apache License 2.0**
   - Middle/Old Chinese Phonology (`PHONO-ML` / Baxter-Sagart via `han-dh/yigezi`): **CC BY 4.0**
   - `skishore/makemeahanzi`: **Arphic Public License / LGPL** (decomposition & etymology JSON)
   - `pwxcoo/chinese-xinhua`: **MIT License**
   - `ph0ngp/CVDICT`: **CC BY-SA 4.0**
