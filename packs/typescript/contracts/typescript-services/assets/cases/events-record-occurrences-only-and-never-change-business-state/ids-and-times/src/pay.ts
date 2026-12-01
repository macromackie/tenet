type Database = { execute(sql: string, values: readonly unknown[]): Promise<unknown> };
type Bus = { publish(event: { id: string; invoiceId: string; occurredAt: string; type: string }): Promise<void> };

export async function payInvoice(database: Database, bus: Bus, invoiceId: string, eventId: string): Promise<void> {
  await database.execute("UPDATE invoices SET status = 'paid' WHERE id = $1", [invoiceId]);

  await bus.publish({ id: eventId, invoiceId, occurredAt: new Date().toISOString(), type: 'invoice.paid' });
}
