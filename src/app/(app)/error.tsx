"use client";

import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";

/** Shown in place of a screen when loading it fails, so the navigation and the rest of the app keep working. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <EmptyState
      title="This screen could not load"
      description={`Something went wrong while loading it. Your data has not changed. Try again, and if it keeps happening, check the server logs${error.digest ? ` for error ${error.digest}` : ""}.`}
      actions={<Button label="Try again" variant="primary" onClick={reset} data-testid="app-error-retry" />}
    />
  );
}
