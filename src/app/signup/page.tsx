import { redirect } from "next/navigation";

// New accounts are created by the Google sign-in endpoint.
export default function SignupPage() {
  redirect("/login");
}
