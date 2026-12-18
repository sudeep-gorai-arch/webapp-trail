"use client";

import { useEffect, useState, useRef } from "react";

import Script from "next/script";
import type { AuthResponse } from "@/types/auth";
import Image from "next/image";
import { useRouter } from "next/navigation";

import { FiEye, FiEyeOff } from "react-icons/fi";

import Navbar from "@/components/website/Navbar";

import { login, googleLogin, getMe } from "@/services/authService";

import axios from "axios";

declare global {
  interface Window {
    google?: { accounts: { id: {
      initialize(config: { client_id: string; callback: (result: { credential: string }) => void }): void;
      renderButton(container: HTMLElement, options: { theme: string; size: string }): void;
    } } };
  }
}

function forPremium() {
  return new URLSearchParams(window.location.search).get("next") === "premium";
}

export default function LoginPage() {
  const googleButton = useRef<HTMLDivElement>(null);
  const router = useRouter();

  const [email, setEmail] = useState("");

  const [password, setPassword] = useState("");

  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);

  const [error, setError] = useState("");

  useEffect(() => {
    const token = localStorage.getItem("session");

    if (token && localStorage.getItem("user")) {
      void getMe().then(result => {
        if (localStorage.getItem("session") !== token) return;
        localStorage.setItem("user", JSON.stringify(result.data));
        router.replace(forPremium() ? "/premium#plans" : "/");
      }).catch(() => { /* Invalid or unavailable session: keep sign-in visible. */ });
    }
  }, [router]);

  function finishLogin({ user }: AuthResponse) {
    localStorage.removeItem("token");
    localStorage.setItem("session", crypto.randomUUID());
    localStorage.setItem("user", JSON.stringify(user));
    const role = typeof user.role === "string" ? user.role : user.role?.name;
    router.replace(forPremium() ? "/premium#plans" : role === "ADMIN" ? "/admin" : "/");
  }

  function setupGoogle() {
    const google = window.google?.accounts.id;
    if (!google || !googleButton.current) return;
    google.initialize({
      client_id: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "966374671800-vcb8487op5tc1s7vfbpmqjlkctg90rmd.apps.googleusercontent.com",
      callback: async ({ credential }) => {
        setLoading(true);
        setError("");
        try {
          finishLogin((await googleLogin(credential)).data);
        } catch {
          setError("Google sign-in failed. Please try again.");
        } finally {
          setLoading(false);
        }
      },
    });
    google.renderButton(googleButton.current, { theme: "outline", size: "large" });
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();

    try {
      setLoading(true);
      setError("");

      const res = await login({
        email,
        password,
      });

      finishLogin(res.data);
    } catch (err) {
      setError(axios.isAxiosError(err) ? err.response?.data?.message || "Login failed" : "Login failed");
    } finally {
      setLoading(false);
    }
  }
  return (
    <main className="min-h-screen theme-text">
      <Navbar />

      <section
        className="
        min-h-screen
        flex
        items-center
        justify-center
        px-6
        pt-28
        "
      >
        <form
          onSubmit={handleLogin}
          className="
          glass
          relative
          w-full
          max-w-md
          rounded-[40px]
          p-10
          shadow-2xl
          shadow-purple-900/40
          "
        >
          <div className="flex justify-center mb-5">
            <Image
              src="/logo.png"
              alt="logo"
              width={70}
              height={70}
              className="
              rounded-2xl
              shadow-lg
              shadow-purple-500/50
              "
            />
          </div>

          <h1
            className="
            text-center
            text-5xl
            font-black
            gradient-text
            "
          >
            Welcome Back
          </h1>

          <p
            className="
            text-center
            theme-muted
            mt-3
            mb-10
            "
          >
            Access your FlexiWalls account
          </p>

          {error && (
            <div
              className="
              mb-5
              rounded-xl
              p-3
              bg-red-500/20
              border
              border-red-500/30
              text-red-300
              "
            >
              {error}
            </div>
          )}

          <Script src="https://accounts.google.com/gsi/client" onReady={setupGoogle}
            onError={() => setError("Google sign-in could not load. Refresh to try again.")} />
          <div className="flex justify-center" ref={googleButton} />
          <p className="text-center text-sm theme-muted mt-3 mb-6">
            Use Google to create an account or access your app purchases.
          </p>
          <p className="theme-muted mb-3 text-sm">Or sign in with your existing password</p>
          <label className="text-sm theme-muted">Email</label>

          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="
            mt-2
            mb-5
            w-full
            px-5
            py-4
            rounded-2xl
            bg-white/10
            border
            border-white/10
            outline-none
            focus:border-purple-500
            "
            required
          />

          <label className="text-sm theme-muted">Password</label>

          <div className="relative mt-2">
            <input
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="
              w-full
              px-5
              py-4
              pr-14
              rounded-2xl
              bg-white/10
              border
              border-white/10
              outline-none
              focus:border-purple-500
              "
              required
            />

            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="
              absolute
              right-5
              top-1/2
              -translate-y-1/2
              theme-muted
              hover:theme-text
              "
            >
              {showPassword ? <FiEyeOff /> : <FiEye />}
            </button>
          </div>

          <button
            disabled={loading}
            className="
            mt-8
            w-full
            py-4
            rounded-full
            bg-gradient-to-r
            text-white from-blue-500
            via-purple-500
            to-pink-500
            font-black
            hover:scale-[1.03]
            transition
            disabled:opacity-60
            "
          >
            {loading ? "Signing in..." : "Login 🚀"}
          </button>

        </form>
      </section>
    </main>
  );
}
