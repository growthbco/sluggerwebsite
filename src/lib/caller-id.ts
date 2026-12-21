// Server only. The forwarded leg uses the shop caller ID. Only the original
// inbound leg or the saved caller for that exact SID can identify a customer.
export function callerNumber(value?: string | null) {
  const raw = value?.trim().replace(/[ ().-]/g, "");
  if (!raw) return null;
  if (/^\d{10}$/.test(raw)) return "+1" + raw;
  if (/^1\d{10}$/.test(raw)) return "+" + raw;
  return /^\+[1-9]\d{7,14}$/.test(raw) ? raw : null;
}

export function customerNumber(value?: string | null, line?: string | null) {
  const number = callerNumber(value);
  if (!number) return null;
  const internal = [
    line, process.env.TWILIO_FROM || "+13524147270",
    process.env.TWILIO_VOICE_FORWARD_TO || "+12152816117",
    process.env.VOICE_AI_OWNER_PHONE, process.env.VOICE_AI_TEST_NUMBER,
  ];
  return internal.some(raw => callerNumber(raw) === number) ? null : number;
}

export function callbackNumber(value?: string | null) {
  const phone = customerNumber(value);
  return phone && /^\+1\d{10}$/.test(phone) ? phone : null;
}

// Keep the handset's existing caller ID. Pass the original number separately
// to the browser, including a non-numeric marker when caller ID is withheld.
export function browserClient(from: string | undefined, line: string) {
  const number = customerNumber(from, line) ?? "private";
  return `<Client><Identity>slugger</Identity><Parameter name="OriginalCaller" value="${number}"/></Client>`;
}
