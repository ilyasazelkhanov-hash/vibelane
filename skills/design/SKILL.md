---
name: design
description: Use when building or restyling a user-facing screen, landing page, or component. Picks one clear visual direction, uses only permissively licensed assets, and checks the result in a browser before calling it done.
license: MIT
metadata:
  ru: Дизайн экранов и лендингов. Одно направление, только ассеты под открытой лицензией, проверка в браузере.
  stage: draft
---

# Design

Goal: a screen that looks intentional, works on a phone, and contains nothing the user is not allowed to ship.

## 1. Ask before drawing

Ask the person, one question at a time, in plain words:

1. Who is this for and what should they do on this screen? (one action)
2. Three words for the feeling (for example: calm, fast, trustworthy).
3. One site they like. Use it as a reference only.

If the person does not know, propose two or three directions in one short paragraph each and let them pick.

## 2. Pick one direction and write it down

Write a short `DESIGN.md` in the project root:

- palette: 1 background, 1 text, 1 accent, 1 muted; check contrast is at least 4.5:1 for body text;
- type: at most two font families, with their licences (prefer system fonts or fonts under the SIL Open Font License);
- spacing scale and corner radius;
- icon set: `lucide` (ISC licence) unless the project already has one.

Keep every later change consistent with `DESIGN.md`. Change the file first if the direction changes.

## 3. Licence rule for assets and code

- Allowed to copy into the app: code and assets under MIT, Apache-2.0, BSD, ISC, or SIL OFL (fonts), and assets the person created or bought themselves.
- Reference only, never copy code, text or images: design galleries and paid prompt libraries (see `docs/DESIGN-SOURCES.md` in the vibelane repo). If the person has their own subscription to such a library, they paste the material in themselves.
- AGPL or GPL code is never copied into the app.
- Never use a real brand's logo, name or look for the person's product.

## 4. Build

- Mobile first: design at 375 px wide, then widen.
- One primary button per screen.
- Real text, not lorem ipsum, unless the person asks.
- Images: give `alt` text; keep each image under ~200 KB.
- Respect `prefers-reduced-motion` for any animation.

## 5. Check before saying "done"

Run `ui_check` (or open the page in a browser) and show the person:

- a screenshot at phone width and at desktop width;
- console errors (should be none);
- accessibility findings and what you fixed.

Without this evidence, do not say the screen is done.
