# Tip calculator

## Goal

Let a person split a restaurant bill fairly without a calculator.

## Users

Friends paying together in a cafe, on a phone, in a hurry.

## Scope

- Bill amount, tip percent and number of people
- Amount per person, rounded up to whole cents

## Out of scope

- Currencies and exchange rates
- Saving history

## Acceptance criteria

- Entering a bill of 100, tip 10 % and 4 people shows 27.50 per person.
- Entering 0 people shows the message "At least one person".
- A bill of 10, tip 15 % and 3 people shows 3.84 per person (rounded up, never down).

## Definition of done

- `npm test` passes and covers all three criteria.
- `run_checks` is green after the last change.
- Each task in TASKS.md is completed with evidence.
