"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { authenticateContractPassword, CONTRACT_SESSION_COOKIE, CONTRACT_SESSION_SECONDS } from "@/lib/contractAccess";

export async function openContractSession(formData: FormData) {
  const token = authenticateContractPassword(formData.get("password"));
  if (!token) redirect("/?acesso=negado");

  (await cookies()).set(CONTRACT_SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: CONTRACT_SESSION_SECONDS,
  });

  redirect("/");
}

export async function closeContractSession() {
  (await cookies()).delete(CONTRACT_SESSION_COOKIE);
  redirect("/");
}
