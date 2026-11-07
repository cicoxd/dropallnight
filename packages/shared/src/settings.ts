import { z } from 'zod';

/**
 * Per-store settings. Secrets (IMAP passwords, AI key) are stored encrypted
 * and never returned to the panel; the API returns `hasX: boolean` flags.
 */
export const mailboxSchema = z.object({
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535).default(993),
  secure: z.boolean().default(true),
  user: z.string().min(1),
  /** write-only; absent means "keep the stored one" */
  password: z.string().min(1).optional(),
  folder: z.string().default('INBOX'),
});
export type MailboxSettings = z.infer<typeof mailboxSchema>;

export const storeSettingsSchema = z.object({
  /** Minutes to wait for the SellerRunning mail after "Sold, dispatch now". */
  srWaitMinutes: z.number().int().min(1).max(1440).default(20),
  /** Extra minutes after the wait before the order is marked as timed out. */
  srTimeoutMinutes: z.number().int().min(1).max(1440).default(60),
  /** Flag to set on the SellerRunning order after purchase. */
  flagAfterPurchase: z.enum(['Red', 'Gray', 'Green', 'Blue', 'Yellow', 'Purple', 'Orange']).default('Red'),
  /** Delivery limit expressed either as absolute days or days before the UK deadline. */
  deliveryLimit: z.object({
    mode: z.enum(['max-days', 'days-before-deadline']).default('days-before-deadline'),
    maxDays: z.number().int().min(1).max(30).default(7),
    daysBeforeDeadline: z.number().int().min(0).max(30).default(7),
  }).default({}),
  /** Max tolerated difference between Comfyship carrier price and SellerRunning shipping, USD. */
  maxShippingDiffUSD: z.number().min(0).max(500).default(5),
  /** Multiplier applied to the SellerRunning GBP shipping to get a USD budget. */
  gbpToUsdShippingFactor: z.number().min(0.5).max(3).default(1.35),
  /** Warehouse opening pattern, drives the Amazon delivery choice. */
  weekend: z.enum(['sat-open', 'closed', 'both-open']).default('sat-open'),
  warehouseHours: z.object({ open: z.number().int().min(0).max(23).default(9), close: z.number().int().min(1).max(24).default(18) }).default({}),
  /** Comfyship address block used on amazon.com checkout. */
  warehouse: z.object({
    name: z.string().default('COMFYSHIP'),
    line1: z.string().default('300 Thomas Ave'),
    line2: z.string().default('Bldg 501 #2965'),
    city: z.string().default('WILLIAMSTOWN'),
    state: z.string().default('NJ'),
    zip: z.string().default('08094'),
    phone: z.string().default('+18565032910'),
    country: z.literal('US').default('US'),
    daysToCustomer: z.number().int().min(1).max(30).default(7),
    grayAfterDays: z.number().int().min(0).max(30).default(4),
  }).default({}),
  /** Sender name typed into the Comfyship form. */
  senderName: z.string().min(1).default('MERROW UK'),
  /** Divide the product price by this for the Comfyship declared value (caparbot used 4). */
  declaredValueDivisor: z.number().min(1).max(10).default(4),
  /** Test mode: everything except the final "Place your order" click. */
  dryRun: z.boolean().default(true),
  /** Customer messages. */
  ai: z.object({
    provider: z.literal('anthropic').default('anthropic'),
    model: z.string().default('claude-opus-5-5'),
    /** write-only */
    apiKey: z.string().optional(),
    autoSend: z.boolean().default(false),
    signature: z.string().default('Kind regards,\nCustomer Support'),
    storeDisplayName: z.string().default(''),
  }).default({}),
  sellerMailbox: mailboxSchema.optional(),
  sellerRunningMailbox: mailboxSchema.optional(),
  notifications: z.object({
    discordWebhook: z.string().url().optional(),
  }).default({}),
});

export type StoreSettings = z.infer<typeof storeSettingsSchema>;

/** What the panel receives: settings minus secrets, plus presence flags. */
export type StoreSettingsView = Omit<StoreSettings, 'ai' | 'sellerMailbox' | 'sellerRunningMailbox'> & {
  ai: Omit<StoreSettings['ai'], 'apiKey'> & { hasApiKey: boolean };
  sellerMailbox: (Omit<MailboxSettings, 'password'> & { hasPassword: boolean }) | null;
  sellerRunningMailbox: (Omit<MailboxSettings, 'password'> & { hasPassword: boolean }) | null;
};

export const defaultStoreSettings = (): StoreSettings => storeSettingsSchema.parse({});
