// Reference solution used only by the bench self-test (the fake agent). Integer cents avoid
// floating-point surprises: 100 * 1.1 / 4 must give 27.50, not 27.51.
export function perPerson(bill, tipPercent, people) {
  if (!(people >= 1)) throw new Error('At least one person');
  if (bill < 0) throw new Error('Bill must not be negative');
  const billCents = Math.round(bill * 100);
  const scaled = billCents * Math.round((100 + tipPercent) * 100); // cents * 10^4
  const cents = Math.ceil(scaled / (10000 * people));
  return (cents / 100).toFixed(2);
}
