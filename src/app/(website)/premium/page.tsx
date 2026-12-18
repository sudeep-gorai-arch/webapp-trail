"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { useRouter } from "next/navigation";
import { isAxiosError } from "axios";
import Navbar from "@/components/website/Navbar";
import PremiumBanner from "@/components/website/PremiumBanner";
import { listPlans, openCheckout, verifyPayment, type Plan, type Pending } from "@/services/checkout";

function account() {
  try {
    return JSON.parse(localStorage.getItem("user") || "null");
  } catch {
    return null;
  }
}

function receiptKey(id: string) {
  return "flexiwalls:pending:" + id;
}

const price = new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", minimumFractionDigits: 0,
});

export default function PremiumPage() {
  const router = useRouter();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [sdk, setSdk] = useState<"loading" | "ready" | "error">("loading");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [complete, setComplete] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    let active = true;
    listPlans().then(items => {
      if (active) setPlans(items);
    }).catch(() => {
      if (active) setFailed(true);
    }).finally(() => {
      if (!active) return;
      const id = account()?.id;
      if (id) {
        try {
          const saved = sessionStorage.getItem(receiptKey(id));
          if (saved) setPending(JSON.parse(saved));
        } catch { /* Storage may be unavailable in private browsing. */ }
      }
    });
    return () => { active = false; };
  }, [attempt]);

  async function pay(plan?: Plan) {
    if (lock.current) return;
    const id = account()?.id;
    if (!localStorage.getItem("session") || !id) {
      router.push("/login?next=premium");
      return;
    }
    lock.current = true;
    setBusy(plan?.plan ?? "verify");
    setMessage("");
    let receipt = pending;
    try {
      if (!receipt && plan) {
        const result = await openCheckout(plan);
        if (!result) {
          setMessage("Checkout closed. Your plan has not changed.");
          return;
        }
        receipt = { ...result, plan: plan.plan };
        setPending(receipt);
        try {
          sessionStorage.setItem(receiptKey(id), JSON.stringify(receipt));
        } catch { /* Keep the in-memory retry available. */ }
      }
      if (!receipt) return;
      if (account()?.id !== id) throw new Error("Account changed");
      const status = await verifyPayment(receipt);
      setComplete(true);
      setPending(null);
      setMessage("Payment confirmed. FlexiWalls Premium is active.");
      try {
        sessionStorage.removeItem(receiptKey(id));
        const current = account();
        if (current?.id === id) {
          localStorage.setItem("user", JSON.stringify({ ...current, isPremium: true, premiumUntil: status.premiumUntil }));
        }
      } catch { /* The API remains authoritative. */ }
    } catch (error) {
      const response = isAxiosError(error) ? error.response : undefined;
      if (response?.status === 401) {
        router.replace("/login?next=premium");
      } else if (receipt) {
        setMessage("We couldn’t confirm your payment yet. Retry verification without paying again.");
      } else if (response?.status === 409) {
        setMessage(response.data?.message || "Check your existing subscription before paying.");
      } else {
        setMessage("Checkout could not finish. Check your payment status before trying again. Refresh to see the latest prices.");
      }
    } finally {
      setBusy("");
      lock.current = false;
    }
  }

  return (
    <main className="min-h-screen theme-text">
      <Navbar />
      <Script src="https://checkout.razorpay.com/v1/checkout.js"
        onReady={() => setSdk(window.Razorpay ? "ready" : "error")}
        onError={() => setSdk("error")} />
      <section className="mx-auto max-w-7xl px-5 pb-20 pt-32 md:px-10">
        <PremiumBanner plansHere />
        <div id="plans" className="scroll-mt-28 mt-12">
          <h2 className="text-3xl font-black">Choose your plan</h2>
          <p className="theme-muted mt-2">Pay once with Razorpay. Web purchases don’t renew automatically.</p>
          <div role="status" className="mt-5 font-medium">{message}</div>
          {pending && !complete && (
            <div className="my-4 glass rounded-xl p-5">
              <p>Payment reference {pending.razorpay_payment_id}. Keep this tab open until verification succeeds.</p>
              <button className="mt-3 font-bold underline" disabled={!!busy} onClick={() => pay()}>
                {busy ? "Verifying…" : "Retry verification"}
              </button>
            </div>
          )}
          {failed ? (
            <p role="alert">Plans are unavailable. <button className="underline" onClick={() => {
              setFailed(false);
              setAttempt(n => n + 1);
            }}>Retry loading plans</button></p>
          ) : !plans.length && <p>Loading plans…</p>}
          {sdk === "error" && !pending && !complete && (
            <p role="alert">Razorpay couldn’t load. <button className="underline" onClick={() => location.reload()}>Reload page</button></p>
          )}
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4 mt-6">
            {plans.map(plan => (
              <article key={plan.plan} className="glass rounded-3xl p-6 flex flex-col gap-4">
                <h3 className="text-xl font-bold">{plan.title}</h3>
                <p className="text-4xl gradient-text font-black">{price.format(plan.amount)}</p>
                <p className="theme-muted grow">{plan.description}</p>
                {!pending && !complete && (
                  <button disabled={!!busy || sdk !== "ready"}
                    onClick={() => pay(plan)} aria-label={"Choose " + plan.title}
                    className="rounded-full bg-gradient-to-r from-blue-600 to-purple-700 text-white py-3 font-bold disabled:opacity-60">
                    {busy === plan.plan ? "Processing…" : "Choose Plan"}
                  </button>
                )}
              </article>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
