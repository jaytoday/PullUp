"use client";

import Link from "next/link";
import { LinkProvider } from "@astryxdesign/core/Link";
import { Theme } from "@astryxdesign/core/theme";
import { cyanotypeTheme } from "astryx-themes/cyanotype";
import { AskWithAIProvider } from "@askwithai/react";
import { ColorSchemeProvider } from "@/components/color-scheme-provider";

/** Astryx with the Cyanotype theme (swappable via `?scheme=`), and the AskWithAI web kit talking to PullUp's own route (the key stays on the server). */
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ColorSchemeProvider>
      {(mode) => (
        <Theme theme={cyanotypeTheme} mode={mode}>
          <LinkProvider component={Link}>
            <AskWithAIProvider endpoint="/api/askwithai">{children}</AskWithAIProvider>
          </LinkProvider>
        </Theme>
      )}
    </ColorSchemeProvider>
  );
}
