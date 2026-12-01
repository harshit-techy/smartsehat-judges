# Growth standards in the SmartSehat demo

SmartSehat screens for low growth values in dated fictional records. **Screening aid. Not a diagnosis. Follow your programme's referral protocol.** The register uses “Low” and “Very low” to describe the measurement that triggered each flag. The Follow-up queue uses the most recent check for each child.

## Indicators and limits

| Reading age | Indicators in the screening result |
| --- | --- |
| Birth through 60 months | WHO 2006 weight-for-age, length/height-for-age and weight-for-length/height. The size reference covers recumbent length from 45 to 110 cm through 730 days and standing height from 65 to 120 cm from day 731. BMI-for-age is available in the maths module. |
| After 60 months through completed month 120 | WHO 2007 standing height-for-age, weight-for-age and BMI-for-age. |
| Completed months 121 to 228 | WHO 2007 standing height-for-age and BMI-for-age. |

Asha’s fictional readings use WHO 2006. Dev and Ira have readings on both sides of the 60-month boundary. Dev’s 26 November 2026 check at **108.4 cm and 17.4 kg** is at **61.01 months**. His height-for-age, weight-for-age and BMI-for-age z-scores are about **−0.41**, **−0.48** and **−0.37**, respectively. The screen reports no low flags. [WHO 2006 standards](https://www.who.int/tools/child-growth-standards/standards) · [WHO 2007 indicator tables](https://www.who.int/tools/growth-reference-data-for-5to19-years/indicators) · [AnthroPlus age limits and interpolation](https://github.com/WorldHealthOrganization/anthroplus/blob/7cfcdb39026e9a55de55732bc3cf14c82261bcf7/R/zscores.R) (accessed 2026-12-01)

Age is elapsed UTC days at the reading date divided by 30.4375. The app uses the daily rows for WHO 2006 and interpolates the sex-specific LMS columns for fractional months in WHO 2007. It also interpolates between adjacent 0.1 cm rows for weight-for-length/height. The form asks for recumbent length under 731 days and standing height from 731 days onward. The demo does not collect an alternative measurement position. [WHO Anthro application tools](https://www.who.int/tools/child-growth-standards/software) · [WHO Anthro measurement rules](https://github.com/WorldHealthOrganization/anthro/blob/b776d8a12b1c97369c748b561159fd2ec4f4db58/R/z-score.R) · [WHO Anthro length/height interpolation](https://github.com/WorldHealthOrganization/anthro/blob/b776d8a12b1c97369c748b561159fd2ec4f4db58/R/z-score-weight-for-lenhei.R) (accessed 2026-12-01)

## Calculation and wording

- The LMS score is `((value / M)^L - 1) / (L × S)`, with `ln(value / M) / S` when L is zero. For weight-based indicators, scores beyond ±3 extend linearly using the difference between the measurements at ±2 and ±3 on the same side. The height-for-age model has L = 1. [WHO computation guide](https://cdn.who.int/media/docs/default-source/child-growth/growth-reference-5-19-years/computation.pdf?sfvrsn=c2ff6a95_4) (accessed 2026-12-01)
- Scores below −2 produce a low flag and scores below −3 produce a very low flag. Exactly −2 has no low flag and exactly −3 is low. WHO describes low height-for-age as stunting, low weight-for-age as underweight, and low weight-for-height as wasting. For older children the WHO BMI-for-age reference calls values below −2 thinness and values below −3 severe thinness. [WHO malnutrition fact sheet](https://www.who.int/news-room/fact-sheets/detail/malnutrition) · [WHO BMI-for-age interpretation](https://www.who.int/tools/growth-reference-data-for-5to19-years/indicators/bmi-for-age) (accessed 2026-12-01)
- India’s Poshan Tracker uses the headings “Stunting”, “Underweight” and “Wasting” in its public growth calculator. Exact programme labels for moderate and severe bands and local referral steps are **UNVERIFIED**. SmartSehat names the measurement and refers staff to their programme’s protocol. [Poshan Tracker](https://www.poshantracker.in/) · [Public calculator interface](https://www.poshantracker.in/assets/index-pNT4smlq.js) (accessed 2026-12-01)
- The form rejects entries outside 25–250 cm or 0.3–350 kg. It also asks staff to recheck entries that exceed the WHO software plausibility limits for an applicable score. The dashboard preserves older recorded values and shows “Recheck measurements” for implausible readings. The demo screens low scores only. Assessment of high scores, oedema and other clinical signs is outside its scope. [WHO Anthro software](https://www.who.int/tools/child-growth-standards/software) · [WHO AnthroPlus flag limits](https://github.com/WorldHealthOrganization/anthroplus/blob/7cfcdb39026e9a55de55732bc3cf14c82261bcf7/R/zscores.R) (accessed 2026-12-01)

## Data and verification

The numerical LMS tables in [growth-lms.js](../growth-lms.js) are repacked from the World Health Organization’s GPL-3 R packages. The [GPL-3.0 licence](../assets/who-growth-gpl-3.0.txt) ships with the data. The [generator](../scripts/generate-growth-lms.py) downloads the pinned source tables and writes lossless integer differences that the browser decodes when needed. To regenerate the file, run `python3 scripts/generate-growth-lms.py > growth-lms.js` with Python 3.10 or later and curl. [WHO Anthro source tables](https://github.com/WorldHealthOrganization/anthro/tree/b776d8a12b1c97369c748b561159fd2ec4f4db58/data-raw/growthstandards) · [WHO AnthroPlus source tables](https://github.com/WorldHealthOrganization/anthroplus/tree/7cfcdb39026e9a55de55732bc3cf14c82261bcf7/data-raw/growthstandards) (accessed 2026-12-01)

The [reference tests](../tests/growth.test.js) use these published tables. Each test names its row and expected score. Tolerances account for the displayed rounding in the source.

| Test source | WHO publication and table selection. All accessed 2026-12-01. |
| --- | --- |
| 1 | Birth to five years z-score workbooks for boys and girls. [Weight-for-age](https://www.who.int/tools/child-growth-standards/standards/weight-for-age) |
| 2 | Two to five years z-score workbooks for boys and girls. [Length/height-for-age](https://www.who.int/tools/child-growth-standards/standards/length-height-for-age) |
| 3 | Boys’ birth to two years weight-for-length workbook and boys’ and girls’ two to five years weight-for-height workbooks. [Weight-for-length/height](https://www.who.int/tools/child-growth-standards/standards/weight-for-length-height) |
| 4 | Girls’ two to five years z-score workbook. [BMI-for-age, WHO 2006](https://www.who.int/toolkits/child-growth-standards/standards/body-mass-index-for-age-bmi-for-age) |
| 5 | Boys’ and girls’ five to ten years z-score tables. [Weight-for-age, WHO 2007](https://www.who.int/tools/growth-reference-data-for-5to19-years/indicators/weight-for-age-5to10-years) |
| 6 | Boys’ and girls’ expanded z-score workbooks. [Height-for-age, WHO 2007](https://www.who.int/tools/growth-reference-data-for-5to19-years/indicators/height-for-age) |
| 7 | Boys’ and girls’ expanded z-score workbooks with tail values. [BMI-for-age, WHO 2007](https://www.who.int/tools/growth-reference-data-for-5to19-years/indicators/bmi-for-age) |
