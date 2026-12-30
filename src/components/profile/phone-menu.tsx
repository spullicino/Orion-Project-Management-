import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { phoneMenuNav } from "@/components/layout/nav-items";
import { Card, CardContent } from "@/components/ui/card";
import type { AppRole } from "@/types/database";

/** Phone menu on Profile: the places not in the bottom bar, named exactly as in the sidebar (nav-items.ts). Hidden on computers. */
export function PhoneMenu({ role, aftersales }: { role: AppRole; aftersales: boolean }) {
  return (
    <nav aria-label="More" className="grid gap-5 md:hidden">
      {phoneMenuNav(role, aftersales).map(({ href, label, description, icon: Icon }) => (
        <Link key={href} href={href} className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Card className="hover:bg-accent/50">
            <CardContent className="flex items-center gap-3 p-5">
              <Icon className="size-5 text-primary" aria-hidden />
              <span className="grid flex-1">
                <span className="font-medium">{label}</span>
                {description && <span className="text-sm text-muted-foreground">{description}</span>}
              </span>
              <ChevronRight className="size-5 text-muted-foreground" aria-hidden />
            </CardContent>
          </Card>
        </Link>
      ))}
    </nav>
  );
}
