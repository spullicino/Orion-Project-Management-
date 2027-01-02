import "server-only";
import { createHash } from "node:crypto";
import { imageSize, quotePdf, type PdfLogo } from "@/lib/quote-pdf";
import type { CustomerDoc } from "@/lib/quote-send";
import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;

export const sha256Hex = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** The company's logo (Admin → Company & PDF), or the Orion logo the app already uses. null: none. */
export async function loadPdfLogo(admin: Admin, logoPath: string | null, site: string): Promise<PdfLogo | null> {
  const asLogo = (bytes: Uint8Array): PdfLogo | null => {
    const s = imageSize(bytes);
    return s && s.width > 0 && s.height > 0 ? { data: bytes, ...s } : null;
  };
  if (logoPath) {
    try {
      const { data } = await admin.storage.from("quotes").download(logoPath);
      if (data) {
        const l = asLogo(new Uint8Array(await data.arrayBuffer()));
        if (l) return l;
      }
    } catch {
      /* fall back to the app's logo */
    }
  }
  try {
    const res = await fetch(`${site.replace(/\/$/, "")}/brand/orion-logo.png`, { cache: "force-cache" });
    if (res.ok) return asLogo(new Uint8Array(await res.arrayBuffer()));
  } catch {
    /* no logo: the name is printed instead */
  }
  return null;
}

/** The customer PDF's bytes and their SHA-256. */
export async function renderQuotePdf(admin: Admin, doc: CustomerDoc, o: { draft: boolean; issued: string; site: string }) {
  const logo = await loadPdfLogo(admin, doc.company.logo_path, o.site);
  const bytes = new Uint8Array(await quotePdf(doc, { draft: o.draft, issued: o.issued, logo }));
  return { bytes, sha256: sha256Hex(bytes) };
}

/** A private file, signed for one minute (after the database has checked and logged the download). */
export async function signedQuoteFile(admin: Admin, path: string, fileName: string): Promise<string | null> {
  try {
    const { data } = await admin.storage.from("quotes").createSignedUrl(path, 60, { download: fileName });
    return data?.signedUrl ?? null;
  } catch {
    return null;
  }
}
