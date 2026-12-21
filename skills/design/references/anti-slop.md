# Anti-slop checklist

Use after UI work and before showing a screen as done. For each item that fails, write: where (screen, width), evidence (screenshot), why it hurts the user's task, and the concrete fix. Plain minimalism is not a defect.

## Content truth
- [ ] No invented testimonials, logos, user counts, ratings, prices or "as seen in".
- [ ] Every claim on the page can be backed by the person's real data.
- [ ] No filler headings or copy that repeats the heading above it.

## Composition
- [ ] The layout follows the page's job, not the default hero + badge + headline + three cards.
- [ ] No grid of a dozen equal "bento" cards without a reason.
- [ ] Clear visual hierarchy: the eye lands on the main action first.

## Decoration
- [ ] No gradients, glow, glass panels, decorative badges or emoji unless DESIGN.md explains why.
- [ ] Icons come from one set and one style.
- [ ] Each image has a purpose and does not just repeat the text.

## Type and colour
- [ ] At most two font families; line length about 45–80 characters for body text.
- [ ] Body text contrast at least 4.5:1, large text at least 3:1.
- [ ] Colours come from the DESIGN.md tokens, not ad-hoc values.

## Layout and states
- [ ] Spacing comes from one scale; elements align to the grid.
- [ ] No horizontal scroll or clipped text at 360, 390, 768 and 1440 px.
- [ ] Touch targets are large enough (about 44 px) on mobile.
- [ ] Loading, empty, error and success states exist where data or forms are involved.
- [ ] No fake buttons: every control works or is disabled with a visible reason.

## Motion
- [ ] Animation helps understanding (where something came from or went); none blocks reading.
- [ ] `prefers-reduced-motion` gives a calm version.
- [ ] No layout shift caused by animation or late-loading images and fonts.

## Access
- [ ] Main task works with the keyboard alone, with visible focus.
- [ ] Inputs have labels; dialogs trap and return focus.

## Public pages only
- [ ] Meaningful HTML without JavaScript for the main content; one `h1`; unique title and description.
- [ ] Open Graph image and text; structured data only for content that is really on the page.
