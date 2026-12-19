"use client";
import { forwardRef, type InputHTMLAttributes } from "react";

import { cn } from "@/lib/cn";

export const inputClass =
  "w-full rounded-md border border-line bg-surface px-2.5 text-sm text-fg placeholder:text-faint transition-colors duration-150 hover:border-line-strong focus-visible:border-accent disabled:opacity-50 aria-[invalid=true]:border-down";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...rest },
  ref,
) {
  return <input ref={ref} className={cn(inputClass, "h-9", className)} {...rest} />;
});
