import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { materialFormErrors } from "@/lib/validation/material-form";
import { createMaterialSchema } from "@/lib/validation/materials";

// Prompt 10C: spaces in material items, one icon per picker, blur feedback for empty required fields.
const src = (f: string) => readFileSync(f, "utf8");
const product = src("src/components/materials/product-picker.tsx");
const sheet = src("src/components/forms/form-sheet.tsx");
const field = src("src/components/forms/field.tsx");
const picker = src("src/components/forms/search-picker.tsx");

describe("material item text", () => {
  it("the box shows exactly what was typed; the form's value only replaces it when it changes elsewhere", () => {
    expect(product).toContain("const [text, setText] = useState(value);");
    expect(product).toContain("value={text}");
    expect(product).toContain("if (value !== synced) {");
    // While typing nothing is trimmed: the raw text goes to the form.
    expect(product).toContain("onChange({ name: typed, product: null });");
    // Ends tidied only when leaving the box (inner spaces stay).
    expect(product).toContain("const tidy = text.trim();");
  });
  it("multi-word search still matches every word", () => {
    expect(product).toContain("const words = text.trim().toLowerCase().split(/\\s+/).filter(Boolean);");
  });
  it("Send trims the ends but keeps inner spaces; multi-word names pass validation", () => {
    expect(materialFormErrors({ needProject: false, projectId: "", items: [{ name: "Retest item - discard", quantity: "2" }] })).toEqual({});
    const r = createMaterialSchema.safeParse({
      id: "6f1c8a1e-4b7d-4a5e-9a3b-2c1d0e9f8a7b",
      project_id: "20000000-0000-4000-8000-000000000001",
      items: [{ name: "  Retest item - discard  ", quantity: 2, unit: "pcs" }],
    });
    expect(r.success).toBe(true);
    expect(r.data!.items[0].name).toBe("Retest item - discard");
  });
  it("the form doesn't scroll the field while typing — only once, when the keyboard opens and the field is hidden", () => {
    expect(sheet).toContain("const opened = keyboard - lastKeyboard.current > 120;");
    expect(sheet).toContain("if (r.top < b.top || r.bottom > b.bottom) el.scrollIntoView");
  });
});

describe("small fixes", () => {
  it("one icon in a picker field once something with its own icon is chosen", () => {
    expect(picker).toContain("icon={chosen && (chosen.icon || chosen.person) ? undefined : p.icon}");
  });
  it("leaving an empty required text box says it's needed (not when leaving to Cancel / ✕)", () => {
    expect(field).toContain('if (required && isText && sameForm && !next!.closest("[data-sheet-cancel], [data-sheet-close]")) afterClick(onTouched);');
  });
  it("a message never moves the button being clicked: it waits for the click", () => {
    expect(field).toContain("export function afterClick(");
    expect(src("src/components/materials/material-form.tsx")).toContain("afterClick(() => v.touch(");
  });
  it("tapping outside a form with something entered asks to discard; toasts are left alone", () => {
    expect(sheet).toContain("if (dirty && !busy) setConfirming(true);");
    expect(sheet).toContain('t?.closest("[data-sonner-toaster]")');
  });
  it("the product list's close row only catches taps on its ×", () => {
    expect(product).toContain("pointer-events-none sticky top-0");
    expect(product).toContain("pointer-events-auto");
  });
});
