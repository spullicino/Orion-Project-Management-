import { redirect } from "next/navigation";

/** Step 1's combine screen: done by database update 0070 — everything is one customer list now. */
export default function CombinePage() {
  redirect("/aftersales/customers");
}
