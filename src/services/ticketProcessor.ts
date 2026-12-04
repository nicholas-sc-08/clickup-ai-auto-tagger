import { classifyTicket, type Classification } from "@/services/aiClassifier";
import { getTaskDetails, getTicketFieldOptions, isCustomFieldEmpty, taskNeedsClassification, updateCustomField } from "@/services/clickup";

export interface TicketProcessingResult {
  taskId: string;
  classification: Classification;
  updated: { product: boolean; client: boolean };
  skipped?: boolean;
}

export async function processTicket(taskId: string, onlyFillEmptyFields = false): Promise<TicketProcessingResult> {
  const task = await getTaskDetails(taskId);
  if (onlyFillEmptyFields && !taskNeedsClassification(task)) {
    return {
      taskId: task.id,
      classification: { client: null, product: null, clientOptionId: null, productOptionId: null, confidence: 0 },
      updated: { product: false, client: false },
      skipped: true,
    };
  }

  const options = await getTicketFieldOptions(task.custom_fields ?? []);
  const classification = await classifyTicket(task.name, task.description ?? task.text_content ?? "", options);
  const productFieldId = process.env.CLICKUP_PRODUCT_FIELD_ID;
  const clientFieldId = process.env.CLICKUP_CLIENT_FIELD_ID;
  if (!productFieldId || !clientFieldId) throw new Error("CLICKUP_PRODUCT_FIELD_ID and CLICKUP_CLIENT_FIELD_ID must be configured.");

  if (classification.productOptionId && !options.product.some((option) => option.id === classification.productOptionId)) {
    throw new Error("The classifier returned a product option that does not exist in ClickUp.");
  }
  if (classification.clientOptionId && !options.client.some((option) => option.id === classification.clientOptionId)) {
    throw new Error("The classifier returned a client option that does not exist in ClickUp.");
  }

  const productIsEmpty = isCustomFieldEmpty(task.custom_fields?.find((field) => field.id === productFieldId)?.value);
  const clientIsEmpty = isCustomFieldEmpty(task.custom_fields?.find((field) => field.id === clientFieldId)?.value);
  const shouldUpdateProduct = Boolean(classification.productOptionId && (!onlyFillEmptyFields || productIsEmpty));
  const shouldUpdateClient = Boolean(classification.clientOptionId && (!onlyFillEmptyFields || clientIsEmpty));
  const updates: Promise<void>[] = [];
  if (shouldUpdateProduct) updates.push(updateCustomField(task.id, productFieldId, classification.productOptionId!, "labels"));
  if (shouldUpdateClient) updates.push(updateCustomField(task.id, clientFieldId, classification.clientOptionId!, "drop_down"));
  await Promise.all(updates);

  return {
    taskId: task.id,
    classification,
    updated: { product: shouldUpdateProduct, client: shouldUpdateClient },
  };
}
