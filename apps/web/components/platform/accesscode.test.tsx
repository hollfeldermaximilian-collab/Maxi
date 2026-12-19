import { describe, expect, it } from "vitest";

import { formatPass, passComplete } from "./AccessCodeForm";

describe("Börsenpass-Eingabe", () => {
  it("formatiert beim Tippen (nur der Teil hinter MPI-)", () => {
    expect(formatPass("7k3q")).toBe("7K3Q");
    expect(formatPass("7k3q9")).toBe("7K3Q-9");
    expect(formatPass("7k3q9xwd2hfa")).toBe("7K3Q-9XWD-2HFA");
    expect(formatPass("oil0")).toBe("0110");
    expect(formatPass("")).toBe("");
  });
  it("erkennt eingefügte ganze Codes und schneidet Überlänge ab", () => {
    expect(formatPass("MPI-7K3Q-9XWD-2HFA")).toBe("7K3Q-9XWD-2HFA");
    expect(formatPass("mpi 7k3q 9xwd 2hfa extra")).toBe("7K3Q-9XWD-2HFA");
  });
  it("Tippen Zeichen für Zeichen verliert nichts", () => {
    let v = "";
    for (const ch of "7K3Q9XWD2HFA") v = formatPass(v + ch);
    expect(v).toBe("7K3Q-9XWD-2HFA");
  });
  it("erkennt vollständige Codes", () => {
    expect(passComplete("7K3Q-9XWD-2HFA")).toBe(true);
    expect(passComplete("7K3Q-9XWD")).toBe(false);
  });
});
