"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  DEFAULT_COLOR_SCHEME_ID,
  applySchemeToDocument,
  resolveSchemeSelection,
  type PageMode,
  type SchemeSelection,
} from "@/lib/color-scheme";

function SchemeQuerySync({ onChange }: { onChange: (selection: SchemeSelection) => void }) {
  const searchParams = useSearchParams();
  const schemeParam = searchParams.get("scheme");
  const modeParam = searchParams.get("mode");

  useEffect(() => {
    const next = resolveSchemeSelection(schemeParam, modeParam);
    applySchemeToDocument(next.schemeId, next.mode);
    onChange(next);
  }, [schemeParam, modeParam, onChange]);

  return null;
}

/** Reads `?scheme=<id>` (and optional `?mode=light|dark`) and keeps the Astryx Theme mode in sync. */
export function ColorSchemeProvider({ children }: { children: (mode: PageMode) => React.ReactNode }) {
  const [selection, setSelection] = useState<SchemeSelection>({
    schemeId: DEFAULT_COLOR_SCHEME_ID,
    mode: "dark",
  });

  return (
    <>
      <Suspense fallback={null}>
        <SchemeQuerySync onChange={setSelection} />
      </Suspense>
      {children(selection.mode)}
    </>
  );
}
