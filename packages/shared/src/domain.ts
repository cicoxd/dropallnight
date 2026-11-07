/**
 * Domain model shared by the server, the web panel and the agent.
 * Everything here is plain data. Business rules live in `core.ts`
 * (pure functions) and in the server's flow engine.
 */

export type AgentRole = 'buyer' | 'seller';

export type StoreRole = 'owner' | 'admin' | 'viewer';

/**
 * Lifecycle of one UK order from the moment the seller mailbox sees
 * "Sold, dispatch now" until the parcel leaves the warehouse.
 */
export type OrderStatus =
  | 'awaiting_sr'          // seller mail seen, waiting for SellerRunning mail
  | 'sr_timeout'           // SellerRunning mail never arrived within wait+timeout
  | 'queued'               // ready for the buyer agent
  | 'purchasing'           // buyer agent is running the purchase flow
  | 'needs_attention'      // flow blocked, a human must look
  | 'skipped'              // flagged Black: delivery would be too late
  | 'purchased'            // amazon.com order placed, flag set in SellerRunning
  | 'at_warehouse'         // parcel arrived at the warehouse
  | 'not_delivered'        // arrival date + 1 day passed, nothing shipped out
  | 'shipped'              // left the warehouse towards the UK customer
  | 'delivered'
  | 'cancelled';

export type OrderFlag = 'Red' | 'Gray' | 'Black' | 'Green' | 'Blue' | 'Yellow' | 'Purple' | 'Orange' | '';

/** Purchase flow stages, mirrored from caparbot. */
export type PurchaseStage =
  | 'detail'
  | 'comfy-form' | 'comfy-saving'
  | 'cart-opening' | 'cart-adding' | 'cart-checkout'
  | 'buy-clicked' | 'address-opening' | 'address-form-opening' | 'address-saving'
  | 'shipping-selected'
  | 'purchase-submitted' | 'verifying'
  | 'flagging'
  | 'complete' | 'dry-run' | 'skipped' | 'blocked' | 'stopped';

export interface Money {
  amount: number;
  currency: 'USD' | 'GBP' | 'EUR';
}

export interface OrderCosts {
  /** What the UK customer paid, in GBP as SellerRunning shows it. */
  saleGBP: number | null;
  /** Same figure converted to USD at the rate used that day. */
  saleUSD: number | null;
  /** Real amazon.com order total after coupons, USD. */
  productCostUSD: number | null;
  /** Shipping cost SellerRunning expected (GBP) and the USD budget derived from it. */
  srShippingGBP: number | null;
  srShippingUSD: number | null;
  /** Carrier price Comfyship quoted, USD. Written into the SH cost field. */
  warehouseShippingUSD: number | null;
  /** Amazon UK fees as read from SellerRunning, USD. */
  feesUSD: number | null;
  /** saleUSD - productCostUSD - warehouseShippingUSD - feesUSD, when all known. */
  profitUSD: number | null;
  fxRateGBPUSD: number | null;
}

export interface Order {
  id: string;
  storeId: string;
  ukOrderId: string;
  usOrderId: string | null;
  asin: string | null;
  title: string | null;
  quantity: number | null;
  status: OrderStatus;
  stage: PurchaseStage | null;
  stageNote: string | null;
  flag: OrderFlag;
  flagReason: string | null;
  csNumber: string | null;
  carrier: string | null;
  /** Latest date the UK customer must have the parcel (from SellerRunning). */
  deliverByUK: string | null;
  /** Date amazon.com promised delivery to the warehouse. */
  warehouseEta: string | null;
  warehouseArrivedAt: string | null;
  shippedAt: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  costs: OrderCosts;
  soldMailAt: string;
  srMailAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrderEvent {
  id: number;
  orderId: string;
  at: string;
  kind: 'info' | 'success' | 'error' | 'warning';
  text: string;
  stage: PurchaseStage | null;
}

export type MessageKind = 'order' | 'shipping' | 'return' | 'product' | 'other';

export interface CustomerThread {
  id: string;
  storeId: string;
  ukOrderId: string | null;
  subject: string;
  kind: MessageKind | null;
  status: 'open' | 'drafted' | 'sent' | 'closed';
  lastInboundAt: string;
  respondBy: string | null;
  messages: CustomerMessage[];
  draft: string | null;
  draftReasoning: string | null;
}

export interface CustomerMessage {
  id: string;
  threadId: string;
  direction: 'in' | 'out';
  author: 'customer' | 'amazon' | 'store' | 'ai';
  body: string;
  at: string;
}

export type ReturnStatus = 'authorised' | 'arrived' | 'refunded' | 'closed';

export interface ReturnCase {
  id: string;
  storeId: string;
  ukOrderId: string;
  caseNumber: string | null;
  status: ReturnStatus;
  authorisedAt: string;
  arrivedAt: string | null;
  note: string | null;
}

export interface Store {
  id: string;
  name: string;
  /** Short label shown on the store tile, e.g. "Merrow UK". */
  label: string;
  colorSeed: number;
  marketplace: 'UK';
  createdAt: string;
  productCount: number;
}

export interface AgentMachine {
  id: string;
  storeId: string;
  role: AgentRole;
  name: string;
  version: string | null;
  online: boolean;
  lastSeenAt: string | null;
  currentJobId: string | null;
  createdAt: string;
}

export interface DashboardSummary {
  revenueUSD: number;
  profitUSD: number;
  orderCount: number;
  productCount: number;
  openThreads: number;
  attentionCount: number;
  period: { from: string; to: string };
  daily: { date: string; revenueUSD: number; profitUSD: number; orders: number }[];
  statusCounts: Partial<Record<OrderStatus, number>>;
}

export interface User {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}
