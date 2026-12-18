import API from "./api";
import type { ApiResponse } from "@/types/wallpaper";

export interface Plan {
  plan: string;
  title: string;
  description: string;
  amount: number;
  currency: string;
}

interface Order {
  keyId: string;
  orderId: string;
  plan: string;
  amount: number;
  currency: string;
}

export interface Receipt {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

type Options = {
  key: string;
  order_id: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  handler: (receipt: Receipt) => void;
  modal: { ondismiss: () => void };
};

declare global {
  interface Window {
    Razorpay?: new (options: Options) => { open(): void };
  }
}

// Older API deployments may still advertise retired products.
const availablePlans = new Set(["MONTHLY", "YEARLY", "LIFETIME"]);

export async function listPlans(): Promise<Plan[]> {
  const { data } = await API.get<ApiResponse<Plan[]>>("/subscriptions/plans");
  if (!data.success || !Array.isArray(data.data)) throw new Error("Invalid plan list");
  const plans = data.data.filter(item => availablePlans.has(item.plan));
  if (!plans.length ||
      !plans.every(p => p.plan && p.title && p.currency === "INR" &&
        Number.isSafeInteger(p.amount * 100) && p.amount > 0)) {
    throw new Error("Invalid plan list");
  }
  return plans;
}

export async function openCheckout(plan: Plan): Promise<Receipt | null> {
  if (!availablePlans.has(plan.plan)) throw new Error("Plan unavailable");
  const Razorpay = window.Razorpay;
  if (!Razorpay) throw new Error("Checkout unavailable");
  const { data } = await API.post<ApiResponse<Order>>("/subscriptions/create-order", {
    plan: plan.plan,
  });
  const order = data.data;
  if (!data.success || !order?.keyId || !order.orderId || order.plan !== plan.plan ||
      order.amount !== Math.round(plan.amount * 100) || order.currency !== plan.currency) {
    throw new Error("Order details changed");
  }

  return new Promise((resolve, reject) => {
    const checkout = new Razorpay({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: order.currency,
      name: "FlexiWalls",
      description: plan.title,
      handler: receipt => {
        if (receipt.razorpay_order_id !== order.orderId ||
            !receipt.razorpay_payment_id || !receipt.razorpay_signature) {
          reject(new Error("Incomplete receipt"));
          return;
        }
        resolve(receipt);
      },
      modal: { ondismiss: () => resolve(null) },
    });
    checkout.open();
  });
}

export type Pending = Receipt & { plan: string };

export async function verifyPayment(payment: Pending) {
  const { data } = await API.post<ApiResponse<{
    isPremium: boolean;
    premiumUntil: string;
    currentPlan: string;
  }>>("/subscriptions/verify", payment);
  if (!data.success || !data.data?.isPremium || data.data.currentPlan !== payment.plan) {
    throw new Error("Activation not confirmed");
  }
  return data.data;
}
