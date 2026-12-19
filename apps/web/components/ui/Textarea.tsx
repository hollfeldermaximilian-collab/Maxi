"use client";
import { forwardRef, type TextareaHTMLAttributes } from "react";

import { cn } from "@/lib/cn";

import { inputClass } from "./Input";

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea(
  { className, rows = 4, ...rest },
  ref,
) {
  return <textarea ref={ref} rows={rows} className={cn(inputClass, "py-2 leading-relaxed", className)} {...rest} />;
});
