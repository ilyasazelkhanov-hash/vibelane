// A typical first attempt, kept to prove the hidden tests catch it: floating point turns
// 100 * 1.1 / 4 into 27.500000000000004, which rounds up to 27.51.
export function perPerson(bill, tipPercent, people) {
  if (people < 1) throw new Error('At least one person');
  const total = bill * (1 + tipPercent / 100);
  return (Math.ceil((total / people) * 100) / 100).toFixed(2);
}
