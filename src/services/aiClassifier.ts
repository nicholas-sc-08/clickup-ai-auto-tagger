import { GoogleGenAI } from "@google/genai";
import type { ClickUpCustomFieldOption } from "@/types/clickup";
import type { TicketFieldOptions } from "@/services/clickup";

export interface Classification {
  client: string | null;
  product: string | null;
  clientOptionId: string | null;
  productOptionId: string | null;
  confidence: number;
}

function optionLabel(option: ClickUpCustomFieldOption): string {
  return option.name?.trim() || option.label?.trim() || option.id;
}

function findOption(value: unknown, options: ClickUpCustomFieldOption[]): ClickUpCustomFieldOption | null {
  if (typeof value !== "string") return null;
  const optionId = value.trim();
  return options.find((option) => option.id === optionId) ?? null;
}

function normalizeForMatch(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function normalizePhrase(value: string): string {
  return normalizeForMatch(value).replace(/[^a-z0-9]+/g, " ").trim();
}

function maskEmailAddresses(value: string): string {
  // Email local parts/domains are not reliable customer identity signals (e.g. support@keeps).
  return value
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\b/gi, "[email omitted]")
    .replace(/\bkeeps\b/gi, "[ignored keyword]");
}

function extractEmailDomainCustomerClues(value: string): string {
  const genericDomainParts = new Set(["com", "co", "br", "net", "org", "io", "dev", "edu", "gov", "uk", "us", "app"]);
  const clues = [...value.matchAll(/\b[A-Z0-9._%+-]+@([A-Z0-9.-]+)\b/gi)]
    .flatMap((match) => match[1].split(/[.-]+/))
    .filter((part) => part && !genericDomainParts.has(part.toLowerCase()) && part.toLowerCase() !== "keeps");
  return clues.join(" ");
}

interface CustomerHint {
  client: string;
  aliases?: string[];
  defaultProduct: "KONQUEST" | "SMARTZAP";
}

const customerHints: CustomerHint[] = [
  { client: "Porto Seguro", aliases: ["QRA"], defaultProduct: "KONQUEST" },
  { client: "Quinto Andar", aliases: ["QuintoAndar", "corretor parceiro", "aplicativo do corretor"], defaultProduct: "KONQUEST" },
  { client: "Ligga", defaultProduct: "KONQUEST" },
  { client: "Crasa", aliases: ["UCCI", "UCICCRs", "UCI", "UCML2"], defaultProduct: "KONQUEST" },
  { client: "Tivit", aliases: ["Mobiflix"], defaultProduct: "KONQUEST" },
  { client: "Bionexo", defaultProduct: "KONQUEST" },
  { client: "Barigui", defaultProduct: "KONQUEST" },
  { client: "Promofarma", defaultProduct: "KONQUEST" },
  { client: "Serur", defaultProduct: "KONQUEST" },
  { client: "Vero", defaultProduct: "KONQUEST" },
  { client: "Denso", defaultProduct: "KONQUEST" },
  { client: "Grupo Rendimento", defaultProduct: "KONQUEST" },
  { client: "Rede Mais", defaultProduct: "KONQUEST" },
  { client: "Villagres", defaultProduct: "KONQUEST" },
  { client: "CBM", defaultProduct: "KONQUEST" },
  { client: "Asaas", defaultProduct: "KONQUEST" },
  { client: "Grupo RIC", defaultProduct: "KONQUEST" },
  { client: "Sensedia", defaultProduct: "KONQUEST" },
  { client: "JS Peças", defaultProduct: "KONQUEST" },
  { client: "Condor", defaultProduct: "KONQUEST" },
  { client: "Central IT", aliases: ["UniCit", "UniCit MPF", "UniCIT ON Externos", "PDL Central IT"], defaultProduct: "KONQUEST" },
  { client: "Grupo EBD", defaultProduct: "KONQUEST" },
  { client: "Sooro", defaultProduct: "KONQUEST" },
  { client: "Neoway - Trillia", aliases: ["Neoway", "Trillia"], defaultProduct: "KONQUEST" },
  { client: "Salute", defaultProduct: "KONQUEST" },
  { client: "Líder Interiores", aliases: ["Lider Interiores"], defaultProduct: "KONQUEST" },
  { client: "Neo Crédito", aliases: ["Neo Credito"], defaultProduct: "KONQUEST" },
  { client: "Casa Hotéis", aliases: ["Casa Hoteis"], defaultProduct: "KONQUEST" },
  { client: "Trimble", defaultProduct: "KONQUEST" },
  { client: "Cemig", defaultProduct: "KONQUEST" },
  { client: "Takoda", defaultProduct: "KONQUEST" },
  { client: "Brasil Rad", defaultProduct: "KONQUEST" },
  { client: "Cromex", defaultProduct: "KONQUEST" },
  { client: "Cristália", aliases: ["Cristalia"], defaultProduct: "SMARTZAP" },
  { client: "Vopak", defaultProduct: "SMARTZAP" },
  { client: "Kronberg", defaultProduct: "SMARTZAP" },
  { client: "Caixa", defaultProduct: "SMARTZAP" },
  { client: "Adimax", defaultProduct: "SMARTZAP" },
];

function containsPhrase(text: string, phrase: string): boolean {
  const normalizedText = ` ${normalizePhrase(text)} `;
  const normalizedPhrase = normalizePhrase(phrase);
  return Boolean(normalizedPhrase) && normalizedText.includes(` ${normalizedPhrase} `);
}

function findCustomerHint(title: string, description: string): CustomerHint | null {
  const text = `${title}\n${description}`;
  // QRA is a unique and definitive Porto Seguro identifier.
  const portoSeguro = customerHints[0];
  if (portoSeguro.aliases?.some((alias) => containsPhrase(text, alias))) return portoSeguro;

  return customerHints.slice(1).find((hint) =>
    [hint.client, ...(hint.aliases ?? [])].some((alias) => containsPhrase(text, alias)),
  ) ?? null;
}

function findMappedClient(hint: CustomerHint | null, options: ClickUpCustomFieldOption[]): ClickUpCustomFieldOption | null {
  if (!hint) return null;
  const names = [hint.client, ...(hint.aliases ?? [])].map(normalizePhrase);
  return options.find((option) => names.includes(normalizePhrase(optionLabel(option)))) ?? null;
}

function findProductOption(name: "KONQUEST" | "SMARTZAP", options: ClickUpCustomFieldOption[]): ClickUpCustomFieldOption | null {
  const aliases = name === "SMARTZAP" ? ["smartzap", "smart zap"] : ["konquest"];
  return options.find((option) => aliases.includes(normalizePhrase(optionLabel(option)))) ?? null;
}

function findExplicitProduct(text: string): "KONQUEST" | "SMARTZAP" | null {
  const mentionsKonquest = containsPhrase(text, "Konquest");
  const mentionsSmartzap = containsPhrase(text, "SmartZap") || containsPhrase(text, "Smart Zap");
  if (mentionsKonquest === mentionsSmartzap) return null;
  return mentionsKonquest ? "KONQUEST" : "SMARTZAP";
}

function mentionsProduct(text: string): boolean {
  return containsPhrase(text, "Konquest") || containsPhrase(text, "SmartZap") || containsPhrase(text, "Smart Zap");
}

function findUnidentifiedOption(options: ClickUpCustomFieldOption[]): ClickUpCustomFieldOption | null {
  return options.find((option) => {
    const label = normalizeForMatch(optionLabel(option)).replace(/[^a-z0-9]+/g, " ").trim();
    return label === "nao identificado" || label === "unidentified" || label === "unknown";
  }) ?? null;
}

function isMyAccountIssue(title: string, description: string): boolean {
  const text = normalizeForMatch(`${title}\n${description}`);
  return /\b(my[\s-]*account|myacc|account|conta|login|log[\s-]?in|sign[\s-]?in|password|senha|credentials?|credenciais?|authentication|autenticacao|mfa|2fa|profile|perfil)\b/.test(text);
}

export async function classifyTicket(
  title: string,
  description: string,
  options: TicketFieldOptions,
): Promise<Classification> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not configured.");

  const productOptions = options.product.filter((option) => option.id);
  const clientOptions = options.client.filter((option) => option.id && normalizePhrase(optionLabel(option)) !== "keeps");
  if (!productOptions.length || !clientOptions.length) {
    throw new Error("The configured product and client fields must both have at least one option.");
  }

  const safeTitle = maskEmailAddresses(title);
  const safeDescription = maskEmailAddresses(description);
  const accountIssue = isMyAccountIssue(safeTitle, safeDescription);
  const emailCustomerClues = extractEmailDomainCustomerClues(`${title}\n${description}`);
  const customerHint = findCustomerHint(safeTitle, `${safeDescription}\n${emailCustomerClues}`);
  const mappedClient = findMappedClient(customerHint, clientOptions);
  const descriptionProduct = findExplicitProduct(safeDescription);
  const titleProduct = findExplicitProduct(safeTitle);
  const myAccountOption = productOptions.find((option) => {
    const label = normalizeForMatch(optionLabel(option)).replace(/\s+/g, " ").trim();
    return label === "my account" || label === "myacc";
  });
  if (accountIssue && !myAccountOption) {
    throw new Error('The product field must include the "MYACC" option for account and login tickets.');
  }

  const ai = new GoogleGenAI({ apiKey });
  const request = {
    input: `Classify this support ticket using only the allowed ClickUp field options below. Read the description carefully and prioritize explicit product information there over general customer defaults. Never infer the client from an email address, email domain, or sender/recipient address; those have been removed from the ticket text. The word "Keeps" is an excluded company clue and has been removed; ignore it and use any other customer evidence in the ticket. For client and product, return the exact option ID, never its name. Return null when no option is clearly supported by the ticket. Do not invent, paraphrase, or select an ID that is not listed. Confidence is a number from 0 to 1; use a value below 0.65 when the evidence is weak or ambiguous. The application uses the "Não Identificado" option for a null result or confidence below 0.65 when no customer default resolves the product.${customerHint ? `\n\nCustomer clue: map this ticket to ${customerHint.client}. If the ticket does not clearly identify a different product, the customer's usual product is ${customerHint.defaultProduct}.` : ""}${accountIssue ? `\n\nThis ticket concerns an account, login, password, credentials, authentication, or profile issue. Set product to the exact MYACC option ID ${myAccountOption!.id}.` : ""}\n\nCLIENTES options (id and name):\n${JSON.stringify(clientOptions.map((option) => ({ id: option.id, name: optionLabel(option) })))}\n\nPRODUTO options (id and name):\n${JSON.stringify(productOptions.map((option) => ({ id: option.id, name: optionLabel(option) })))}\n\nTicket title: ${safeTitle}\n\nTicket description: ${safeDescription}`,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          client: { type: ["string", "null"], enum: [...clientOptions.map((option) => option.id), null] },
          product: { type: ["string", "null"], enum: [...productOptions.map((option) => option.id), null] },
          confidence: { type: "number" },
        },
        required: ["client", "product", "confidence"],
      },
    },
  };

  const response = await ai.interactions.create({ model: "gemini-3.5-flash-lite", ...request });

  const outputText = response.output_text;
  if (!outputText) throw new Error("Gemini returned an empty classification.");

  const parsed: unknown = JSON.parse(outputText);
  if (!parsed || typeof parsed !== "object") throw new Error("Gemini returned an invalid classification.");
  const result = parsed as Record<string, unknown>;
  const confidence = Number(result.confidence);
  const client = findOption(result.client, clientOptions);
  const product = accountIssue ? myAccountOption! : findOption(result.product, productOptions);
  const unidentifiedClient = findUnidentifiedOption(clientOptions);
  const unidentifiedProduct = findUnidentifiedOption(productOptions);
  const belowConfidenceThreshold = !Number.isFinite(confidence) || confidence < 0.65;
  const selectedClient = mappedClient ?? (client && !belowConfidenceThreshold ? client : unidentifiedClient);
  const explicitProduct = mentionsProduct(description) ? descriptionProduct : titleProduct;
  const explicitProductOption = explicitProduct ? findProductOption(explicitProduct, productOptions) : null;
  const customerDefaultProduct = customerHint ? findProductOption(customerHint.defaultProduct, productOptions) : null;
  const selectedProduct = accountIssue
    ? myAccountOption!
    : explicitProductOption
      ? explicitProductOption
    : product && !belowConfidenceThreshold
      ? product
        : customerDefaultProduct ?? unidentifiedProduct;
  return {
    client: selectedClient ? optionLabel(selectedClient) : null,
    product: selectedProduct ? optionLabel(selectedProduct) : null,
    clientOptionId: selectedClient?.id ?? null,
    productOptionId: selectedProduct?.id ?? null,
    confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0,
  };
}

export function hasGeminiKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}
