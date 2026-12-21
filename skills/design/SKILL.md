---
name: design
description: Use when building or restyling a user-facing screen, landing page, or component. Picks one clear visual direction, writes DESIGN.md, uses only permissively licensed assets, avoids generic AI-looking layouts, and checks the result in a browser before calling it done.
license: MIT
metadata:
  ru: Дизайн экранов и лендингов. Одно направление, DESIGN.md, только ассеты под открытой лицензией, без шаблонного «ИИ-вида», проверка в браузере.
  stage: draft
---

# Design

Goal: a screen that looks intentional, does its one job, works on a phone and with a keyboard, and contains nothing the user is not allowed to ship.

## 1. Product truth first

Ask the person, one question at a time, in plain words:

1. Who is this for, and what is the one thing they should do here?
2. Is it a site (tell a story, earn trust, lead to one action) or an app (finish a task with little friction)?
3. Where do the real texts, photos, logo and prices come from?
4. Three words for the feeling (for example: calm, fast, trustworthy), and one site they like as a reference.

Never invent content: no fake testimonials, customer logos, statistics, ratings or prices. If real content is missing, use clearly marked placeholders and list them for the person.

## 2. Two or three real directions, then one

If no direction exists yet, propose 2–3 directions that differ in concept, composition and type, not only in colour. Describe each in a short paragraph. Let the person pick, then build only that one.

## 3. Write DESIGN.md before building

Create or update `DESIGN.md` in the project root with this outline:

```
# Design direction — <product>
## Product truth: audience, primary job, main flow, business action, content source
## Art direction: concept and why, references (principles, not copies), anti-patterns to avoid
## System
- Type: at most two families, weights, scale, Cyrillic/Latin support, licences
- Colour tokens: background, surface, text, muted, border, accent, success/warning/error; contrast checked
- Spacing scale, grid, breakpoints, max width; radius, borders, elevation
- Icons: one set (lucide, ISC) unless the project has one
- Imagery: source, licence, crops, formats
- Motion: durations, easing, reduced-motion fallback
## UI: navigation, component states, form states, mobile vs desktop behaviour
## Verification: widths 360/390/768/1440, contrast, keyboard, reduced motion, core flow
```

Keep every later change consistent with `DESIGN.md`; change the file first if the direction changes.

## 4. Licence rule

- Copy into the app only code and assets under MIT, Apache-2.0, BSD, ISC or SIL OFL (fonts), or made or bought by the person.
- Galleries and paid prompt libraries are references only: take the principle, never the code, text or images. If the person has their own subscription, they paste the material in themselves.
- "MIT + Commons Clause" (for example React Bits) and GPL/AGPL code: do not add on your own; tell the person the licence and let them decide.
- Never use a real brand's logo, name or look for the person's product.

## 5. Build

- Start from the real content and the main task, not from a stock hero + badge + three cards layout.
- One primary action per screen. Every control works, or is visibly disabled with a reason.
- Implement hover, focus, active, disabled, loading, empty, error and success states where they apply.
- Semantic HTML, visible focus, labels on inputs, meaningful `alt` text.
- One motion library at most; animate transform and opacity; respect `prefers-reduced-motion`; never keep main text hidden behind an animation.
- Images: set width/height or aspect-ratio, serve WebP/AVIF, lazy-load what is below the fold, keep the main hero image eager.

Before finishing, run the anti-slop checklist in `references/anti-slop.md`.

## 6. Check before saying "done"

Run `ui_check` (or open the page in a browser) and show the person:

- screenshots at 390 px and 1440 px wide (add 360 and 768 for public sites);
- console errors (should be none) and no horizontal scroll or clipped text;
- the main task done with the keyboard only;
- accessibility findings and what you fixed.

Without this evidence, do not say the screen is done. If something could not be checked, say exactly what.
