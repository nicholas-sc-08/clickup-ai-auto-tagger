import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import type { ClickUpWebhookEvent } from "@/types/clickup";
import { processTicket } from "@/services/ticketProcessor";

export const runtime = "nodejs";

function isValidSignature(rawBody: string, signature: string | null): boolean {
  const secret = process.env.CLICKUP_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const actual = Buffer.from(signature, "hex");
  const expectedBuffer = Buffer.from(expected, "hex");
  return actual.length === expectedBuffer.length && timingSafeEqual(actual, expectedBuffer);
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  if (!isValidSignature(rawBody, request.headers.get("x-signature"))) {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
  }

  let event: ClickUpWebhookEvent;
  try {
    event = JSON.parse(rawBody) as ClickUpWebhookEvent;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }
  const updatesTicketText = event.event === "taskUpdated" && event.history_items?.some((item) => {
    const changedField = item.field?.toLowerCase();
    return changedField === "content" || changedField === "description" || changedField === "name" || changedField === "title";
  });
  if (event.event !== "taskCreated" && !updatesTicketText) {
    return NextResponse.json({ received: true, ignored: true });
  }
  if (!event.task_id) return NextResponse.json({ error: "Missing task_id." }, { status: 400 });

  try {
    const result = await processTicket(event.task_id);
    return NextResponse.json({ received: true, ...result });
  } catch (error) {
    console.error("ClickUp webhook processing failed:", error);
    return NextResponse.json({ error: "Ticket processing failed." }, { status: 500 });
  }
}
