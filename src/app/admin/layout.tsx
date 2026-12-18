 "use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getMe } from "@/services/authService";
import Sidebar from "@/components/admin/Sidebar";
import Header from "@/components/admin/Header";

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [allowed, setAllowed] = useState(false);
  const router = useRouter();
  useEffect(() => {
    let live = true;
    getMe().then(result => {
      if (!live) return;
      if (result?.data?.role?.name === "ADMIN" || result?.data?.role === "ADMIN") setAllowed(true);
      else router.replace("/");
    }).catch(() => { if (live) router.replace("/login"); });
    return () => { live = false; };
  }, [router]);
  if (!allowed) return <p className="p-8">Checking access…</p>;
  return (
    <div className="flex min-h-screen">
      <Sidebar />

      <main className="flex-1 p-10">
        <Header />

        {children}
      </main>
    </div>
  );
}
