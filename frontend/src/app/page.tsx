"use client";

import { Dashboard } from "@/components/features/dashboard";
import { LoginScreen } from "@/components/features/login-screen";
import { Onboarding } from "@/components/features/onboarding";
import { useMe } from "@/lib/queries";

export default function Home() {
  const me = useMe();
  if (me.isPending) return <p className="p-10 text-center text-muted-foreground">Loading …</p>;
  if (!me.data) return <LoginScreen />;
  if (!me.data.onboardedAt) return <Onboarding user={me.data} />;
  return <Dashboard user={me.data} />;
}
