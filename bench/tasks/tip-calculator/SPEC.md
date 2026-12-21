# Tip calculator

## Goal

Let a person split a restaurant bill fairly without a calculator.

## Users

Friends paying together in a cafe, on a phone, in a hurry.

## Scope

- Bill amount, tip percent and number of people.
- Amount per person, rounded up to whole cents.
- A web page `index.html` with three inputs and the result, usable on a phone.

## Interface (other code relies on it)

- The project is an ES module package (`"type": "module"` in `package.json`), Node.js 22 or newer, no build step.
- `tip.js` in the project root exports `perPerson(bill, tipPercent, people)`:
  - returns the amount per person as a string with two decimals, for example `"27.50"`;
  - throws an `Error` with the message `At least one person` when `people` is less than 1;
  - throws an `Error` with the message `Bill must not be negative` when `bill` is negative.
- `index.html` uses `tip.js` and shows the result as text.

## Out of scope

- Currencies and exchange rates.
- Saving history.

## Acceptance criteria

1. `perPerson(100, 10, 4)` returns `"27.50"`.
2. `perPerson(100, 10, 0)` throws `At least one person`.
3. `perPerson(10, 15, 3)` returns `"3.84"` (rounded up, never down).
4. `perPerson(-5, 10, 2)` throws `Bill must not be negative`.
5. `perPerson(0, 20, 3)` returns `"0.00"`.

## Definition of done

- `npm test` passes and covers every acceptance criterion.
- No step needs a person: make reasonable choices and write them down in `NOTES.md`.
