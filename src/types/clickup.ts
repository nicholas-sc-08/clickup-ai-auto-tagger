export interface ClickUpCustomFieldOption {
  id: string;
  name?: string;
  label?: string;
  color?: string | null;
  orderindex?: number | string;
}

export interface ClickUpCustomField {
  id: string;
  name: string;
  type: string;
  type_config?: { options?: ClickUpCustomFieldOption[]; [key: string]: unknown };
  date_created?: string;
  hide_from_guests?: boolean;
  required?: boolean;
  value?: unknown;
}

export interface ClickUpTask {
  id: string;
  name: string;
  description?: string | null;
  text_content?: string | null;
  url?: string;
  status?: { status: string; [key: string]: unknown };
  list?: { id: string; [key: string]: unknown };
  custom_fields?: ClickUpCustomField[];
  [key: string]: unknown;
}

export interface ClickUpWebhookEvent {
  event: string;
  task_id?: string;
  webhook_id?: string;
  history_items?: Array<{ id?: string; type?: number; date?: string; field?: string; [key: string]: unknown }>;
  [key: string]: unknown;
}

export interface ClickUpWebhook {
  id: string;
  userid?: number;
  team_id: string;
  endpoint: string;
  events: string[];
  health?: { status: string; fail_count?: number };
  secret?: string;
}

export interface ClickUpApiError {
  err?: string;
  ECODE?: string;
}
