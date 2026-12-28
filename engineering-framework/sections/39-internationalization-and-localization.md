<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 39 — INTERNATIONALIZATION AND LOCALIZATION

Apply when the software serves users across languages or regions.

- Externalize all user-facing strings; no hard-coded text in code.
- Use standard locale data (CLDR/ICU) for dates, times, numbers, currency, plurals and sorting.
- Store timestamps in UTC; convert at presentation using the user's time zone; test DST transitions.
- Store currency amounts with currency codes and exact decimal types; never floating point.
- Support right-to-left layouts where required (logical CSS properties, mirrored icons).
- Use Unicode (UTF-8) end-to-end; test non-Latin scripts, combining characters and long translations for layout overflow.
- Handle address, name and phone formats without assuming one country's conventions.
- Locale-specific testing: pseudo-localization in CI, plus tests for each supported locale's critical journeys.
- Document supported locales in `docs/06-ui-ux/localization.md`.

---
