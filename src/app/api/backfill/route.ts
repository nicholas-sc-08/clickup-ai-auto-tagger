import { NextResponse } from "next/server";
import { BACKFILL_STATUS, CLASSIFICATION_LIST_ID, getOpenSupportTasks, getTaskDetails, taskNeedsClassification } from "@/services/clickup";
import { processTicket } from "@/services/ticketProcessor";

const PAGE_SIZE = 100;

export async function GET(request: Request) {
  const requestedPage = Number(new URL(request.url).searchParams.get("page") ?? "0");
  if (!Number.isInteger(requestedPage) || requestedPage < 0) {
    return NextResponse.json({ error: "Page must be a non-negative integer." }, { status: 400 });
  }

  try {
    const tasks = await getOpenSupportTasks(requestedPage);
    const untaggedTasks = tasks
      .filter((task) => (task.status?.status ?? "").trim().toLowerCase() === BACKFILL_STATUS)
      .filter(taskNeedsClassification)
      .map(({ id, name }) => ({ id, name }));
    return NextResponse.json({ tasks: untaggedTasks, page: requestedPage, hasMore: tasks.length === PAGE_SIZE });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not find untagged Open Sup tasks." }, { status: 502 });
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { taskId?: string };
    const taskId = body.taskId?.trim();
    if (!taskId) return NextResponse.json({ error: "Task ID is required." }, { status: 400 });

    const task = await getTaskDetails(taskId);
    if ((task.status?.status ?? "").trim().toLowerCase() !== BACKFILL_STATUS) {
      return NextResponse.json({ error: "This task is not in the OPEN SUP status." }, { status: 409 });
    }
    if (task.list?.id !== CLASSIFICATION_LIST_ID) {
      return NextResponse.json({ error: "This task is outside the configured ClickUp list." }, { status: 409 });
    }
    if (!taskNeedsClassification(task)) {
      return NextResponse.json({ taskId, skipped: true, updated: { product: false, client: false } });
    }

    const result = await processTicket(taskId, true);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not classify this task." }, { status: 502 });
  }
}
