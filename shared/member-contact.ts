export function memberMatches(
  query: string,
  ...fields: Array<string | number | null | undefined>
) {
  const normalize = (value: string) =>
    value
      .normalize("NFKC")
      .trim()
      .toLocaleLowerCase("en-IN")
      .replace(/[\s()-]+/g, "");
  const needle = normalize(query);
  return (
    !needle ||
    fields.some(field => normalize(String(field ?? "")).includes(needle))
  );
}
export function pendingFeeWhatsApp(
  name: string,
  phone: string,
  amountPaise: number
) {
  let digits = phone.replace(/\D/g, "");
  if (digits.length === 10) digits = "91" + digits;
  if (
    !/^[1-9]\d{7,14}$/.test(digits) ||
    !Number.isSafeInteger(amountPaise) ||
    amountPaise <= 0
  )
    return null;
  const amount = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
  }).format(amountPaise / 100);
  const message = `Hi ${name}, this is a friendly reminder from Mullaji Gym. Your pending membership fee is ${amount}. Please arrange payment at the gym. If you have already paid, please share the payment details with the administrator so we can update your record. Thank you! — Mullaji Gym`;
  return "https://wa.me/" + digits + "?text=" + encodeURIComponent(message);
}
