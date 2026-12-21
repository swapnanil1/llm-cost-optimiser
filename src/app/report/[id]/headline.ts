export function annualHeadline(savings: number) {
  const amount = Math.abs(savings).toLocaleString("en-US", {
    style: "currency", currency: "USD", maximumFractionDigits: 0,
  });
  return amount + (savings < 0 ? " estimated annual extra cost" : " estimated annual savings");
}
