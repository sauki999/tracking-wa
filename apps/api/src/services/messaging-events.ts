/** Event yang diterima Meta CAPI untuk Business Messaging (action_source: business_messaging), v27.0 */
export const MESSAGING_EVENTS = [
  "LeadSubmitted",
  "QualifiedLead",
  "Purchase",
  "InitiateCheckout",
  "AddToCart",
  "ViewContent",
  "OrderCreated",
  "OrderShipped",
  "OrderDelivered",
  "OrderCanceled",
  "OrderReturned",
  "CartAbandoned",
  "RatingProvided",
  "ReviewProvided",
] as const;

export const isMessagingEvent = (name: string) => (MESSAGING_EVENTS as readonly string[]).includes(name);

export const invalidMessagingEventMessage = (name: string) =>
  `Event "${name}" tidak diterima Meta untuk lead iklan WhatsApp. Pakai salah satu: ${MESSAGING_EVENTS.join(", ")}. Ubah di menu Triggers.`;
