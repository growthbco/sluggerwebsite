// Keep the form and both write endpoints in sync. Never save part of a bill.
export const DESIGNER_INVOICE_LINE_LIMIT = 100;
export const INVOICE_LIMIT_MESSAGE =
  `An invoice can contain up to ${DESIGNER_INVOICE_LINE_LIMIT} lines. Split the jobs and duty between invoices before submitting.`;
