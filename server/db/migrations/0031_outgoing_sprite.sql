CREATE INDEX "invoice_lines_version_idx" ON "invoice_lines" USING btree ("version_id");--> statement-breakpoint
CREATE INDEX "payments_invoice_idx" ON "payments" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "payments_status_idx" ON "payments" USING btree ("status");--> statement-breakpoint
CREATE INDEX "work_order_assignments_order_idx" ON "work_order_assignments" USING btree ("work_order_id");--> statement-breakpoint
CREATE INDEX "work_orders_invoice_idx" ON "work_orders" USING btree ("invoice_id");